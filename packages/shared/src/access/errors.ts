/** Raised when the identity resolves to no usable agent (FR-021). */
export class AccessDeniedError extends Error {
  constructor(message = 'Access denied') {
    super(message);
    this.name = 'AccessDeniedError';
  }
}

export interface AgentChoice {
  agentId: string;
  agentName: string;
}

/** Raised when the conversation has no selection and several agents are permitted (FR-028). */
export class AgentSelectionRequiredError extends Error {
  readonly choices: AgentChoice[];

  constructor(choices: AgentChoice[]) {
    super('Agent selection required');
    this.name = 'AgentSelectionRequiredError';
    this.choices = choices;
  }
}
