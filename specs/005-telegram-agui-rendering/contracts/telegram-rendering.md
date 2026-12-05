# Contract — Two-Pass Telegram Rendering

**Feature**: 005-telegram-agui-rendering
**Platform**: Telegram Bot API 10.5, HTML parse mode
**Related**: [telegram-api-capabilities.md](./telegram-api-capabilities.md)

## Message layout

One logical turn drives one evolving message:

```html
🤖 <b>{agentName}</b>
<blockquote expandable>
⚙️ <code>caldav_create_event</code>
✅ [agent-reseau] <code>a2a_delegate</code>
</blockquote>
{answer body}
```

- Header: `🤖 <b>{escaped agentName}</b>`; variants `🛑 <b>{name} (Interrompu)</b>` and
  `⚠️ <b>{name} (Erreur)</b>`.
- Activity block: only when steps exist; `<blockquote expandable>`; collapsed by default; expanded
  only by user tap. `/verbose` changes detail, never collapse state.
- Body: streamed escaped text plus `▍`; final rendered HTML without the cursor.
- Continuation messages: ordered replies; no header/activity; content only.

## Activity block

| Status | Icon | When |
|--------|------|------|
| running | `⚙️` | Tool/activity started |
| pending | `⏳` | Client tool emitted, awaiting gateway execution |
| done | `✅` | Tool completed successfully |
| error | `⛔` | Tool failed/rejected |

Line formats:

```text
⚙️ <code>{label}</code>
✅ [{agent}] <code>{label}</code>
✅ <code>{label}</code> <i>({duration} ms)</i>          # /verbose only
✅ <code>{label}</code> <i>{truncatedArgs}</i> ({duration} ms)  # /verbose only
```

**Caps**: activity text ≤ **1 200** characters; at least **2 000** characters of the 4 096 message
budget are reserved for the answer. Excess activity lines are dropped from the end with `…`.

**Verbose**:

- default off: label only;
- on: masked/truncated arguments (≤200 chars per value) and duration;
- group/channel: warning + confirmation before enabling; detail is visible to all participants;
- secrets/personal data are masked before rendering.

## Streaming mode

- Escape all text (`&`, `<`, `>`) and do **not** interpret Markdown.
- Append `▍` while the run is active.
- Compute the visible limit as
  `4096 - headerLength - activityLength - safetyMargin` (safety margin ≥200).
- If the buffer exceeds the visible limit, show the **most recent tail** plus `… [suite en cours]`;
  never discard the buffer (the final render uses the full text).
- Refresh the edit at most every 300–500 ms (default 400 ms).

## Final mode

On `RUN_FINISHED`:

1. Remove the cursor.
2. Render the full Markdown through `marked`'s tokenizer into a Telegram-safe HTML renderer:
   - allowed: `<b>`, `<i>`, `<u>`, `<s>`, `<code>`, `<pre>`, `<a href>`, `<blockquote>`;
   - headings → bold; lists → `•`; quotes → `blockquote`; rules → `────────`;
   - tables/images/raw HTML → readable text/alt text, never raw tags;
   - code blocks escaped and never formatted inside;
   - links only `http(s)`, `tg://`, `mailto:`; unsafe URLs degrade to label text.
3. Send `parse_mode:"HTML"` and `link_preview_options:{ is_disabled:true }`.
4. Split with the HTML-aware chunker: close open tags at a boundary, reopen them in the next chunk;
   prefer paragraph boundaries (`\n\n`).
5. First message keeps header + activity + first chunk; continuations are ordered replies. Every
   message is ≤4 096 characters after entity parsing.

## Edit lifecycle

- Coalesce edits: 300–500 ms, default 400 ms; only when `isDirty`.
- Serialize: `editQueue = editQueue.then(...)`; an older snapshot never overwrites a newer one.
- `400 message is not modified` → success, keep the local snapshot.
- `429` → read `parameters.retry_after`, pause, keep buffered deltas, resume in order.
- Deleted message (`message to edit not found`) → stop editing, send a new message with
  header/activity/current body.
- Finalize: cancel timers, await the queue, flush the final state exactly once.

## Reactions and chat actions

| UX | Behaviour |
|----|-----------|
| Receipt reaction | `👀` on the user message after access filter, before the first model token |
| Success | replace with `✅` |
| Failure | replace with `❌` |
| Cancellation | remove the reaction |
| Reaction refused | ignore; proceed |
| Chat action | `typing` before the first event; `upload_photo` while OCR runs; refresh before 5 s |
| Channel chat | skip chat actions (Bot API limitation) |

Reactions are best-effort; they never block the answer.

## `/verbose`

```text
/verbose          -> show current state
/verbose on       -> private: enable immediately
                     group/channel: warn + inline Confirm/Cancel
/verbose off      -> disable immediately in all chats
```

- Preference is per Telegram user, default off, persisted in Redis.
- Group/channel confirmation callback uses short data `verbose:{userId}:confirm|cancel` (≤64 bytes);
  only the requesting user can confirm.
- The activity block remains an expandable block; `/verbose` only controls detail.

## Error and interruption states

- Interrupted: `🛑 <b>{agent} (Interrompu)</b>`; keep the activity block and any partial answer.
- Error: `⚠️ <b>{agent} (Erreur)</b>`; append a clear, escaped error line; keep activity for diagnosis.
- Timeout: same as error with a timeout message.
- Invalid outbound/client tool: activity `⛔`, user-facing notice, no partial/malformed native send.

## Examples

### Streaming (visible tail)

```html
🤖 <b>Calendrier Suivi</b>
<blockquote expandable>
⚙️ <code>caldav_create_event</code>
✅ <code>telegram_send_poll</code>
</blockquote>
Je crée l'événement… ▍
```

### Final

```html
🤖 <b>Calendrier Suivi</b>
<blockquote expandable>
✅ <code>caldav_create_event</code>
</blockquote>
<b>Événement créé</b> : « Réunion publique »
<a href="https://cal.example/event/42">Voir dans l'agenda</a>
```

### Continuation

```text
Message 1: header + activity + first chunk
Message 2: next paragraph
Message 3: remaining paragraphs
```

## Test obligations

- Unit: escape, AST render, unsupported constructs, chunking, activity cap, tail truncation, verbose
  masking, header variants.
- Contract: streaming/final sequence, edit queue, 429/not-modified/deleted message, reaction/chat
  action calls, continuation ordering.
- Integration: mock SSE + captured Telegram API; long answer; rate-limit injection.
