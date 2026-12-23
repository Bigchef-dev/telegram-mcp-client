import { Context } from 'telegraf';

/**
 * Interface for Telegram event handlers
 */
export interface IEventHandler {
  /**
   * Handled event type
   */
  getEventType(): string;

  /**
   * Handles the event
   * @param ctx Telegraf context
   * @param error Optional error for error handlers
   */
  handle(ctx: Context, error?: Error): Promise<void>;
}

/**
 * Supported event types
 */
export enum EventType {
  // Text and voice messages (accepted for conversation)
  TEXT = 'text',
  VOICE = 'voice',
  
  // Media messages (not supported for conversation)
  PHOTO = 'photo',
  AUDIO = 'audio',
  DOCUMENT = 'document',
  VIDEO = 'video',
  VIDEO_NOTE = 'video_note',
  STICKER = 'sticker',
  ANIMATION = 'animation',
  CONTACT = 'contact',
  LOCATION = 'location',
  VENUE = 'venue',
  POLL = 'poll',
  DICE = 'dice',
  
  // System events
  ERROR = 'error'
}

/**
 * Message types accepted for MCP conversation
 */
export const CONVERSATION_TYPES = [EventType.TEXT, EventType.VOICE, EventType.POLL] as const;

/**
 * Message types not supported for conversation
 */
export const UNSUPPORTED_MEDIA_TYPES = [
  EventType.PHOTO,
  EventType.AUDIO,
  EventType.DOCUMENT,
  EventType.VIDEO,
  EventType.VIDEO_NOTE,
  EventType.STICKER,
  EventType.ANIMATION,
  EventType.CONTACT,
  EventType.LOCATION,
  EventType.VENUE,
  EventType.DICE
] as const;