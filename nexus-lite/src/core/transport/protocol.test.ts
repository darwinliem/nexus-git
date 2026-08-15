import {describe, expect, test} from 'vitest';
import {decodeFrame, encodeFrame, ProtocolError, protocolVersion} from './protocol.ts';

describe('protocol', () => {
  test('round-trips a turn frame', () => {
    const encoded = encodeFrame({
      t: 'turn',
      id: 'f1',
      turnId: 't1',
      text: 'open my inbox',
      context: {source: 'voice', gate: 'wake-word', speakerId: 'owner', addressingScore: 0.94},
      at: 1234,
    });

    expect(JSON.parse(encoded)).toMatchObject({t: 'turn', turnId: 't1', context: {source: 'voice'}});
  });

  test('decodes the server frames the client acts on', () => {
    expect(decodeFrame(JSON.stringify({t: 'delta', id: 's1', turnId: 't1', text: 'hi'}))).toMatchObject({t: 'delta'});
    expect(decodeFrame(JSON.stringify({t: 'done', id: 's2', turnId: 't1', text: 'hi'}))).toMatchObject({t: 'done'});
    expect(
      decodeFrame(JSON.stringify({t: 'ready', id: 's3', replyTo: 'f1', session: {nodeId: 'n1'}})),
    ).toMatchObject({t: 'ready'});
  });

  test('rejects malformed frames instead of trusting them', () => {
    expect(() => decodeFrame('{')).toThrow(ProtocolError);
    expect(() => decodeFrame('null')).toThrow(/not an object/u);
    expect(() => decodeFrame(JSON.stringify({id: 's1'}))).toThrow(/no type/u);
    expect(() => decodeFrame(JSON.stringify({t: 'delta', id: 's1', turnId: 't1'}))).toThrow(/missing "text"/u);
    expect(() => decodeFrame(JSON.stringify({t: 'teleport', id: 's1'}))).toThrow(/unknown frame type/u);
  });

  test('pins the protocol version the node negotiates against', () => {
    expect(protocolVersion).toBe(1);
  });
});
