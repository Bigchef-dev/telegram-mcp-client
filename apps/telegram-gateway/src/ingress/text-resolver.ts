export interface PollSummary {
  question: string;
  options: string[];
  isAnonymous: boolean;
  allowsMultipleAnswers: boolean;
  type: 'regular' | 'quiz';
  correctOptionId?: number;
  explanation?: string;
  totalVoterCount?: number;
}

export const FORWARDED_PREFIX = 'The user forwarded this message: ';

/** Renders a Telegram poll as descriptive text for the agent. */
export function formatPoll(poll: PollSummary): string {
  const kind = poll.type === 'quiz' ? 'QUIZ' : 'POLL';
  const anonymity = poll.isAnonymous ? 'anonymous' : 'public';
  const answers = poll.allowsMultipleAnswers ? 'multiple answers' : 'single answer';
  const lines = [
    `📊 ${kind} (${anonymity}, ${answers})`,
    `Question: ${poll.question}`,
    'Options:',
    ...poll.options.map((option, index) => `${index + 1}. ${option}`),
  ];
  if (poll.totalVoterCount !== undefined) {
    lines.push(`Total votes: ${poll.totalVoterCount}`);
  }
  if (poll.type === 'quiz' && poll.correctOptionId !== undefined) {
    lines.push(`Correct option: ${poll.options[poll.correctOptionId] ?? 'unknown'}`);
  }
  if (poll.explanation) {
    lines.push(`Explanation: ${poll.explanation}`);
  }
  return lines.join('\n');
}

/** Merges caption and OCR text without losing either source. */
export function mergeCaptionAndOcr(caption: string | undefined, ocrText: string): string {
  const parts = [caption?.trim(), ocrText.trim()].filter((part) => part && part.length > 0);
  return parts.join('\n').trim();
}

export function withForwardedPrefix(text: string, forwarded: boolean | undefined): string {
  return forwarded ? `${FORWARDED_PREFIX}${text}` : text;
}
