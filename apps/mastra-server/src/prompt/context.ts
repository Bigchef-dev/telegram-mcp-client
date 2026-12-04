export interface RunContextEntry {
  description?: string;
  value?: string;
}

/** Renders AG-UI run context (e.g. the current date) as a prompt preamble. */
export const renderRunContext = (context: RunContextEntry[] | undefined): string =>
  (context ?? [])
    .filter((entry): entry is { description?: string; value: string } => typeof entry?.value === 'string')
    .map((entry) => `${entry.description ?? 'context'}: ${entry.value}`)
    .join('\n');

/** Prepends the run context to the user text, leaving it untouched when empty. */
export const withRunContext = (text: string, context: RunContextEntry[] | undefined): string => {
  const block = renderRunContext(context);
  return block ? `${block}\n\n${text}` : text;
};
