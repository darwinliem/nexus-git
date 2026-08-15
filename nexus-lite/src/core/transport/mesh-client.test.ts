import {beforeEach, describe, expect, test} from 'vitest';
import {defaultTuning} from '../../config/tuning.ts';
import {createIdFactory} from '../utils/ids.ts';
import {MeshClient, type MeshEvents} from './mesh-client.ts';
import type {TurnContext} from './protocol.ts';
import {fakeSocketFactory, ManualTimers, type FakeSocket} from './test-doubles.ts';

const voiceContext: TurnContext = {source: 'voice', gate: 'wake-word', speakerId: 'owner'};

function setup() {
  const timers = new ManualTimers();
  const {factory, sockets} = fakeSocketFactory();
  const client = new MeshClient({
    endpoint: '100.64.0.10:8787',
    credentials: {orgId: 'org-1', nodeId: 'node-1', deviceId: 'dev-1', deviceToken: 'token-1'},
    client: {name: 'Nexus Lite', version: '0.1.0', platform: 'android'},
    socketFactory: factory,
    timers,
    now: () => timers.now,
    random: () => 0.5,
    idFactory: createIdFactory('f'),
  });

  const events: {type: keyof MeshEvents; payload: unknown}[] = [];
  for (const type of ['status', 'ready', 'delta', 'done', 'error', 'notice', 'queued', 'dropped'] as (keyof MeshEvents)[]) {
    client.events.on(type, (payload) => events.push({type, payload}));
  }

  const handshake = (socket: FakeSocket): void => {
    socket.open();
    const hello = socket.frames()[0]!;
    socket.deliver({
      t: 'ready',
      id: 's1',
      replyTo: hello.id as string,
      session: {nodeId: 'node-1', nodeName: 'Workstation', model: 'nexus-local', capabilities: ['tools']},
    });
  };

  return {client, sockets, timers, events, handshake};
}

describe('MeshClient', () => {
  let harness: ReturnType<typeof setup>;

  beforeEach(() => {
    harness = setup();
  });

  test('authenticates with a hello frame and becomes ready', () => {
    const {client, sockets} = harness;
    client.connect();
    const socket = sockets[0]!;

    expect(socket.url).toBe('ws://100.64.0.10:8787/nmp/v1');
    socket.open();
    const hello = socket.frames()[0]!;
    expect(hello).toMatchObject({t: 'hello', v: 1, orgId: 'org-1', nodeId: 'node-1', deviceToken: 'token-1'});

    socket.deliver({
      t: 'ready',
      id: 's1',
      replyTo: hello.id as string,
      session: {nodeId: 'node-1', nodeName: 'Workstation', model: 'nexus-local', capabilities: []},
    });
    expect(client.status).toBe('ready');
    expect(client.session?.nodeName).toBe('Workstation');
  });

  test('streams reply deltas and settles the turn', () => {
    const {client, sockets, events, handshake} = harness;
    client.connect();
    handshake(sockets[0]!);

    const {turnId, queued} = client.sendTurn('what is on my calendar', voiceContext);
    expect(queued).toBe(false);
    expect(sockets[0]!.lastFrame()).toMatchObject({t: 'turn', turnId, text: 'what is on my calendar'});

    sockets[0]!.deliver({t: 'delta', id: 's2', turnId, text: 'Two '});
    sockets[0]!.deliver({t: 'delta', id: 's3', turnId, text: 'meetings.'});
    sockets[0]!.deliver({t: 'done', id: 's4', turnId, text: 'Two meetings.', endedWithQuestion: false});

    expect(events.filter((event) => event.type === 'delta')).toHaveLength(2);
    expect(events.find((event) => event.type === 'done')?.payload).toMatchObject({text: 'Two meetings.'});
    expect(client.pending).toHaveLength(0);
  });

  test('queues turns while the node is unreachable and flushes them in order', () => {
    const {client, sockets, events, handshake} = harness;
    client.connect();

    const first = client.sendTurn('remind me to call Budi', {source: 'voice'});
    const second = client.sendTurn('and open the door log', {source: 'text'});
    expect(first.queued).toBe(true);
    expect(client.pending).toHaveLength(2);
    expect(events.filter((event) => event.type === 'queued')).toHaveLength(2);

    handshake(sockets[0]!);
    const turns = sockets[0]!.frames().filter((frame) => frame.t === 'turn');
    expect(turns.map((frame) => frame.turnId)).toEqual([first.turnId, second.turnId]);
  });

  test('reconnects with backoff after the socket drops', () => {
    const {client, sockets, timers, handshake} = harness;
    client.connect();
    handshake(sockets[0]!);

    sockets[0]!.fail('network changed');
    expect(client.status).toBe('backoff');

    timers.advance(defaultTuning.transport.backoffMinMs + 1);
    expect(sockets).toHaveLength(2);
    handshake(sockets[1]!);
    expect(client.status).toBe('ready');
  });

  test('resends an unanswered turn after a reconnect', () => {
    const {client, sockets, timers, handshake} = harness;
    client.connect();
    handshake(sockets[0]!);
    const {turnId} = client.sendTurn('summarise this thread', {source: 'text'});

    sockets[0]!.fail();
    timers.advance(defaultTuning.transport.backoffMinMs + 1);
    handshake(sockets[1]!);

    const resent = sockets[1]!.frames().filter((frame) => frame.t === 'turn');
    expect(resent).toHaveLength(1);
    // Same turn id, so the node can recognise a turn it already answered.
    expect(resent[0]).toMatchObject({turnId});
  });

  test('gives up on a turn that fails too many times', () => {
    const {client, sockets, timers, events, handshake} = harness;
    client.connect();
    client.sendTurn('flaky turn', {source: 'text'});

    for (let attempt = 0; attempt < 4; attempt++) {
      const socket = sockets.at(-1)!;
      handshake(socket);
      socket.fail();
      timers.advance(defaultTuning.transport.backoffMaxMs + 1);
    }

    expect(events.some((event) => event.type === 'dropped')).toBe(true);
    expect(client.pending).toHaveLength(0);
  });

  test('tears down a socket that stops answering heartbeats', () => {
    const {client, sockets, timers, handshake} = harness;
    client.connect();
    handshake(sockets[0]!);

    timers.advance(defaultTuning.transport.pingIntervalMs + 1);
    expect(sockets[0]!.lastFrame()).toMatchObject({t: 'ping'});

    timers.advance(defaultTuning.transport.pongTimeoutMs + 1);
    expect(client.status).toBe('backoff');
  });

  test('keeps the socket when pongs arrive', () => {
    const {client, sockets, timers, handshake} = harness;
    client.connect();
    handshake(sockets[0]!);

    timers.advance(defaultTuning.transport.pingIntervalMs + 1);
    const ping = sockets[0]!.frames().find((frame) => frame.t === 'ping')!;
    sockets[0]!.deliver({t: 'pong', id: 's9', replyTo: ping.id as string, at: timers.now});
    timers.advance(defaultTuning.transport.pongTimeoutMs + 1);

    expect(client.status).toBe('ready');
  });

  test('stops retrying after a fatal authorisation error', () => {
    const {client, sockets, timers, events, handshake} = harness;
    client.connect();
    handshake(sockets[0]!);

    sockets[0]!.deliver({t: 'error', id: 's5', code: 'unauthorized', message: 'device revoked'});
    timers.advance(60_000);

    expect(client.status).toBe('closed');
    expect(sockets).toHaveLength(1);
    expect(events.find((event) => event.type === 'error')?.payload).toMatchObject({code: 'unauthorized'});
  });

  test('reports a malformed frame without dropping the connection', () => {
    const {client, sockets, events, handshake} = harness;
    client.connect();
    handshake(sockets[0]!);

    sockets[0]!.deliverRaw('not json at all');

    expect(events.find((event) => event.type === 'error')?.payload).toMatchObject({code: 'bad-frame'});
    expect(client.status).toBe('ready');
  });

  test('refuses to dial an invalid endpoint', () => {
    const timers = new ManualTimers();
    const {factory, sockets} = fakeSocketFactory();
    const client = new MeshClient({
      endpoint: 'ftp://nope',
      credentials: {orgId: 'o', nodeId: 'n', deviceId: 'd', deviceToken: 't'},
      client: {name: 'Nexus Lite', version: '0.1.0', platform: 'ios'},
      socketFactory: factory,
      timers,
      now: () => timers.now,
    });
    const errors: unknown[] = [];
    client.events.on('error', (payload) => errors.push(payload));

    client.connect();

    expect(sockets).toHaveLength(0);
    expect(errors).toHaveLength(1);
  });
});
