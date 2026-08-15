#!/usr/bin/env node
/**
 * Nexus Node reference stub.
 *
 * Implements just enough of the control plane and of the Nexus Mesh Protocol
 * (NMP v1) for Nexus Lite to be run end to end before the real Nexus Node
 * speaks it: sign-in, organisations, device registration, node listing and
 * binding over HTTP, then a streaming turn API over a WebSocket.
 *
 * It is a development fixture, not a server: credentials are hard-coded, tokens
 * are not signed, and everything lives in memory. Never expose it beyond
 * localhost or your own mesh.
 *
 *   node tools/nexus-node-stub.mjs [--port 8787] [--host 127.0.0.1]
 *
 * The WebSocket implementation is inline (RFC 6455 handshake plus text frames)
 * so the stub stays dependency free.
 */
import {createHash, randomUUID} from 'node:crypto';
import {createServer} from 'node:http';

const args = process.argv.slice(2);
const port = Number(valueOf('--port') ?? 8787);
const host = valueOf('--host') ?? '0.0.0.0';

function valueOf(flag) {
  const index = args.indexOf(flag);
  return index === -1 ? null : args[index + 1];
}

/* --------------------------------- fixtures ------------------------------- */

const account = {
  email: 'owner@example.com',
  password: 'nexus',
  otp: null,
  user: {id: 'user-1', email: 'owner@example.com', displayName: 'Owner'},
};

const organizations = [
  {id: 'org-workshop', name: 'Workshop', slug: 'workshop', meshName: 'tail1234.ts.net', role: 'owner'},
  {id: 'org-side', name: 'Side Project', slug: 'side', meshName: 'tail1234.ts.net', role: 'admin'},
];

const nodes = [
  {
    id: 'node-desk',
    orgId: 'org-workshop',
    name: 'Workstation',
    status: 'online',
    hostname: 'desk',
    os: 'linux',
    model: 'nexus-local',
    capabilities: ['tools', 'files', 'shell'],
    endpoints: [`${localMeshAddress()}:${port}`],
  },
  {
    id: 'node-laptop',
    orgId: 'org-workshop',
    name: 'Laptop',
    status: 'idle',
    hostname: 'roam',
    os: 'macos',
    model: 'nexus-local',
    capabilities: ['tools'],
    endpoints: [`${localMeshAddress()}:${port}`],
  },
];

const devices = new Map();
const tokens = new Map();
const deviceTokens = new Map();
/** Turn ids already answered, so a resent turn is not run twice. */
const answeredTurns = new Set();

function localMeshAddress() {
  return process.env.NEXUS_NODE_ADDRESS ?? '127.0.0.1';
}

function issueToken(orgId) {
  const token = randomUUID();
  tokens.set(token, {orgId, expiresAt: Date.now() + 3_600_000});
  return token;
}

function authorize(request) {
  const header = request.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  const session = token ? tokens.get(token) : null;
  if (!session || session.expiresAt < Date.now()) return null;
  return session;
}

/* ------------------------------- control plane ---------------------------- */

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', `http://${request.headers.host}`);

  // The web preview (`expo start --web`) calls this from another origin.
  response.setHeader('access-control-allow-origin', '*');
  response.setHeader('access-control-allow-headers', 'authorization, content-type, accept');
  response.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS');
  if (request.method === 'OPTIONS') {
    response.writeHead(204);
    return response.end();
  }

  const body = await readBody(request);
  log(`${request.method} ${url.pathname}`);

  if (url.pathname === '/healthz') return send(response, 200, {ok: true});

  if (url.pathname === '/v1/auth/login' && request.method === 'POST') {
    if (body.email !== account.email || body.password !== account.password) {
      return send(response, 401, {code: 'invalid-credentials', message: 'Wrong email or password.'});
    }
    return send(response, 200, {
      token: issueToken(null),
      refreshToken: randomUUID(),
      expiresAt: Date.now() + 3_600_000,
      user: account.user,
      organizations,
    });
  }

  const session = authorize(request);
  if (!session) return send(response, 401, {code: 'unauthorized', message: 'Sign in first.'});

  if (url.pathname === '/v1/orgs') return send(response, 200, {organizations});

  if (url.pathname === '/v1/auth/select-org' && request.method === 'POST') {
    const organization = organizations.find((org) => org.id === body.orgId);
    if (!organization) return send(response, 404, {message: 'No such organisation.'});
    return send(response, 200, {
      token: issueToken(organization.id),
      expiresAt: Date.now() + 3_600_000,
      user: account.user,
    });
  }

  if (url.pathname === '/v1/devices/register' && request.method === 'POST') {
    const record = {
      deviceId: body.deviceId,
      label: body.label,
      status: 'active',
      registeredAt: Date.now(),
      orgId: body.orgId,
      publicKey: body.publicKey,
    };
    devices.set(record.deviceId, record);
    log(`registered device ${record.deviceId} (${record.label}) key ${String(body.keyFingerprint).slice(0, 12)}…`);
    return send(response, 200, {device: record});
  }

  if (url.pathname.startsWith('/v1/devices/')) {
    const record = devices.get(decodeURIComponent(url.pathname.split('/').pop() ?? ''));
    return record ? send(response, 200, {device: record}) : send(response, 404, {message: 'Unknown device.'});
  }

  if (url.pathname === '/v1/nodes') {
    const orgId = url.searchParams.get('orgId');
    return send(response, 200, {nodes: nodes.filter((node) => node.orgId === orgId)});
  }

  const bindMatch = /^\/v1\/nodes\/([^/]+)\/bind$/u.exec(url.pathname);
  if (bindMatch && request.method === 'POST') {
    const node = nodes.find((candidate) => candidate.id === bindMatch[1]);
    if (!node) return send(response, 404, {message: 'Unknown node.'});
    if (!devices.has(body.deviceId)) return send(response, 404, {message: 'Register the device first.'});
    const deviceToken = randomUUID();
    deviceTokens.set(deviceToken, {deviceId: body.deviceId, nodeId: node.id, orgId: node.orgId});
    return send(response, 200, {
      binding: {
        nodeId: node.id,
        nodeName: node.name,
        orgId: node.orgId,
        deviceId: body.deviceId,
        deviceToken,
        endpoints: node.endpoints,
        boundAt: Date.now(),
      },
    });
  }

  return send(response, 404, {message: 'Not found.'});
});

/* ------------------------------- NMP over ws ------------------------------ */

server.on('upgrade', (request, socket) => {
  const key = request.headers['sec-websocket-key'];
  if (!key) return socket.destroy();

  const accept = createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
  socket.write(
    ['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Accept: ${accept}`, '\r\n'].join('\r\n'),
  );

  const connection = {socket, authorized: false, timers: new Set()};
  socket.on('data', (chunk) => {
    for (const message of decodeFrames(chunk)) handleFrame(connection, message);
  });
  socket.on('close', () => {
    for (const timer of connection.timers) clearTimeout(timer);
  });
  socket.on('error', () => socket.destroy());
});

function handleFrame(connection, raw) {
  let frame;
  try {
    frame = JSON.parse(raw);
  } catch {
    return sendFrame(connection, {t: 'error', id: randomUUID(), code: 'bad-frame', message: 'Not JSON.'});
  }

  switch (frame.t) {
    case 'hello': {
      const binding = deviceTokens.get(frame.deviceToken);
      if (!binding || binding.nodeId !== frame.nodeId) {
        log(`rejected hello from device ${frame.deviceId}`);
        return sendFrame(connection, {
          t: 'error',
          id: randomUUID(),
          replyTo: frame.id,
          code: 'unauthorized',
          message: 'Unknown device token - bind this device again.',
        });
      }
      connection.authorized = true;
      const node = nodes.find((candidate) => candidate.id === frame.nodeId);
      log(`device ${frame.deviceId} connected to ${node?.name}`);
      return sendFrame(connection, {
        t: 'ready',
        id: randomUUID(),
        replyTo: frame.id,
        session: {
          nodeId: node.id,
          nodeName: node.name,
          model: node.model,
          capabilities: node.capabilities,
          heartbeatSeconds: 15,
        },
      });
    }

    case 'ping':
      return sendFrame(connection, {t: 'pong', id: randomUUID(), replyTo: frame.id, at: Date.now()});

    case 'turn': {
      if (!connection.authorized) {
        return sendFrame(connection, {t: 'error', id: randomUUID(), code: 'unauthorized', message: 'Say hello first.'});
      }
      if (answeredTurns.has(frame.turnId)) {
        log(`ignoring resent turn ${frame.turnId}`);
        return undefined;
      }
      answeredTurns.add(frame.turnId);
      log(`turn ${frame.turnId} (${frame.context?.source ?? 'text'}/${frame.context?.gate ?? '-'}): ${frame.text}`);
      return streamReply(connection, frame);
    }

    case 'cancel':
      log(`cancelled ${frame.turnId}`);
      return undefined;

    default:
      return undefined;
  }
}

/** Echoes the turn back a word at a time, so streaming is visible in the app. */
function streamReply(connection, frame) {
  const reply = composeReply(frame);
  const words = reply.split(' ');
  let index = 0;

  const step = () => {
    if (index >= words.length) {
      sendFrame(connection, {
        t: 'done',
        id: randomUUID(),
        turnId: frame.turnId,
        text: reply,
        endedWithQuestion: reply.trimEnd().endsWith('?'),
      });
      return;
    }
    sendFrame(connection, {
      t: 'delta',
      id: randomUUID(),
      turnId: frame.turnId,
      text: `${index === 0 ? '' : ' '}${words[index]}`,
    });
    index += 1;
    const timer = setTimeout(step, 60);
    connection.timers.add(timer);
  };

  step();
}

function composeReply(frame) {
  const heard = frame.text.trim();
  const via = frame.context?.gate ? ` (via ${frame.context.gate})` : '';
  if (/^(hi|hello|hey)\b/iu.test(heard)) return `Hello. Nexus Node stub here${via}. What should I do?`;
  if (heard.endsWith('?')) return `I heard "${heard}"${via}. The stub has no model attached, so that is all I can say.`;
  return `Acknowledged: "${heard}"${via}. Wire a real Nexus Node in to get a real answer.`;
}

/* ------------------------------ ws frame codec ---------------------------- */

function decodeFrames(buffer) {
  const messages = [];
  let offset = 0;

  while (offset + 2 <= buffer.length) {
    const opcode = buffer[offset] & 0x0f;
    const masked = (buffer[offset + 1] & 0x80) !== 0;
    let length = buffer[offset + 1] & 0x7f;
    let cursor = offset + 2;

    if (length === 126) {
      length = buffer.readUInt16BE(cursor);
      cursor += 2;
    } else if (length === 127) {
      length = Number(buffer.readBigUInt64BE(cursor));
      cursor += 8;
    }

    const mask = masked ? buffer.subarray(cursor, cursor + 4) : null;
    if (masked) cursor += 4;
    if (cursor + length > buffer.length) break;

    const payload = buffer.subarray(cursor, cursor + length);
    if (mask) {
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
    }
    // 0x1 text, 0x8 close; ping/pong at the socket level are not used by NMP.
    if (opcode === 0x1) messages.push(payload.toString('utf8'));
    offset = cursor + length;
  }

  return messages;
}

function sendFrame(connection, frame) {
  const payload = Buffer.from(JSON.stringify(frame), 'utf8');
  const header =
    payload.length < 126
      ? Buffer.from([0x81, payload.length])
      : payload.length < 65536
        ? Buffer.concat([Buffer.from([0x81, 126]), uint16(payload.length)])
        : Buffer.concat([Buffer.from([0x81, 127]), uint64(payload.length)]);
  connection.socket.write(Buffer.concat([header, payload]));
}

function uint16(value) {
  const buffer = Buffer.alloc(2);
  buffer.writeUInt16BE(value);
  return buffer;
}

function uint64(value) {
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(BigInt(value));
  return buffer;
}

/* --------------------------------- helpers -------------------------------- */

async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return {};
  }
}

function send(response, status, payload) {
  const body = JSON.stringify(payload);
  response.writeHead(status, {'content-type': 'application/json', 'content-length': Buffer.byteLength(body)});
  response.end(body);
}

function log(message) {
  process.stdout.write(`[nexus-node-stub] ${message}\n`);
}

server.listen(port, host, () => {
  log(`listening on http://${host}:${port}`);
  log(`sign in with ${account.email} / ${account.password}`);
  log(`advertising node endpoint ${localMeshAddress()}:${port} (override with NEXUS_NODE_ADDRESS)`);
});
