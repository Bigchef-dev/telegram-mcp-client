import { Injectable, Logger } from '@nestjs/common';
import { Telegraf, Context } from 'telegraf';
import { message } from 'telegraf/filters';
import { 
  CommandRegistry, 
  EventRegistry,
  StartCommandHandler,
  HelpCommandHandler,
  PingCommandHandler,
  MemoryCommandHandler,
  MemoryStatsCommandHandler,
  ClearCommandHandler,
  TextEventHandler,
  VoiceEventHandler,
  UnsupportedMediaEventHandler,
  ErrorEventHandler,
  EventType,
  PollEventHandler
} from './handlers';
import { telegramConfig } from '@/config';

@Injectable()
export class TelegramService {
  private readonly logger = new Logger(TelegramService.name);
  private bot: Telegraf;

  constructor(
    private readonly commandRegistry: CommandRegistry,
    private readonly eventRegistry: EventRegistry,
    private readonly startHandler: StartCommandHandler,
    private readonly helpHandler: HelpCommandHandler,
    private readonly pingHandler: PingCommandHandler,
    private readonly memoryHandler: MemoryCommandHandler,
    private readonly memoryStatsHandler: MemoryStatsCommandHandler,
    private readonly clearHandler: ClearCommandHandler,
    private readonly textHandler: TextEventHandler,
    private readonly voiceHandler: VoiceEventHandler,
    private readonly pollHandler: PollEventHandler,
    private readonly unsupportedMediaHandler: UnsupportedMediaEventHandler,
    private readonly errorHandler: ErrorEventHandler
  ) {
    const token = telegramConfig.bot.token;
    
    if (!token) {
      throw new Error('TELEGRAM_BOT_TOKEN must be provided in environment variables');
    }

    this.bot = new Telegraf(token);
    
    this.initializeHandlers();
    this.setupHandlers();
  }

  /**
   * Initializes all handlers
   */
  private initializeHandlers(): void {
    // Register command handlers
    this.commandRegistry.register(this.startHandler);
    this.commandRegistry.register(this.helpHandler);
    this.commandRegistry.register(this.pingHandler);
    this.commandRegistry.register(this.memoryHandler);
    this.commandRegistry.register(this.memoryStatsHandler);
    this.commandRegistry.register(this.clearHandler);

    // Register event handlers
    this.eventRegistry.register(this.textHandler);
    this.eventRegistry.register(this.voiceHandler);
    this.eventRegistry.register(this.unsupportedMediaHandler);
    this.eventRegistry.register(this.errorHandler);

    this.logger.log('All handlers initialized successfully');
  }

  private setupHandlers() {
    // Configure commands via the registry
    this.setupCommandHandlers();
    
    // Configure events via the registry
    this.setupEventHandlers();
    
    // Global error handling
    this.bot.catch(async (err: any, ctx: Context) => {
      const errorHandler = this.eventRegistry.getHandler(EventType.ERROR);
      if (errorHandler) {
        await errorHandler.handle(ctx, err);
      }
    });
  }

  /**
   * Configures all command handlers
   */
  private setupCommandHandlers(): void {
    // Retrieve all registered commands
    const commands = this.commandRegistry.getAllHandlers();
    
    commands.forEach((handler, commandName) => {
        this.bot.command(commandName, async (ctx: Context) => {
          await handler.execute(ctx);
        });
    });

    this.logger.log(`Configured ${commands.size} command handlers`);
  }

  /**
   * Configures all event handlers
   */
  private setupEventHandlers(): void {
    // Handler for text messages (accepted for conversation)
    const textHandler = this.eventRegistry.getHandler(EventType.TEXT);
    if (textHandler) {
      this.bot.on(message('text'), async (ctx) => {
        // Avoid processing commands as messages
        if (!ctx.message.text.startsWith('/')) {
          await textHandler.handle(ctx);
        }
      });
    }

    // Handler for voice messages (accepted for conversation - future)
    const voiceHandler = this.eventRegistry.getHandler(EventType.VOICE);
    if (voiceHandler) {
      this.bot.on(message('voice'), async (ctx) => {
        await voiceHandler.handle(ctx);
      });
    }

    // Handlers for all unsupported media types
    const unsupportedHandler = this.eventRegistry.getHandler('unsupported_media');
    if (unsupportedHandler) {
      // Photos
      this.bot.on(message('photo'), async (ctx) => {
        await unsupportedHandler.handle(ctx);
      });

      // Audio
      this.bot.on(message('audio'), async (ctx) => {
        await unsupportedHandler.handle(ctx);
      });

      // Documents
      this.bot.on(message('document'), async (ctx) => {
        await unsupportedHandler.handle(ctx);
      });

      // Videos
      this.bot.on(message('video'), async (ctx) => {
        await unsupportedHandler.handle(ctx);
      });

      // Video notes
      this.bot.on(message('video_note'), async (ctx) => {
        await unsupportedHandler.handle(ctx);
      });

      // Stickers
      this.bot.on(message('sticker'), async (ctx) => {
        await unsupportedHandler.handle(ctx);
      });

      // Animated GIFs
      this.bot.on(message('animation'), async (ctx) => {
        await unsupportedHandler.handle(ctx);
      });

      // Contacts
      this.bot.on(message('contact'), async (ctx) => {
        await unsupportedHandler.handle(ctx);
      });

      // Geolocation
      this.bot.on(message('location'), async (ctx) => {
        await unsupportedHandler.handle(ctx);
      });

      // Venues
      this.bot.on(message('venue'), async (ctx) => {
        await unsupportedHandler.handle(ctx);
      });

      // Polls
      this.bot.on(message('poll'), async (ctx) => {
        await this.pollHandler.handle(ctx);
      });

      // Dice
      this.bot.on(message('dice'), async (ctx) => {
        await unsupportedHandler.handle(ctx);
      });
    }

    this.logger.log('Configured event handlers for all message types');
  }

  async launch(): Promise<void> {
    try {
      await this.bot.launch();
      this.logger.log('Telegram bot started successfully');
    } catch (error) {
      this.logger.error('Failed to start Telegram bot:', error);
      throw error;
    }
  }

  stop(reason?: string): void {
    this.logger.log(`Stopping bot${reason ? ` due to ${reason}` : ''}`);
    this.bot.stop(reason);
  }
}