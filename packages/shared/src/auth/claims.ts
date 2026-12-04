import { z } from 'zod';

/** Subject used before user identity exists (single-user / service-to-service calls). */
export const SERVICE_SUBJECT = 'service';

export const AccessClaimsSchema = z
  .object({
    sub: z.string().min(1).max(64),
    roles: z.array(z.string().min(1).max(64)).max(50).default([]),
    chatId: z.string().min(1).max(64),
    agentId: z.string().min(1).max(64).optional(),
  })
  .strict();
export type AccessClaims = z.infer<typeof AccessClaimsSchema>;

export interface VerifiedClaims extends AccessClaims {
  iat: number;
  exp: number;
}
