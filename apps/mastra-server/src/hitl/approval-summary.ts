import type { HitlContextEntry } from '@shared/hitl/protocol';
import { maskSecrets } from '@shared/trace/mask';

export interface ApprovalRequestCard {
  summary: string;
  prompt: string;
  context: HitlContextEntry[];
}

const ACTION_LABELS: Array<[RegExp, string]> = [
  [/^create|^add|^new/i, 'Création'],
  [/^update|^edit|^modify|^patch/i, 'Modification'],
  [/^delete|^remove/i, 'Suppression'],
];

const FIELD_LABELS: Record<string, string> = {
  summary: 'Titre',
  title: 'Titre',
  name: 'Nom',
  calendar: 'Calendrier',
  calendar_id: 'Calendrier',
  calendarId: 'Calendrier',
  start: 'Début',
  start_date: 'Début',
  dtstart: 'Début',
  end: 'Fin',
  end_date: 'Fin',
  dtend: 'Fin',
  uid: 'Événement',
  event_id: 'Événement',
  eventId: 'Événement',
  id: 'Identifiant',
  location: 'Lieu',
  description: 'Description',
};

const PREFERRED = [
  'summary',
  'title',
  'name',
  'calendar',
  'calendar_id',
  'calendarId',
  'start',
  'start_date',
  'dtstart',
  'end',
  'end_date',
  'dtend',
  'location',
  'uid',
  'event_id',
  'eventId',
  'id',
];

const MAX_CONTEXT = 6;
const truncate = (value: string, max = 200): string =>
  value.length <= max ? value : `${value.slice(0, max - 1)}…`;

/** Mastra passes `{ context, runtimeContext }` to `execute`; unwrap the tool input. */
const unwrap = (input: unknown): unknown =>
  input && typeof input === 'object' && 'context' in input
    ? (input as { context?: unknown }).context
    : input;

const scalarEntries = (input: unknown): Array<[string, string]> => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return [];
  const masked = maskSecrets(input).value as Record<string, unknown>;
  const entries: Array<[string, string]> = [];
  for (const [key, value] of Object.entries(masked)) {
    if (typeof value === 'string' && value.trim()) entries.push([key, value.trim()]);
    else if (typeof value === 'number' || typeof value === 'boolean') entries.push([key, String(value)]);
  }
  return entries;
};

const labelFor = (key: string): string => FIELD_LABELS[key] ?? key;
const valueFor = (key: string, value: string): string =>
  ['description', 'location'].includes(key) ? truncate(value, 120) : truncate(value);

/**
 * Builds the structured validation card for a mutating MCP tool call, so the
 * user sees which action, target and payload they are approving.
 */
export function describeApprovalRequest(
  bareName: string,
  serverId: string,
  args: unknown,
): ApprovalRequestCard {
  const action = ACTION_LABELS.find(([pattern]) => pattern.test(bareName))?.[1] ?? 'Action';
  const entries = scalarEntries(unwrap(args));
  const byKey = new Map(entries);
  const title = byKey.get('summary') ?? byKey.get('title') ?? byKey.get('name');
  const ordered = [
    ...PREFERRED.filter((key) => byKey.has(key)).map((key) => [key, byKey.get(key)!] as const),
    ...entries.filter(([key]) => !PREFERRED.includes(key)),
  ];

  const context: HitlContextEntry[] = [
    { label: 'Outil', value: truncate(`${serverId}/${bareName}`, 120) },
    ...ordered.map(([key, value]) => ({ label: truncate(labelFor(key), 40), value: valueFor(key, value) })),
  ].slice(0, MAX_CONTEXT);

  return {
    summary: title ? `${action} — ${truncate(title, 120)}` : `${action} à valider`,
    prompt: `Confirmer l'exécution de « ${bareName} » sur ${serverId} ?`,
    context,
  };
}
