import { InputFile, type Api } from 'grammy';
import type { MediaRef, OutboundMessageInstruction } from '@shared/contracts/telegram-outbound';

export interface OutboundSenders {
  send(instruction: OutboundMessageInstruction, chatId: string): Promise<{ messageId: number }>;
}

const resolveMedia = (ref: MediaRef): InputFile | string =>
  ref.source === 'local' ? new InputFile(ref.value) : ref.value;

const captionExtra = (
  instruction: OutboundMessageInstruction,
): { caption?: string; parse_mode?: 'HTML' | 'MarkdownV2' } => ({
  ...(instruction.caption ? { caption: instruction.caption } : {}),
  ...(instruction.parseMode ? { parse_mode: instruction.parseMode } : {}),
});

export function createGrammyOutboundSenders(api: Api): OutboundSenders {
  return {
    async send(instruction, chatId) {
      switch (instruction.kind) {
        case 'text': {
          const m = await api.sendMessage(chatId, instruction.text, {
            ...(instruction.parseMode ? { parse_mode: instruction.parseMode } : {}),
            ...(instruction.replyToMessageId
              ? { reply_parameters: { message_id: instruction.replyToMessageId } }
              : {}),
          });
          return { messageId: m.message_id };
        }
        case 'photo': {
          const m = await api.sendPhoto(chatId, resolveMedia(instruction.media), captionExtra(instruction));
          return { messageId: m.message_id };
        }
        case 'document': {
          const m = await api.sendDocument(chatId, resolveMedia(instruction.media), captionExtra(instruction));
          return { messageId: m.message_id };
        }
        case 'video': {
          const m = await api.sendVideo(chatId, resolveMedia(instruction.media), captionExtra(instruction));
          return { messageId: m.message_id };
        }
        case 'audio': {
          const m = await api.sendAudio(chatId, resolveMedia(instruction.media), captionExtra(instruction));
          return { messageId: m.message_id };
        }
        case 'voice': {
          const m = await api.sendVoice(chatId, resolveMedia(instruction.media), captionExtra(instruction));
          return { messageId: m.message_id };
        }
        case 'animation': {
          const m = await api.sendAnimation(chatId, resolveMedia(instruction.media), captionExtra(instruction));
          return { messageId: m.message_id };
        }
        case 'video_note': {
          const m = await api.sendVideoNote(chatId, resolveMedia(instruction.media));
          return { messageId: m.message_id };
        }
        case 'sticker': {
          const m = await api.sendSticker(chatId, resolveMedia(instruction.media));
          return { messageId: m.message_id };
        }
        case 'media_group': {
          const items = instruction.items.map((ref) => ({
            type: ref.kind,
            media: resolveMedia(ref),
            ...(instruction.caption ? { caption: instruction.caption } : {}),
          }));
          const params = items as unknown as Parameters<Api['sendMediaGroup']>[1];
          const messages = await api.sendMediaGroup(chatId, params);
          return { messageId: messages[0]?.message_id ?? 0 };
        }
        case 'location': {
          const m = await api.sendLocation(chatId, instruction.latitude, instruction.longitude);
          return { messageId: m.message_id };
        }
        case 'venue': {
          const m = await api.sendVenue(
            chatId,
            instruction.latitude,
            instruction.longitude,
            instruction.title,
            instruction.address,
          );
          return { messageId: m.message_id };
        }
        case 'contact': {
          const m = await api.sendContact(
            chatId,
            instruction.phoneNumber,
            instruction.firstName,
            instruction.lastName ? { last_name: instruction.lastName } : undefined,
          );
          return { messageId: m.message_id };
        }
        case 'poll': {
          const m = await api.sendPoll(chatId, instruction.poll.question, instruction.poll.options, {
            type: instruction.poll.type,
            is_anonymous: instruction.poll.isAnonymous,
            allows_multiple_answers: instruction.poll.allowsMultipleAnswers,
            ...(instruction.poll.correctOptionId !== undefined
              ? { correct_option_id: instruction.poll.correctOptionId }
              : {}),
            ...(instruction.poll.explanation ? { explanation: instruction.poll.explanation } : {}),
            ...(instruction.poll.openPeriod !== undefined
              ? { open_period: instruction.poll.openPeriod }
              : {}),
            ...(instruction.poll.closeDate !== undefined ? { close_date: instruction.poll.closeDate } : {}),
          });
          return { messageId: m.message_id };
        }
        case 'dice': {
          const emoji = (instruction.emoji ?? '🎲') as Parameters<Api['sendDice']>[1];
          const m = await api.sendDice(chatId, emoji);
          return { messageId: m.message_id };
        }
        case 'paid_media': {
          const media = instruction.media.map((ref) => ({
            type: ref.kind,
            media: resolveMedia(ref),
          })) as unknown as Parameters<Api['sendPaidMedia']>[2];
          const m = await api.sendPaidMedia(chatId, instruction.stars, media);
          return { messageId: m.message_id };
        }
      }
    },
  };
}
