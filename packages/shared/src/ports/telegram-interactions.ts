/** Minimal Telegram presentation port used by rendering, HITL and client tools. */

export type TelegramChatAction =
  | 'typing'
  | 'upload_photo'
  | 'record_video'
  | 'upload_video'
  | 'record_voice'
  | 'upload_voice'
  | 'upload_document'
  | 'choose_sticker'
  | 'find_location'
  | 'record_video_note'
  | 'upload_video_note';

export interface TelegramLinkPreviewOptions {
  is_disabled?: boolean;
  url?: string;
  prefer_small_media?: boolean;
  prefer_large_media?: boolean;
  show_above_text?: boolean;
}

export interface TelegramSendExtra {
  parse_mode?: 'HTML' | 'MarkdownV2';
  link_preview_options?: TelegramLinkPreviewOptions;
  reply_markup?: Record<string, unknown>;
  caption?: string;
}

export interface TelegramInteractions {
  sendMessage(chatId: string, text: string, extra?: TelegramSendExtra): Promise<{ messageId: number }>;
  editMessageText(
    chatId: string,
    messageId: number,
    text: string,
    extra?: TelegramSendExtra,
  ): Promise<void>;
  editMessageReplyMarkup?(
    chatId: string,
    messageId: number,
    replyMarkup: Record<string, unknown> | undefined,
  ): Promise<void>;
  sendChatAction?(chatId: string, action: TelegramChatAction): Promise<void>;
  setMessageReaction?(chatId: string, messageId: number, reactions: string[] | null): Promise<void>;
  sendJsonFile(chatId: string, filename: string, data: unknown): Promise<void>;
}
