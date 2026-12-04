# Contract — A2A Delegation

**Feature**: 004-agent-centric-config
**Modules**: `packages/shared/src/a2a`, agent server `a2a/runtime.ts`
**Transport**: JSON-RPC `message/send` over `fetch` (headers required for `X-Trace-Id` and JWT propagation)

## 1. Declared targets

| Source | Tool exposed to the owning local agent |
|--------|----------------------------------------|
| Catalogue agent with `type: a2a-remote` | `a2a_<sanitised id>` |
| Inline `a2aPeers[]` entry | `a2a_<sanitised peer id>` |

`sanitise(id)` = lowercase, `[^a-z0-9_]` → `_`, truncate to 64 bytes. Collisions are a startup error.
A tool is created only when the owning local agent declares the target (`subAgents` includes the
remote agent, or the peer is listed on that agent).

Tool input: `{ "message": string }` (1–8000 chars). Tool output: `{ "state": TaskState, "text": string }`.

## 2. Agent-card verification (before every delegation)

1. Split `agentCardUrl` at `/.well-known/`: `base = <scheme>://<authority>[/<prefix>]`,
   `path = .well-known/<file>` (kept for callers that still use `A2AClient`).
2. `GET` the card as raw JSON (not the typed helper) and keep the raw bytes.
3. Require `signatures` to be a non-empty array; otherwise refuse (`unverified-card`).
4. Take `signatures[0]`, require `protected` and `signature`.
5. Build the signing input from the card **without** `signatures`, canonicalised per RFC 8785 (JCS).
6. `jose.flattenedVerify({ protected, payload: b64url(JCS(card)), signature }, key)` where `key` is
   read from the environment variable named by `verifyKeyEnv` (PEM SPKI or JWK). Verify
   `protected.alg` is an accepted asymmetric algorithm (`ES256`, `RS256`, `EdDSA`).
7. Any failure refuses the delegation with `unverified-card`; the run receives an error result, no
   request is sent to the remote agent.

The verified card is cached for 60 s per target. Missing `verifyKeyEnv` on an inline peer ⇒
`no-verification-key` and refusal, logged once per process.

## 3. Delegation call

```jsonc
// message/send
{
  "message": {
    "kind": "message",
    "messageId": "<uuid>",
    "role": "user",
    "parts": [{ "kind": "text", "text": "<message>" }]
  },
  "configuration": { "blocking": true }
}
```

Headers: `X-Trace-Id: <traceId>` always; `Authorization: Bearer <user token>` only when
`propagateUserJwt: true`. Timeout: `timeoutMs` via `AbortSignal`.

## 4. Result handling

| Remote result | Action |
|---------------|--------|
| `Message` | return its text parts |
| `Task` `completed` | return the concatenated artifact/message text |
| `Task` `input-required` | emit `telegram.hitl` with `kind:"a2a-input"`; on decision, `sendMessage({ message: { taskId, ... } })`; wait again within `timeoutMs` |
| `Task` `auth-required` | return an error result ("remote agent requires authentication") |
| `Task` `failed` / `canceled` / `rejected` | return an error result with the status message |
| Timeout / transport error | cancel the task (`cancelTask`) best-effort, return `a2a-timeout` / `a2a-unreachable` |

Errors are returned to the local model as tool results; the run continues (no exception escapes the
tool except for cancellation by `/stop`).

## 5. Trace record

`RunTrace.a2a[]` entries: `{ peerId, taskId?, state, startedAt, endedAt, verifiedCard }` — no card
content, no token, no key.
