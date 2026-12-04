# Contract — Human-in-the-Loop Protocol

**Feature**: 004-agent-centric-config
**Modules**: `packages/shared/src/hitl`, gateway `hitl/`, agent server `hitl/`

## 1. Suspension event (agent server → gateway, AG-UI SSE)

```jsonc
{
  "type": "CUSTOM",
  "name": "telegram.hitl",
  "value": {
    "suspensionId": "hitl_01J...",      // uuid, unique per suspension
    "kind": "confirm",                  // "confirm" | "select" | "a2a-input"
    "prompt": "Delete container web-1?",// plain text, <= 3000 chars
    "options": ["Approve", "Reject"],   // required iff kind = "select", 2..10 items
    "threadId": "123:456",
    "agentId": "agent-ops",
    "expiresAt": "2026-12-04T21:40:00.000Z"
  }
}
```

Emitted **while the tool call is blocked**; the SSE stream stays open. Unknown fields are tolerated
by the gateway (`AgUiEventSchema` is permissive).

## 2. Decision request (gateway → agent server)

```http
POST /hitl
Authorization: Bearer <ephemeral user token>
Content-Type: application/json

{ "suspensionId": "hitl_01J...", "decision": "approve" | "deny" | "select", "value": "Approve" }
```

Responses: `200 {"ok":true,"decision":"approve"}`; `400` malformed; `401` missing/invalid token;
`403` token subject is not the suspension owner; `404` unknown or already-resolved suspension;
`409` expired.

## 3. Correlated state (Redis, gateway)

| Key | Value | TTL |
|-----|-------|-----|
| `hitl:{suspensionId}` | `{ suspensionId, kind, threadId, chatId, userId, agentId, messageId, prompt, options, createdAt, expiresAt }` | `gateway.hitlTtlSeconds` |

The agent server keeps only an in-memory resolver; on restart pending suspensions are lost and any
late decision returns `404`, which the gateway renders as "expired".

## 4. Gateway behaviour

1. On `telegram.hitl`, send a message with an `InlineKeyboard` (`callback_data` =
   `hitl:{suspensionId}:{approve|deny|optionIndex}`), persist the Redis record, keep the run alive.
2. On `callback_query`, load the record and enforce **all** of:
   - `callbackQuery.from.id === record.userId`,
   - `callbackQuery.message.chat.id === record.chatId`,
   - `callbackQuery.message.message_id === record.messageId`.
   Any mismatch: answer the callback with "not authorised" and do nothing else.
3. On success: `answerCallbackQuery`, `POST /hitl` with the token re-signed for the user, edit the
   message to show the decision, delete the Redis key.
4. On `404`/`409`: edit the message to "⏱️ This request expired.".
5. `/stop` best-effort posts `deny` for every pending suspension of the thread before aborting.

## 5. Kinds

| Kind | Source | Rendered as |
|------|--------|-------------|
| `confirm` | `requireApprovalTools` wrapper, `telegram_confirm_action` | Approve / Reject buttons |
| `select` | `telegram_select_option` | One button per option (2–10) |
| `a2a-input` | A2A task state `input-required` | Approve / Reject, or option buttons when the task message carries choices |

## 6. Timeout and denial semantics

- Server-side timer equal to `hitlTtlSeconds` resolves the promise as `deny` (tool throws
  `HitlDeniedError`), the run continues and reports the refusal to the model.
- Denial never retries the tool automatically.
- Every decision (or expiry) is written to the RunTrace `hitl` array with `decidedBy` = Telegram id.
