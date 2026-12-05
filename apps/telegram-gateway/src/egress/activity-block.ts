import { ACTIVITY_MAX_CHARS } from '@shared/contracts/telegram-limits';
import { maskSecrets } from '@shared/trace/mask';
import { escapeHtml } from './html';

export type ActivityStatus = 'running' | 'pending' | 'done' | 'error';

export interface ActivityStep {
  stepId: string;
  label: string;
  status: ActivityStatus;
  agentAttribution?: string;
  argumentsSummary?: string;
  durationMs?: number;
}

const iconFor = (status: ActivityStatus): string => {
  switch (status) {
    case 'running':
      return '⚙️';
    case 'pending':
      return '⏳';
    case 'done':
      return '✅';
    case 'error':
      return '⛔';
  }
};

const truncate = (value: string, max: number): string =>
  value.length <= max ? value : `${value.slice(0, Math.max(0, max - 1))}…`;

const maskSummary = (value: string): string => {
  try {
    const parsed: unknown = JSON.parse(value);
    return JSON.stringify(maskSecrets(parsed).value);
  } catch {
    return value
      .replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]')
      .replace(/sk-[A-Za-z0-9]{16,}/g, '[REDACTED]')
      .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[REDACTED]');
  }
};

const lineFor = (step: ActivityStep, verbose: boolean): string => {
  const source = step.agentAttribution ? `[${escapeHtml(step.agentAttribution)}] ` : '';
  const label = `<code>${escapeHtml(step.label)}</code>`;
  if (!verbose) return `${iconFor(step.status)} ${source}${label}`;
  const args = step.argumentsSummary
    ? ` <i>${escapeHtml(truncate(maskSummary(step.argumentsSummary), 200))}</i>`
    : '';
  const duration = step.durationMs !== undefined ? ` (${Math.round(step.durationMs)} ms)` : '';
  return `${iconFor(step.status)} ${source}${label}${args}${duration}`;
};

/** Renders the expandable activity block; keeps the newest lines when the cap is reached. */
export const renderActivityBlock = (steps: readonly ActivityStep[], verbose: boolean): string => {
  if (steps.length === 0) return '';
  const lines = steps.map((step) => lineFor(step, verbose));
  const kept: string[] = [];
  let length = 0;
  for (const line of lines) {
    const extra = line.length + 1;
    if (length + extra > ACTIVITY_MAX_CHARS - 1 && kept.length > 0) break;
    kept.push(line);
    length += extra;
  }
  const truncated = kept.length < lines.length;
  if (truncated) kept.push('…');
  const body = kept.join('\n');
  return `<blockquote expandable>${body}</blockquote>`;
};
