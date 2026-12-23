import { Injectable, Logger } from '@nestjs/common';
import { ICommandHandler } from '../commands/base/command.interface';

/**
 * Registry for command handlers
 */
@Injectable()
export class CommandRegistry {
  private readonly logger = new Logger(CommandRegistry.name);
  private readonly handlers = new Map<string, ICommandHandler>();

  /**
   * Registers a command handler
   */
  register(handler: ICommandHandler): void {
    const commandName = handler.getCommandName();
    
    if (this.handlers.has(commandName)) {
      this.logger.warn(`Command ${commandName} is already registered, overriding...`);
    }

    this.handlers.set(commandName, handler);
    this.logger.log(`Registered command handler: ${commandName}`);
  }

  /**
   * Retrieves a handler by command name
   */
  getHandler(commandName: string): ICommandHandler | undefined {
    return this.handlers.get(commandName);
  }

  /**
   * Retrieves all registered handlers
   */
  getAllHandlers(): Map<string, ICommandHandler> {
    return new Map(this.handlers);
  }

  /**
   * Retrieves the list of available commands
   */
  getAvailableCommands(): Array<{ name: string; description: string }> {
    return Array.from(this.handlers.values()).map(handler => ({
      name: handler.getCommandName(),
      description: handler.getDescription()
    }));
  }

  /**
   * Checks whether a command exists
   */
  hasCommand(commandName: string): boolean {
    return this.handlers.has(commandName);
  }

  /**
   * Removes a handler
   */
  unregister(commandName: string): boolean {
    const result = this.handlers.delete(commandName);
    if (result) {
      this.logger.log(`Unregistered command handler: ${commandName}`);
    }
    return result;
  }
}