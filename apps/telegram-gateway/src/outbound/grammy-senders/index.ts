import { InputFile, type Api } from 'grammy';
import type { MediaRef, OutboundMessageInstruction } from '@shared/contracts/telegram-outbound';


const mapEntity = (entity: {
  type: string;
  offset: number;
  length: number;
  url?: string;
  customEmojiId?: string;
  language?: string;
}) => ({
  type: entity.type,
  offset: entity.offset,
  length: entity.length,
  ...(entity.url ? { url: entity.url } : {}),
  ...(entity.customEmojiId ? { custom_emoji_id: entity.customEmojiId } : {}),
  ...(entity.language ? { language: entity.language } : {}),
});

const mapPollMedia = (media: {
  type: string;
  media?: string;
  photo?: string;
  url?: string;
  latitude?: number;
  longitude?: number;
  horizontalAccuracy?: number;
  title?: string;
  address?: string;
}) => ({
  type: media.type,
  ...(media.media ? { media: media.media } : {}),
  ...(media.photo ? { photo: media.photo } : {}),
  ...(media.url ? { url: media.url } : {}),
  ...(media.latitude !== undefined ? { latitude: media.latitude } : {}),
  ...(media.longitude !== undefined ? { longitude: media.longitude } : {}),
  ...(media.horizontalAccuracy !== undefined ? { horizontal_accuracy: media.horizontalAccuracy } : {}),
  ...(media.title ? { title: media.title } : {}),
  ...(media.address ? { address: media.address } : {}),
});

export interface OutboundSenders {
  send(instruction: OutboundMessageInstruction, chatId: string): Promise<{ messageId: number; pollId?: string }>;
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
          const poll = instruction.poll;
          const options = poll.options.map((option) => ({
            text: option.text,
            ...(option.textEntities ? { text_entities: option.textEntities.map(mapEntity) } : {}),
            ...(option.media ? { media: mapPollMedia(option.media) } : {}),
          }));
          const m = await api.sendPoll(chatId, poll.question, options as never, {
            type: poll.type,
            is_anonymous: poll.isAnonymous,
            allows_multiple_answers: poll.allowsMultipleAnswers,
            ...(poll.questionEntities
              ? { question_entities: poll.questionEntities.map(mapEntity) as never }
              : {}),
            ...(poll.allowsRevoting !== undefined ? { allows_revoting: poll.allowsRevoting } : {}),
            ...(poll.shuffleOptions !== undefined ? { shuffle_options: poll.shuffleOptions } : {}),
            ...(poll.allowAddingOptions !== undefined
              ? { allow_adding_options: poll.allowAddingOptions }
              : {}),
            ...(poll.hideResultsUntilCloses !== undefined
              ? { hide_results_until_closes: poll.hideResultsUntilCloses }
              : {}),
            ...(poll.membersOnly !== undefined ? { members_only: poll.membersOnly } : {}),
            ...(poll.countryCodes ? { country_codes: poll.countryCodes } : {}),
            ...(poll.correctOptionIds ? { correct_option_ids: poll.correctOptionIds } : {}),
            ...(poll.explanation ? { explanation: poll.explanation } : {}),
            ...(poll.explanationEntities
              ? { explanation_entities: poll.explanationEntities.map(mapEntity) as never }
              : {}),
            ...(poll.explanationMedia
              ? { explanation_media: mapPollMedia(poll.explanationMedia) as never }
              : {}),
            ...(poll.description ? { description: poll.description } : {}),
            ...(poll.descriptionEntities
              ? { description_entities: poll.descriptionEntities.map(mapEntity) as never }
              : {}),
            ...(poll.descriptionMedia
              ? { media: mapPollMedia(poll.descriptionMedia) as never }
              : {}),
            ...(poll.openPeriod !== undefined ? { open_period: poll.openPeriod } : {}),
            ...(poll.closeDate !== undefined ? { close_date: poll.closeDate } : {}),
            ...(poll.isClosed !== undefined ? { is_closed: poll.isClosed } : {}),
          });
          return {
            messageId: m.message_id,
            ...(m.poll?.id ? { pollId: m.poll.id } : {}),
          };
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
