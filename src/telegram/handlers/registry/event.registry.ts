import { Injectable, Logger } from '@nestjs/common';
import { IEventHandler } from '../events/event.interface';

/**
 * Registry for event handlers
 */
@Injectable()
export class EventRegistry {
  private readonly logger = new Logger(EventRegistry.name);
  private readonly handlers = new Map<string, IEventHandler>();

  /**
   * Registers an event handler
   */
  register(handler: IEventHandler): void {
    const eventType = handler.getEventType();
    
    if (this.handlers.has(eventType)) {
      this.logger.warn(`Event handler for ${eventType} is already registered, overriding...`);
    }

    this.handlers.set(eventType, handler);
    this.logger.log(`Registered event handler: ${eventType}`);
  }

  /**
   * Retrieves a handler by event type
   */
  getHandler(eventType: string): IEventHandler | undefined {
    return this.handlers.get(eventType);
  }

  /**
   * Retrieves all registered handlers
   */
  getAllHandlers(): Map<string, IEventHandler> {
    return new Map(this.handlers);
  }

  /**
   * Checks whether a handler exists for an event type
   */
  hasHandler(eventType: string): boolean {
    return this.handlers.has(eventType);
  }

  /**
   * Removes an event handler
   */
  unregister(eventType: string): boolean {
    const result = this.handlers.delete(eventType);
    if (result) {
      this.logger.log(`Unregistered event handler: ${eventType}`);
    }
    return result;
  }
}