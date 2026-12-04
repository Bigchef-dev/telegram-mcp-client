import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { generateKeyPairSync } from 'node:crypto';
import { FlattenedSign } from 'jose';
import { canonicalize } from '@shared/a2a/card';

export type FakeReply = (message: string, callIndex: number) => unknown;

export interface FakeA2A {
  baseUrl: string;
  publicKeyPem: string;
  calls: Array<{ method: string; params: unknown; headers: Record<string, string | string[] | undefined> }>;
  close(): Promise<void>;
}

const readBody = (req: IncomingMessage): Promise<string> =>
  new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });

const send = (res: ServerResponse, status: number, body: unknown): void => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

/**
 * Minimal A2A peer: serves a signed agent card and answers `message/send`
 * JSON-RPC calls with canned tasks. Used by the delegation tests.
 */
export async function startFakeA2A(
  reply: FakeReply,
  options: { sign?: boolean } = {},
): Promise<FakeA2A> {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const calls: FakeA2A['calls'] = [];
  let baseUrl = '';

  const sign = async (card: Record<string, unknown>): Promise<Record<string, unknown>> => {
    const signer = new FlattenedSign(new TextEncoder().encode(canonicalize(card)));
    signer.setProtectedHeader({ alg: 'ES256' });
    const jws = await signer.sign(privateKey);
    return { ...card, signatures: [{ protected: jws.protected, signature: jws.signature }] };
  };

  const server: Server = createServer((req, res) => {
    void (async () => {
      if (req.method === 'GET' && req.url === '/.well-known/agent-card.json') {
        const card = { name: 'Fake', version: '1.0.0', url: `${baseUrl}/rpc` };
        send(res, 200, options.sign === false ? card : await sign(card));
        return;
      }
      if (req.method === 'POST' && req.url === '/rpc') {
        const raw = await readBody(req);
        const envelope = JSON.parse(raw) as { id?: string; method?: string; params?: unknown };
        calls.push({ method: envelope.method ?? '', params: envelope.params, headers: req.headers });
        if (envelope.method === 'tasks/cancel') {
          send(res, 200, {
            jsonrpc: '2.0',
            id: envelope.id,
            result: { kind: 'task', id: 't1', status: { state: 'canceled' } },
          });
          return;
        }
        const params = envelope.params as { message?: { parts?: Array<{ text?: string }> } };
        const text = params.message?.parts?.[0]?.text ?? '';
        send(res, 200, { jsonrpc: '2.0', id: envelope.id, result: reply(text, calls.length - 1) });
        return;
      }
      res.writeHead(404).end();
    })();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  if (typeof address === 'string' || address === null) throw new Error('no fake A2A address');
  baseUrl = `http://127.0.0.1:${address.port}`;

  return {
    baseUrl,
    publicKeyPem,
    calls,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  };
}
