# Contract — Native Poll / Quiz Payload

**Feature**: 005-telegram-agui-rendering
**Platform**: Telegram Bot API 10.5 (`sendPoll`, `InputPollOption`, `InputPollMedia`, `InputPollOptionMedia`)
**Runtime schema**: `PollPayloadSchema` in `packages/shared/src/contracts/telegram-outbound.ts`
**Source of truth**: [telegram-api-capabilities.md](./telegram-api-capabilities.md) and the official
Bot API links listed there.

## Internal payload (camelCase)

```ts
interface PollPayload {
  question: string;                       // 1-300
  questionEntities?: MessageEntity[];     // custom emoji only
  options: PollOptionInput[];             // 1-12 (Bot API 10.x)
  type?: 'regular' | 'quiz';              // default regular
  isAnonymous?: boolean;                  // default true
  allowsMultipleAnswers?: boolean;        // default false
  allowsRevoting?: boolean;               // Bot API default: false for quiz, true for regular
  shuffleOptions?: boolean;
  allowAddingOptions?: boolean;           // not with isAnonymous or quiz
  hideResultsUntilCloses?: boolean;
  membersOnly?: boolean;                  // channel chats only
  countryCodes?: string[];                // 0-12 ISO2; "FT" for anonymous numbers; channel only
  correctOptionIds?: number[];            // quiz only; monotonic increasing; 0-based
  explanation?: string;                   // 0-200, <=2 line feeds
  explanationEntities?: MessageEntity[];
  explanationMedia?: PollMediaInput;      // no link/sticker
  description?: string;                   // 0-1024
  descriptionEntities?: MessageEntity[];
  descriptionMedia?: PollMediaInput;      // Bot API `media`; no link/sticker
  openPeriod?: number;                    // 5-2628000; XOR closeDate
  closeDate?: number;                     // at least +5s, at most +2628000s; XOR openPeriod
  isClosed?: boolean;
}
```

> **Naming note**: the Bot API has **no question media**. Its `media` parameter is attached to
> `description`. The internal field is therefore `descriptionMedia` (not `questionMedia`). MTProto
> `inputMediaPoll.attached_media` has no exact Bot API equivalent.

## Option payload

```ts
interface PollOptionInput {
  text: string;                    // 1-100
  textEntities?: MessageEntity[];  // custom emoji only
  media?: PollOptionMediaInput;
}
```

### Option media union (`InputPollOptionMedia`)

| `type` | Required fields | Notes |
|--------|-----------------|-------|
| `animation` | `media` | file_id / URL / `attach://` |
| `link` | `url` | HTTP(S) URL; only valid on options (Bot API 10.1+) |
| `live_photo` | `media` | Bot API 10.0+ |
| `location` | `latitude`, `longitude` | optional `horizontal_accuracy` |
| `photo` | `media` | file_id / URL / `attach://` |
| `sticker` | `media` | options only; `.WEBP`/`.TGS`/`.WEBM` |
| `venue` | `latitude`, `longitude`, `title`, `address` | optional Foursquare/Google IDs |
| `video` | `media` | file_id / URL / `attach://` |

**Rejected in an option**: `audio`, `document`, arbitrary files.

### Description / explanation media union (`InputPollMedia`)

| `type` | Notes |
|--------|-------|
| `animation`, `audio`, `document`, `live_photo`, `location`, `photo`, `venue`, `video` | Allowed |
| `sticker`, `link` | **Rejected**; link is option-only, sticker is option-only |

## Validation matrix

| Rule | Behaviour |
|------|-----------|
| `question` length | 1–300 after parsing |
| `options.length` | 1–12 (Bot API 10.x). Keep the stricter 2–12 only for MTProto/legacy compatibility if needed. |
| `text` length | 1–100 |
| Quiz | `type:"quiz"` requires `correctOptionIds.length >= 1` |
| Correct IDs | 0-based, strictly increasing, each `< options.length` |
| Multiple answers | Allowed for quizzes and regular polls (Bot API 9.6+) |
| `openPeriod` / `closeDate` | Mutually exclusive; 5–2 628 000 s |
| `allowAddingOptions` | Not allowed when `isAnonymous` or `type:"quiz"` |
| `membersOnly` | Channel chats only |
| `countryCodes` | ≤12 ISO2; `FT` allowed; channel chats only |
| `explanation` | 0–200, ≤2 line feeds; only meaningful for quizzes |
| `description` | 0–1 024 |
| Entities | Question/option: `custom_emoji` only. Explanation/description: full formatting incl. `text_link`/`url`. Offsets in UTF-16, non-overlapping, within text. |
| Option media | Declared type must match the union; one media per option |
| Description/explanation media | Declared type must match the union; one media per field |
| Poll targets | Never send to a conversation other than the originating `threadId`/chat |

## Mapping to grammY `sendPoll`

| Internal | grammY / Bot API |
|----------|------------------|
| `question` | `question` |
| `questionEntities` | `question_entities` (custom emoji only) |
| `options[].text` | `InputPollOption.text` |
| `options[].textEntities` | `text_entities` |
| `options[].media` | `media` (`InputPollOptionMedia`) |
| `type` | `type` |
| `isAnonymous` | `is_anonymous` |
| `allowsMultipleAnswers` | `allows_multiple_answers` |
| `allowsRevoting` | `allows_revoting` |
| `shuffleOptions` | `shuffle_options` |
| `allowAddingOptions` | `allow_adding_options` |
| `hideResultsUntilCloses` | `hide_results_until_closes` |
| `membersOnly` | `members_only` |
| `countryCodes` | `country_codes` |
| `correctOptionIds` | `correct_option_ids` |
| `explanation` / `explanationEntities` / `explanationMedia` | `explanation` / `explanation_entities` / `explanation_media` |
| `description` / `descriptionEntities` / `descriptionMedia` | `description` / `description_entities` / `media` |
| `openPeriod` / `closeDate` / `isClosed` | `open_period` / `close_date` / `is_closed` |

## Result

`sendPoll` returns a `Message.PollMessage`; the tool result exposes:

```json
{
  "status": "sent",
  "telegramMessageId": 1234,
  "pollId": "538..." 
}
```

`pollId` comes from `message.poll.id`. A failed/throttled/rejected send produces
`{ "status": "failed|throttled|rejected", "errorCode": "..." }` and never a malformed message.

## Examples

### Valid quiz with option link and description media

```json
{
  "question": "Quel framework ?",
  "options": [
    { "text": "AG-UI", "media": { "type": "link", "url": "https://docs.ag-ui.com" } },
    { "text": "A2A" }
  ],
  "type": "quiz",
  "correctOptionIds": [0],
  "explanation": "Clique ici",
  "explanationEntities": [
    { "type": "text_link", "offset": 7, "length": 3, "url": "https://docs.ag-ui.com" }
  ],
  "description": "Comparaison des protocoles",
  "descriptionMedia": { "type": "photo", "media": "https://example.com/cover.jpg" },
  "allowsRevoting": false,
  "shuffleOptions": true,
  "hideResultsUntilCloses": true,
  "countryCodes": ["FR", "BE"]
}
```

### Invalid combinations (must be rejected before send)

- `openPeriod` + `closeDate` together.
- `type:"quiz"` with no `correctOptionIds`, or an out-of-range/unsorted ID.
- `allowAddingOptions:true` with `isAnonymous:true` or `type:"quiz"`.
- `membersOnly`/`countryCodes` outside a channel chat.
- `audio`/`document` as option media.
- `sticker`/`link` as description/explanation media.
- More than 12 options, question >300, option >100, explanation >200 or >2 line feeds,
  description >1 024.
- `text_link`/`bold` entities in question or option text.
