export interface SendExtra {
  parse_mode?: 'HTML';
}

export interface Sender {
  sendMessage(chatId: string, text: string, extra?: SendExtra): Promise<{ messageId: number }>;
  editMessageText(chatId: string, messageId: number, text: string, extra?: SendExtra): Promise<void>;
  sendJsonFile(chatId: string, filename: string, data: unknown): Promise<void>;
}
