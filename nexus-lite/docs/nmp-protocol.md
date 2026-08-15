# Nexus Mesh Protocol (NMP) v1 and the control plane

Two APIs sit between Nexus Lite and your machine:

- the **control plane** (HTTP) — who you are, which organisation, which device, which node;
- **NMP** (WebSocket) — the long-lived conversation with one Nexus Node.

Both are expected to be reachable only inside your private mesh. The mesh provides transport
encryption and peer authentication; NMP adds device authorisation, turn correlation and streaming.

`tools/nexus-node-stub.mjs` is an executable reference for everything below.

## Control plane

Base URL is whatever the user enters during onboarding, e.g. `100.64.0.5:8787` or
`nexus.tail1234.ts.net`. All bodies are JSON. Authenticated calls send `Authorization: Bearer <token>`.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/healthz` | Reachability + latency probe used to pick between a node's addresses. |
| `POST` | `/v1/auth/login` | `{email, password, otp?}` → `{token, refreshToken?, expiresAt, user, organizations[]}` |
| `POST` | `/v1/auth/refresh` | `{refreshToken}` → same shape, plus `orgId`. |
| `GET` | `/v1/orgs` | `{organizations[]}` |
| `POST` | `/v1/auth/select-org` | `{orgId}` → an org-scoped `{token, expiresAt, user}` |
| `POST` | `/v1/devices/register` | `{orgId, deviceId, label, platform, publicKey, keyFingerprint}` → `{device}` |
| `GET` | `/v1/devices/{deviceId}` | `{device}` — checked on cold start to catch revocation. |
| `GET` | `/v1/nodes?orgId=` | `{nodes[]}` with `endpoints[]`, `status`, `capabilities`. |
| `POST` | `/v1/nodes/{nodeId}/bind` | `{deviceId}` → `{binding}` including the `deviceToken` NMP uses. |

Error bodies are `{code?, message}`. Status codes map onto actionable client errors: 401
`invalid-credentials` (or `{code: "mfa-required"}`), 403 `forbidden`, 404 `not-found`, 409
`conflict`.

`expiresAt` is epoch milliseconds. An expired token sends the user back to sign-in; a device whose
`status` is not `active` sends them back to device registration.

## NMP frames

One WebSocket, default path `/nmp/v1`, one JSON object per text message. Every frame has `t` (type)
and `id` (unique per frame). Responses to a specific frame carry `replyTo`.

### Client → node

```jsonc
{"t":"hello","v":1,"id":"f1","orgId":"org-workshop","nodeId":"node-desk",
 "deviceId":"device-1","deviceToken":"…","capabilities":["text","voice","local-stt","local-tts","speaker-id"],
 "client":{"name":"Nexus Lite","version":"0.1.0","platform":"android"}}

{"t":"ping","id":"f2","at":1750000000000}

{"t":"turn","id":"f3","turnId":"turn-7","text":"open my inbox","at":1750000000000,
 "context":{"source":"voice","gate":"wake-word","speakerId":"owner","speakerScore":0.81,
            "addressingScore":0.97,"locale":"en"}}

{"t":"cancel","id":"f4","turnId":"turn-7"}
```

`context` tells the node how the turn was captured — which gate let it through, how confident the
speaker match was, how likely it was addressed to Nexus. A node may use it for policy (for example,
requiring push-to-talk for destructive tools).

### Node → client

```jsonc
{"t":"ready","id":"s1","replyTo":"f1",
 "session":{"nodeId":"node-desk","nodeName":"Workstation","model":"nexus-local",
            "capabilities":["tools","files","shell"],"heartbeatSeconds":15}}

{"t":"pong","id":"s2","replyTo":"f2","at":1750000000000}
{"t":"delta","id":"s3","turnId":"turn-7","text":"You have "}
{"t":"done","id":"s4","turnId":"turn-7","text":"You have two meetings today.","endedWithQuestion":false}
{"t":"error","id":"s5","turnId":"turn-7","code":"node-busy","message":"…"}
{"t":"notice","id":"s6","level":"warn","message":"Model reloading."}
```

`done.text` is authoritative: the client replaces the accumulated deltas with it, so a dropped
delta cannot leave a truncated reply on screen. `endedWithQuestion` extends the follow-up window,
letting the user answer without repeating the wake phrase.

## Behaviour the node must implement

- **Handshake first.** Any frame before a successful `hello` is answered with
  `error: unauthorized`. The client fails the connection if `ready` does not arrive within 8 s.
- **Turn de-duplication.** `turnId` is stable across retries. A client that reconnects mid-turn
  resends the same id, and the node must not answer it twice. (The stub keeps an answered-turn set.)
- **Heartbeats.** The client pings on idle (default 15 s, or `session.heartbeatSeconds`) and tears
  the socket down if no `pong` arrives within 10 s, then reconnects with jittered exponential
  backoff (0.5 s → 30 s).
- **Fatal vs retryable errors.** `unauthorized`, `unknown-device`, `unknown-node` and
  `version-mismatch` stop the client permanently — it will not reconnect until the user re-onboards.
  Everything else is retryable.
- **Version negotiation.** `hello.v` is the protocol version. A node that cannot speak it should
  answer `error: version-mismatch` rather than guessing.

## Offline behaviour

Turns are queued locally when the node is unreachable (default 100, oldest dropped first) and
flushed in order once `ready` arrives. A turn that fails three delivery attempts is abandoned and
surfaced in the chat as failed. Speech is transcribed on the phone regardless of connectivity, so
an outage costs the reply, never the utterance.

## Endpoint rules

Nexus Lite classifies every address before dialling it:

| Kind | Examples |
| --- | --- |
| `tailscale` | `100.64.0.0/10`, `fd7a:115c:a1e0::/48` |
| `private` | `10/8`, `172.16/12`, `192.168/16`, ULA, link-local |
| `mesh-dns` | `*.ts.net`, `*.mesh`, `*.internal`, `*.lan`, `*.local`, `*.nexus` |
| `loopback` | `localhost`, `127.0.0.1`, `::1` |
| `public` | anything else — **refused by default** |

Without an explicit scheme, mesh IP literals default to `ws://` (no CA issues certificates for
`100.x` addresses; the mesh already encrypts) and named hosts default to `wss://`.
