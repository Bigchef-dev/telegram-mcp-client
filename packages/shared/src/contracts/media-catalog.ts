import { OUTBOUND_KINDS, type OutboundKind } from './telegram-outbound';

/** How an inbound Telegram message is turned into text before the AG-UI call. */
export type InboundPath = 'text' | 'voice' | 'image' | 'poll' | 'forwarded' | 'unsupported';

/**
 * Explicit routing for every Telegram message content type we know about.
 * Anything absent is treated as `unsupported` (see `classifyInbound`).
 */
export const INBOUND_ROUTING: Record<string, InboundPath> = {
  text: 'text',
  caption: 'text',
  voice: 'voice',
  audio: 'voice',
  photo: 'image',
  animation: 'unsupported',
  video: 'unsupported',
  video_note: 'unsupported',
  sticker: 'unsupported',
  document: 'unsupported',
  paid_media: 'unsupported',
  story: 'unsupported',
  contact: 'unsupported',
  dice: 'unsupported',
  game: 'unsupported',
  poll: 'poll',
  location: 'unsupported',
  venue: 'unsupported',
  invoice: 'unsupported',
  successful_payment: 'unsupported',
  new_chat_members: 'unsupported',
  left_chat_member: 'unsupported',
  new_chat_title: 'unsupported',
  new_chat_photo: 'unsupported',
  delete_chat_photo: 'unsupported',
  group_chat_created: 'unsupported',
  supergroup_chat_created: 'unsupported',
  channel_chat_created: 'unsupported',
  message_auto_delete_timer_changed: 'unsupported',
  migrate_to_chat_id: 'unsupported',
  migrate_from_chat_id: 'unsupported',
  pinned_message: 'unsupported',
  users_shared: 'unsupported',
  chat_shared: 'unsupported',
  connected_website: 'unsupported',
  write_access_allowed: 'unsupported',
  passport_data: 'unsupported',
  proximity_alert_triggered: 'unsupported',
  boost_added: 'unsupported',
  chat_background_set: 'unsupported',
};

export const classifyInbound = (type: string): InboundPath =>
  INBOUND_ROUTING[type] ?? 'unsupported';

export const OUTBOUND_KIND_CATALOG: ReadonlyArray<OutboundKind> = OUTBOUND_KINDS;

export const isSupportedOutboundKind = (kind: string): kind is OutboundKind =>
  (OUTBOUND_KINDS as readonly string[]).includes(kind);
