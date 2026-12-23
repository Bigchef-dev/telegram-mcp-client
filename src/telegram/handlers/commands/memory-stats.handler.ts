import { Injectable } from '@nestjs/common';
import { Context } from 'telegraf';
import { BaseCommandHandler } from './base/base-command.handler';
import { CommandMetadata } from './base/command.interface';
import { UserMemoryService } from '@/memory/user-memory.service';

/**
 * Handler for the /memory_stats command - Displays detailed memory statistics
 */
@Injectable()
export class MemoryStatsCommandHandler extends BaseCommandHandler {

  public readonly metadata: CommandMetadata = {
    name: 'memory_stats',
    description: 'Affiche des statistiques détaillées sur votre mémoire de conversation',
  };

  constructor(private readonly userMemory: UserMemoryService) {
    super();
  }

  async execute(ctx: Context): Promise<void> {
    try {
      // Retrieve the user's information
      const userId = ctx.from?.id?.toString();
      const chatId = ctx.chat?.id?.toString();

      if (!userId || !chatId) {
        await ctx.reply('❌ Impossible de récupérer vos informations d\'utilisateur.');
        return;
      }

      // Retrieve memory statistics via MastraService
      const memoryStats = this.userMemory.getUserMemoryStats(userId);
      const activeUsers = this.userMemory.getActiveMemoryAgents();

      // Format the statistics
      const statsMessage = `📊 **Statistiques de Mémoire Détaillées**

👤 **Votre Profil:**
• 🆔 ID Utilisateur: \`${userId}\`
• 💬 Chat ID: \`${chatId}\`
• 🧵 Thread ID: \`${userId}-${chatId}\`

💾 **Stockage:**
• 📁 Fichier DB: \`${memoryStats?.databaseFile || 'N/A'}\`
• 🧠 Mémoire active: ${memoryStats?.isActive ? '✅ Oui' : '❌ Non'}
• 🧠 Mémoire configurée: ${memoryStats?.hasMemory ? '✅ Oui' : '❌ Non'}

🌍 **Statistiques Globales:**
• 👥 Utilisateurs actifs: ${activeUsers.length}
• 🗄️ Système: Mastra Memory avec LibSQL
• ⚡ Statut: ${memoryStats?.isActive ? 'Opérationnel' : 'Initialisation'}
`;

      await ctx.reply(statsMessage, { parse_mode: 'Markdown' });

      this.logger.log(`Memory stats displayed for user ${userId} in chat ${chatId}`);

    } catch (error) {
      this.logger.error('Error in memory stats command:', error);
      await ctx.reply('❌ Erreur lors de l\'affichage des statistiques de mémoire.');
    }
  }
}