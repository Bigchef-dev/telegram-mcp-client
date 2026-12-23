import { Agent, GenerateTextResult, MastraMessageV2 } from '@mastra/core';
import { mistral } from '@ai-sdk/mistral';
import { z } from 'zod';
import { UserMemoryService } from '../../memory/user-memory.service';
import { POLL_PROMPT } from './base.prompt';
import { MCPTelegramClient } from '../mcp.client';
import { Memory } from '@mastra/memory';
import { Injectable } from '@nestjs/common';
import { generateId } from 'ai';

/**
 * Poll Agent with user-isolated memory
 */
@Injectable()
export class PollAgent  {
  private static MODEL_NAME = 'mistral-small-latest';
  private agent: Agent;
  private memory: Memory;

  constructor(private userMemoryService: UserMemoryService, private mcpClient: MCPTelegramClient) {
    this.createAgent();
  }

  async createAgent() {
    this.memory = this.userMemoryService.getMemory('poll-telegram-assistant');
    this.agent = new Agent({
      name: 'poll-telegram-assistant',
      description: 'Assistant Telegram pour sondages et enquêtes avec mémoire isolée par utilisateur',
      instructions: POLL_PROMPT,
      memory: this.memory,
      model: mistral(PollAgent.MODEL_NAME),
      tools: await this.mcpClient.getTools(),
    });
  }

  // Schema for agent inputs
  inputSchema = z.object({
    message: z.string().describe('Le message de l\'utilisateur Telegram'),
    userId: z.string().describe('L\'ID de l\'utilisateur Telegram'),
    chatId: z.string().describe('L\'ID du chat Telegram'),
    context: z.object({
      messageType: z.enum(['text', 'command', 'voice', 'photo']).describe('Le type de message'),
      userName: z.string().optional().describe('Le nom d\'utilisateur'),
      timestamp: z.string().describe('Timestamp du message'),
    }).describe('Contexte du message'),
  });

  async addContextToMemory(chatId: string, message: string, userId?: string) {
    // Add new message
    
    const messageToSave : MastraMessageV2 = {
            id: generateId(),
            type: 'text',
            role: 'assistant', // PATCH: We can only use assistant ⚠️ May cause issues (https://www.answeroverflow.com/m/1429847467607986188). Use another storage for the optimal solution
            createdAt: new Date(),
            content: {
              format: 2,
              parts: [{text: message, type: 'text'}],
            },
            threadId: chatId,
            resourceId: userId,
          }

    const memory = await this.agent.getMemory()
    // Add message to stack of the thread


    await memory.saveMessages({
      messages: [messageToSave],
      format: "v2" // This tells Mastra how to process the array
        });
    }

  /**
   * Processes a user message with the Poll agent and isolated memory
   */
  async processUserMessage(input: z.infer<typeof this.inputSchema>) : ReturnType<typeof this.agent.generateVNext> {  
    const { message, userId, chatId } = input;
    
    try {

      const result = await this.agent.generateVNext(
      [
        { role: 'user', content: message }
      ],
      {
        // Memory configuration for this conversation
        memory: {
          thread: `${chatId}`, // Unique conversation thread ID
          resource: userId, // User resource for working memory
          
        },
        maxSteps: 5, // Limits tool interactions to avoid complex sequences
      }
    );
    return result;
    } catch (error) {
      console.log(error);
      await this.memory.deleteThread(chatId);
      throw error;
    }
  }
}