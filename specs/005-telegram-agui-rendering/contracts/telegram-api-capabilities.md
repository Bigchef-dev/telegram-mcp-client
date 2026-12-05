# Contract — Telegram Bot API Capabilities Used

**Feature**: 005-telegram-agui-rendering
**Platform baseline**: Telegram Bot API **10.5** (22 Nov 2026)
**Typings**: `@grammyjs/types` 5.2 (already models the poll fields used here)
**Purpose**: Record the exact platform contract the gateway relies on. Every field/limit below was
checked against the official documentation linked at the end of the file.

## Methods

| Method | Used for | Key contract |
|--------|----------|--------------|
| `sendMessage` | Create the evolving message and continuation parts | `text` 1–4 096 chars after entity parsing; `parse_mode:"HTML"`; `link_preview_options`; `reply_markup` |
| `editMessageText` | Stream/final edits of the evolving message | `text` 1–4 096 chars after entity parsing; `parse_mode:"HTML"`; `link_preview_options`; `reply_markup`; `400 message is not modified` is a no-op |
| `editMessageReplyMarkup` | Attach/replace URL buttons or HITL keyboards | `reply_markup` only; no text change |
| `sendChatAction` | Typing / OCR feedback | Action lasts **5 s or less**; refreshed by the gateway; **channels are not supported** |
| `setMessageReaction` | Receipt/terminal acknowledgement | Bots can set **one** non-paid reaction per message; omit/empty reaction removes it; failures are non-fatal |
| `sendPoll` | Native poll/quiz | See [telegram-poll.md](./telegram-poll.md); full Bot API 10.5 parity |
| `sendDocument` | `/inspect` trace export | Existing behaviour; unchanged |

## Rendering limits and formatting

| Constraint | Value | Source/behaviour |
|------------|-------|------------------|
| Message text length | **4 096** chars after entity parsing | `sendMessage`, `editMessageText` |
| Caption length | 1 024 chars | media sends |
| HTML parse mode | Supported subset: `b`, `i`, `u`, `s`, `code`, `pre`, `a`, `blockquote` | Telegram HTML formatting |
| Expandable blockquote | `<blockquote expandable>` | Bot API 7.4+ |
| Link preview | `link_preview_options: { is_disabled: true }` | Prevent previews from changing the message size/layout |
| Entity offsets | UTF-16 code units | `MessageEntity` |
| Custom emoji | Allowed in poll question/options; only for Premium accounts in MTProto | Bot API poll types |
| `callback_data` | **1–64 bytes** | `InlineKeyboardButton` |
| URL button | HTTP(S) or `tg://` URL | `InlineKeyboardButton.url` |
| Inline keyboard rows | Platform limit; keep ≤8 rows for this feature | Telegram inline keyboard guidance |

## Throttling and errors

| Case | Gateway behaviour |
|------|-------------------|
| `429 Too Many Requests` | Read `parameters.retry_after`; pause edits for that duration; keep the buffer; resume in order |
| `400 message is not modified` | Treat as success, update the local snapshot |
| `400 message to edit not found` / deleted message | Stop editing; send a new message with header/activity/current body |
| Reaction permission/refusal | Log/ignore; the answer still proceeds |
| Chat action in a channel | Skip; no error surfaced |
| Other Telegram 400/403 | Surface an actionable user message; record the failure |

## Poll limits (summary)

| Constraint | Value |
|------------|-------|
| Options | **1–12** (minimum 1 since Bot API 10.0; MTProto still documents 2) |
| Question | 1–300 chars |
| Option text | 1–100 chars |
| Explanation | 0–200 chars, at most 2 line feeds |
| Description | 0–1 024 chars |
| Auto-close | 5–2 628 000 seconds; `open_period` XOR `close_date` |
| Correct answers | `correct_option_ids`, monotonically increasing, required for quizzes |
| Advanced flags | `allows_revoting`, `shuffle_options`, `allow_adding_options`, `hide_results_until_closes`, `members_only`, `country_codes` |
| `members_only` | channel chats only; membership ≥24 h |
| `country_codes` | 0–12 ISO 3166-1 alpha-2 codes; `FT` for anonymous numbers; channel chats only |
| `allow_adding_options` | not supported for anonymous polls or quizzes |
| Option media | animation, link, live photo, location, photo, sticker, venue, video; **no audio/document** |
| Description/explanation media | animation, audio, document, live photo, location, photo, venue, video; **no sticker/link** |
| Question media | **not exposed by Bot API**; `sendPoll.media` is attached to `description` |

## Official sources

- Bot API index: https://core.telegram.org/bots/api
- `sendPoll`: https://core.telegram.org/bots/api#sendpoll
- `InputPollOption`: https://core.telegram.org/bots/api#inputpolloption
- `InputPollOptionMedia`: https://core.telegram.org/bots/api#inputpolloptionmedia
- `InputPollMedia`: https://core.telegram.org/bots/api#inputpollmedia
- `PollMedia`: https://core.telegram.org/bots/api#pollmedia
- `MessageEntity`: https://core.telegram.org/bots/api#messageentity
- `editMessageText`: https://core.telegram.org/bots/api#editmessagetext
- `sendChatAction`: https://core.telegram.org/bots/api#sendchataction
- `setMessageReaction`: https://core.telegram.org/bots/api#setmessagereaction
- `InlineKeyboardButton`: https://core.telegram.org/bots/api#inlinekeyboardbutton
- `LinkPreviewOptions`: https://core.telegram.org/bots/api#linkpreviewoptions
- Poll configuration limits: https://core.telegram.org/api/config (`poll_answers_max`,
  `poll_close_period_max`, `poll_countries_max`, `poll_answer_delete_period`)
- MTProto poll reference (for cross-checking): https://core.telegram.org/api/poll
