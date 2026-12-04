export const DEFAULT_TIMEZONE = 'Europe/Paris';
const DEFAULT_LOCALE = 'fr-FR';

/** True when `timeZone` is a time zone known to the runtime (IANA identifier). */
export const isValidTimeZone = (timeZone: string): boolean => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone }).format(new Date());
    return true;
  } catch {
    return false;
  }
};

/**
 * Human-readable current date and time used as run context, so the agent can
 * resolve relative dates ("demain", "mardi prochain") instead of guessing.
 */
export const describeCurrentTime = (
  at: Date,
  timeZone: string = DEFAULT_TIMEZONE,
  locale: string = DEFAULT_LOCALE,
): string => {
  const local = new Intl.DateTimeFormat(locale, {
    timeZone,
    dateStyle: 'full',
    timeStyle: 'short',
  }).format(at);
  return `${at.toISOString()} (${timeZone} : ${local})`;
};
