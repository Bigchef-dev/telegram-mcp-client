/** Per-user preferences that must survive a gateway restart. */
export interface UserPreferenceStore {
  getVerbose(userId: string): Promise<boolean>;
  setVerbose(userId: string, enabled: boolean): Promise<void>;
}
