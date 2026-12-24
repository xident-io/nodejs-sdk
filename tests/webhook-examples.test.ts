import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import * as sdk from '../src/index.js';

/**
 * The signature covers the exact bytes that Xident sent. The Express example
 * parsed every body before its webhook route ran, so it refused every webhook.
 * The Fastify example signed JSON.stringify(request.body), which differs from
 * the bytes sent as soon as they hold an "&" or a space.
 *
 * Both examples run here with small stand-ins for the frameworks. The stand-ins
 * do what Express 5.3 and Fastify 5.12 did with the same bodies.
 */
const SECRET = 'whsec_test';
const EVENT = { id: 'evt_1', type: 'session.failed', created: 1, data: { token: 'xtk_1', metadata: 'a&b' } };

type Answer = { status: number; body: unknown };
type Send = (path: string, text: string, headers: Record<string, string>) => Promise<Answer>;
type Handler = (req: any, res: any, next?: () => void) => unknown;

/** The first parser that reads a body ends it: a later one finds nothing. */
function express(): [unknown, Send] {
  const layers: [path: string | null, handler: Handler][] = [];
  const parse = (read: (text: string) => unknown): Handler => (req, _res, next) => {
    if (!req.done) Object.assign(req, { body: read(req.text), done: true });
    next?.();
  };
  const app = {
    use: (handler: Handler) => layers.push([null, handler]),
    get: () => {},
    post: (path: string, ...handlers: Handler[]) => handlers.forEach((handler) => layers.push([path, handler])),
    listen: () => {},
  };
  const framework = Object.assign(() => app, { json: () => parse((text) => JSON.parse(text)), raw: () => parse((text) => Buffer.from(text)) });
  return [framework, async (path, text, headers) => {
    const answer: Answer = { status: 200, body: undefined };
    const res = { status: (status: number) => Object.assign(answer, { status }) && res, json: (body: unknown) => { answer.body = body; } };
    const req = { text, headers };
    const mine = layers.filter(([at]) => at === null || at === path).map(([, handler]) => handler);
    const run = async (at: number): Promise<void> => { await mine[at]?.(req, res, () => { void run(at + 1); }); };
    await run(0);
    return answer;
  }];
}

/** A parser counts for the scope that added it, and for no route outside. */
function fastify(): [unknown, Send] {
  type Parser = (request: unknown, body: string, done: (err: Error | null, body?: unknown) => void) => void;
  const routes = new Map<string, () => [Handler, Parser]>();
  const scope = (inherited: Parser): unknown => {
    let parser = inherited;
    return {
      log: { info: () => {}, error: () => {} },
      get: () => {},
      listen: () => {},
      post: (path: string, ...rest: unknown[]) => routes.set(path, () => [rest.at(-1) as Handler, parser]),
      addContentTypeParser: (type: string, options: unknown, own: Parser) => {
        expect([type, options]).toEqual(['application/json', { parseAs: 'string' }]);
        parser = own;
      },
      register: (plugin: (child: unknown) => unknown) => plugin(scope(parser)),
    };
  };
  const app = scope((_request, body, done) => done(null, JSON.parse(body)));
  return [() => app, async (path, text, headers) => {
    const [handler, parser] = routes.get(path)!();
    const answer: Answer = { status: 200, body: undefined };
    const reply = { status: (status: number) => { answer.status = status; return reply; }, send: (body: unknown) => body };
    const body = await new Promise((resolve, reject) => { parser({}, text, (err, value) => (err ? reject(err) : resolve(value))); });
    answer.body = await handler({ headers, body }, reply);
    return { ...answer, parsed: body } as Answer;
  }];
}

function start(name: 'express' | 'fastify'): Send {
  const [framework, send] = name === 'express' ? express() : fastify();
  const js = ts.transpileModule(readFileSync(`examples/${name}.ts`, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const load = (from: string) => (from === name ? { __esModule: true, default: framework } : sdk);
  const env = { XIDENT_SECRET_KEY: 'sk_test_x', XIDENT_WEBHOOK_SECRET: SECRET };
  new Function('require', 'exports', 'process', js)(load, {}, { env, exit: () => {} });
  return send;
}

const signature = (text: string) => {
  const at = Math.floor(Date.now() / 1000);
  return { 'x-xident-signature': `t=${at},v1=${createHmac('sha256', SECRET).update(`${at}.${text}`).digest('hex')}` };
};

describe.each(['express', 'fastify'] as const)('the webhook of examples/%s.ts', (name) => {
  it.each([
    ['as JSON.stringify writes it', JSON.stringify(EVENT)],
    ['with spaces', JSON.stringify(EVENT, null, 2)],
    ['with an escaped "&", as our API writes it', JSON.stringify(EVENT).replace('&', '\\u0026')],
  ])('takes a signed body %s', async (_name, text) => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    expect(await start(name)('/webhooks/xident', text, signature(text))).toMatchObject({ status: 200, body: { received: true } });
  });

  it('refuses a body that is not the signed one, also when only a space differs', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const send = start(name);
    for (const text of [JSON.stringify({ ...EVENT, type: 'session.success' }), JSON.stringify(EVENT, null, 1)]) {
      expect(await send('/webhooks/xident', text, signature(JSON.stringify(EVENT)))).toMatchObject({ status: 400, body: { error: 'Invalid webhook' } });
    }
  });
});

it('the other routes of examples/fastify.ts still get parsed JSON', async () => {
  expect(await start('fastify')('/api/verify', '{"a":1}', {})).toMatchObject({ status: 401, parsed: { a: 1 } });
});
