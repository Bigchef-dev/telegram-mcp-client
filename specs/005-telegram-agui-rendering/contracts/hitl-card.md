# Contract — Structured HITL Validation Card

**Feature**: 005-telegram-agui-rendering
**Protocol**: existing AG-UI `telegram.hitl` CUSTOM event + `POST /hitl`
**Runtime schema**: `packages/shared/src/hitl/protocol.ts`
**Related**: [telegram-api-capabilities.md](./telegram-api-capabilities.md)

## Extended suspension payload

```ts
interface HitlSuspensionEvent {
  suspensionId: string;              // server-generated
  kind: 'confirm' | 'select' | 'a2a-input';
  prompt: string;                    // 1-3000; fallback text
  summary?: string;                  // <=200; action line
  context?: Array<{ label: string; value: string }>; // <=6; label <=40, value <=200
  options?: string[];                // 2-10, select only
  threadId: string;
  agentId: string;
  expiresAt: string;                 // ISO datetime
}
```

Rules:

- `summary`/`context` are optional; when absent, the gateway renders `prompt`.
- `options` only for `kind:"select"`; 2–10, unique.
- All strings are escaped before insertion into HTML.
- `context` values are masked if they contain secrets/personal data.

## Card layout

```html
<blockquote>
⚠️ <b>Validation requise</b>
Action : <code>{summary or prompt}</code>
Calendrier : <b>{context value}</b>
Date : <b>{context value}</b>
</blockquote>
```

Then native inline buttons:

- confirm: `✅ Approuver` / `❌ Refuser`
- select: one button per option (max 10)
- a2a-input: confirm/deny (or select when options exist)

The description/summary is escaped; quotes in the action summary are safe.

## Callback data

Telegram limits `callback_data` to **1–64 bytes**.

```text
{callbackId}:{action}[:{index}]
callbackId = 12-char base64url (72 bits)
action     = approve | deny | select
index      = 0-based option index (select only)
```

- `callbackId` is stored in Redis under `hitl:cb:{callbackId}` → full `suspensionId`.
- The full correlation record remains under `hitl:{suspensionId}` (thread, chat, user, message, agent,
  prompt/summary/context, options, expiry).
- Maximum length: 12 + 1 + 7 + 1 + 2 = 23 bytes; safely under 64.
- Callback from a different user/chat/message is rejected with a short answer; the initiator can still
  decide.

## Flow

```text
Agent server                         Gateway                         User
------------                         -------                         ----
CUSTOM telegram.hitl ------------>  render card + keyboard
                                     store callbackId -> suspension
                                     wait for callback
                                     POST /hitl (JWT) <------------- tap button
                                     edit card -> outcome
```

- The run is suspended on the agent server while the user decides (existing HITL registry).
- The gateway's card message is a new native message; the evolving answer message keeps its activity
  block.
- On expiry, the keyboard is removed and the card is edited to `⏱️ Demande expirée`; the run reaches a
  predictable terminal state.
- On decision, the card is edited to `✅ Approuvé` / `❌ Refusé` / `✅ {option}` and the keyboard is
  removed.

## Authorization

- Only the initiating `telegram_user_id`, `chat_id` and prompt `message_id` may decide.
- The JWT posted to `/hitl` carries the user identity; the agent server verifies decision ownership.
- The callback does not carry sensitive context; it only references the short id.
- The Redis record expires with the configured HITL TTL; an expired decision returns 404/409 and a
  user-visible expiry notice.

## Validation rules

| Rule | Behaviour |
|------|-----------|
| `summary` length | ≤200; reject/truncate with notice |
| `context` count | ≤6; each label ≤40, value ≤200 |
| `options` | 2–10, unique, select only |
| `callback_data` | 1–64 bytes; generated only from short ids/actions |
| User/chat/message match | Required; otherwise reject |
| Expiry | Redis TTL + registry; expired → 404/409 |
| HTML | All dynamic values escaped; no raw agent HTML |

## Examples

### Confirmation

```json
{
  "suspensionId": "susp_123",
  "kind": "confirm",
  "prompt": "Supprimer l'événement ?",
  "summary": "Supprimer « Réunion publique »",
  "context": [
    { "label": "Calendrier", "value": "Réunions" },
    { "label": "Date", "value": "2026-12-06 10:00" }
  ],
  "threadId": "123:456",
  "agentId": "calendar",
  "expiresAt": "2026-12-05T00:15:00.000Z"
}
```

Card:

```html
<blockquote>
⚠️ <b>Validation requise</b>
Action : <code>Supprimer « Réunion publique »</code>
Calendrier : <b>Réunions</b>
Date : <b>2026-12-06 10:00</b>
</blockquote>
```

Buttons: `✅ Approuver` / `❌ Refuser`.

### Selection

```json
{
  "suspensionId": "susp_124",
  "kind": "select",
  "prompt": "Quel calendrier ?",
  "summary": "Choisir le calendrier cible",
  "options": ["Réunions", "Campagne", "Personnel"],
  "threadId": "123:456",
  "agentId": "calendar",
  "expiresAt": "2026-12-05T00:15:00.000Z"
}
```

Buttons: one row per option; callback `cb_xxx:select:0`, `cb_xxx:select:1`, …

## Test obligations

- Schema: optional summary/context, select options, strict fields.
- Card rendering: escaping, context order, fallback prompt, warning icon.
- Callback: ≤64 bytes, correct mapping, wrong user/chat/message rejected, expiry, restart survival.
- Integration: HITL round trip with a mock agent server and Redis memory store.
