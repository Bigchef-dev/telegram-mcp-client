export interface ValidationIssue {
  path: string;
  message: string;
}

export interface ConfigSource {
  path: string;
  usedDefaults: boolean;
  interpolations: string[];
}

/** Fail-fast error carrying every validation issue (never field values). */
export class SystemConfigError extends Error {
  readonly issues: ValidationIssue[];
  readonly source: ConfigSource;

  constructor(message: string, issues: ValidationIssue[], source: ConfigSource) {
    super(message);
    this.name = 'SystemConfigError';
    this.issues = issues;
    this.source = source;
  }
}

export const formatValidationIssues = (issues: ValidationIssue[]): string =>
  issues.map((issue) => `- ${issue.path}: ${issue.message}`).join('\n');

export const formatConfigError = (error: SystemConfigError): string => {
  const location = error.source.path || '(defaults)';
  const issues = formatValidationIssues(error.issues);
  return issues.length > 0
    ? `${error.message} (${location}):\n${issues}`
    : `${error.message} (${location})`;
};

/** Renders a Zod path array as `a.b[0].c`. */
export const formatPath = (path: ReadonlyArray<string | number>): string => {
  let result = '';
  for (const segment of path) {
    if (typeof segment === 'number') result += `[${segment}]`;
    else result += result.length > 0 ? `.${segment}` : segment;
  }
  return result;
};
