import { generateKeyPairSync, type KeyObject } from 'node:crypto';
import { FlattenedSign } from 'jose';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  A2ACardError,
  canonicalize,
  clearAgentCardCache,
  fetchVerifiedAgentCard,
  splitAgentCardUrl,
  verifyAgentCardSignature,
} from '../../src/a2a/card';

const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const pem = publicKey.export({ type: 'spki', format: 'pem' }).toString();

const unsignedCard = {
  name: 'Remote',
  url: 'https://remote.example/a2a',
  version: '1.0.0',
};

const signCard = async (
  card: Record<string, unknown>,
  key: KeyObject = privateKey,
): Promise<Record<string, unknown>> => {
  const signer = new FlattenedSign(new TextEncoder().encode(canonicalize(card)));
  signer.setProtectedHeader({ alg: 'ES256' });
  const jws = await signer.sign(key);
  return { ...card, signatures: [{ protected: jws.protected, signature: jws.signature }] };
};

const responseOf = (body: unknown): Response =>
  new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });

describe('A2A agent cards', () => {
  beforeEach(() => clearAgentCardCache());

  it('splits the declared URL at /.well-known/', () => {
    expect(splitAgentCardUrl('https://host/a2a/.well-known/agent-card.json')).toEqual({
      baseUrl: 'https://host/a2a',
      cardPath: '.well-known/agent-card.json',
    });
    expect(() => splitAgentCardUrl('https://host/card.json')).toThrow(A2ACardError);
  });

  it('verifies a signed card', async () => {
    const card = await signCard(unsignedCard);
    await expect(verifyAgentCardSignature(card, pem)).resolves.toBeUndefined();
  });

  it('refuses a card without signatures', async () => {
    await expect(verifyAgentCardSignature(unsignedCard, pem)).rejects.toMatchObject({
      code: 'unverified-card',
    });
  });

  it('refuses a tampered card', async () => {
    const card = await signCard(unsignedCard);
    await expect(
      verifyAgentCardSignature({ ...card, name: 'Evil' }, pem),
    ).rejects.toMatchObject({ code: 'unverified-card' });
  });

  it('refuses a card signed with another key', async () => {
    const other = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey;
    const card = await signCard(unsignedCard, other);
    await expect(verifyAgentCardSignature(card, pem)).rejects.toMatchObject({
      code: 'unverified-card',
    });
  });

  it('fetches and verifies a card, then caches it', async () => {
    const card = await signCard(unsignedCard);
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      return responseOf(card);
    }) as unknown as typeof fetch;
    const options = {
      url: 'https://remote.example/.well-known/agent-card.json',
      keyEnvName: 'REMOTE_PUBKEY',
      env: { REMOTE_PUBKEY: pem },
      fetchImpl,
    };
    const verified = await fetchVerifiedAgentCard(options);
    expect(verified.serviceUrl).toBe('https://remote.example/a2a');
    await fetchVerifiedAgentCard(options);
    expect(calls).toBe(1);
  });

  it('fails closed when the key or the card is missing', async () => {
    await expect(
      fetchVerifiedAgentCard({
        url: 'https://remote.example/.well-known/agent-card.json',
        keyEnvName: 'MISSING',
        env: {},
        fetchImpl: (async () => responseOf({})) as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({ code: 'no-verification-key' });

    await expect(
      fetchVerifiedAgentCard({
        url: 'https://remote.example/.well-known/agent-card.json',
        keyEnvName: 'REMOTE_PUBKEY',
        env: { REMOTE_PUBKEY: pem },
        fetchImpl: (async () => new Response('nope', { status: 503 })) as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({ code: 'unreachable-card' });
  });
});
