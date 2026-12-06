/** Per-user preferences that must survive a gateway restart. */
export interface UserPreferenceStore {
  getVerbose(userId: string): Promise<boolean>;
  setVerbose(userId: string, enabled: boolean): Promise<void>;
  /** Explicit `/language` choice, or `null` when the user has not chosen one. */
  getLanguage(userId: string): Promise<string | null>;
  setLanguage(userId: string, locale: string): Promise<void>;
}
