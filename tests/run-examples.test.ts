import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as sdk from '../src/index.js';

/**
 * People copy the examples, so each one runs here: the package is the real one,
 * `fetch` answers its requests, and the frameworks are small stand-ins. They do
 * what Express 5.3 and Fastify 5.12 did with the same bodies.
 *
 * The signature covers the exact bytes that Xident sent. JSON.stringify of the
 * parsed body differs from them as soon as they hold an "&" or a space.
 */
const SECRET = 'whsec_test';
const EVENT = { id: 'evt_1', type: 'session.failed', created: 1, data: { token: 'xtk_1', metadata: 'a&b' } };
const TRY_AGAIN = 'We cannot read your result right now. Please open this page again in a few minutes.';
/** Every address carries the hint of a review: the result decides, never the address. */
const QUERY = { token: 'xtk_1', status: 'success', user_id: 'user-1', xident_review: 'pending' };
const FILES = ['examples/express.ts', 'examples/fastify.ts', 'examples/nextjs-app-router.ts', 'README.md'] as const;
type File = (typeof FILES)[number];

type Answer = { status: number; body?: unknown; to?: string; parsed?: unknown };
type Site = {
  webhook: (text: string, headers: Record<string, string>, path?: string) => Promise<Answer>;
  callback: (user: string | null, query?: Record<string, string>) => Promise<Answer>;
};
type Handler = (req: any, res: any, next?: () => void) => unknown;

/** The first parser that reads a body ends it: a later one finds nothing. */
function express(): [unknown, Site] {
  const layers: [path: string | null, handler: Handler][] = [];
  const parse = (read: (text: string) => unknown): Handler => (req, _res, next) => {
    if (!req.done) Object.assign(req, { body: read(req.text), done: true });
    next?.();
  };
  const route = (path: string, ...handlers: Handler[]) => handlers.forEach((handler) => layers.push([path, handler]));
  const app = { use: (handler: Handler) => layers.push([null, handler]), get: route, post: route, listen: () => {} };
  const framework = Object.assign(() => app, { json: () => parse((text) => JSON.parse(text)), raw: () => parse((text) => Buffer.from(text)) });
  const send = async (path: string, req: object): Promise<Answer> => {
    const answer: Answer = { status: 200 };
    const res = {
      status: (status: number) => Object.assign(answer, { status }) && res,
      json: (body: unknown) => { answer.body = body; },
      send: (body: unknown) => { answer.body = body; },
      redirect: (to: string) => { Object.assign(answer, { status: 302, to }); },
    };
    const mine = layers.filter(([at]) => at === null || at === path).map(([, handler]) => handler);
    const run = async (at: number): Promise<void> => {
      let after: Promise<void> | undefined;
      await mine[at]?.(req, res, () => { after = run(at + 1); });
      await after;
    };
    await run(0);
    return answer;
  };
  return [framework, {
    webhook: (text, headers, path = '/webhooks/xident') => send(path, { text, headers }),
    callback: (user, query = QUERY) => send('/verify/callback', { query, user: user ? { id: user } : undefined }),
  }];
}

/** A parser counts for the scope that added it, and for no route outside. */
function fastify(): [unknown, Site] {
  type Parser = (request: unknown, body: string, done: (err: Error | null, body?: unknown) => void) => void;
  const routes = new Map<string, () => [Handler, Parser]>();
  const scope = (inherited: Parser): unknown => {
    let parser = inherited;
    const route = (path: string, ...rest: unknown[]) => routes.set(path, () => [rest.at(-1) as Handler, parser]);
    return {
      log: { info: () => {}, error: () => {} },
      get: route,
      post: route,
      listen: () => {},
      addContentTypeParser: (type: string, options: unknown, own: Parser) => {
        expect([type, options]).toEqual(['application/json', { parseAs: 'string' }]);
        parser = own;
      },
      register: (plugin: (child: unknown) => unknown) => plugin(scope(parser)),
    };
  };
  const app = scope((_request, body, done) => done(null, JSON.parse(body)));
  const send = async (path: string, request: object, text?: string): Promise<Answer> => {
    const [handler, parser] = routes.get(path)!();
    const answer: Answer = { status: 200 };
    const reply = {
      status: (status: number) => { answer.status = status; return reply; },
      send: (body: unknown) => body,
      redirect: (to: string) => { Object.assign(answer, { status: 302, to }); },
    };
    const parsed = text === undefined ? undefined : await new Promise((resolve, reject) => { parser({}, text, (err, value) => (err ? reject(err) : resolve(value))); });
    const body = await handler({ ...request, body: parsed, log: { info: () => {}, error: () => {} } }, reply);
    return { ...answer, body, parsed };
  };
  return [() => app, {
    webhook: (text, headers, path = '/webhooks/xident') => send(path, { headers }, text),
    callback: (user, query = QUERY) => send('/verify/callback', { query, user: user ? { id: user } : undefined }),
  }];
}

const compile = (source: string) => ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText;

/** Without a retry, so that a 500 answers at once. */
class Xident extends sdk.Xident {
  constructor(key: string) { super(key, { maxRetries: 0 }); }
}
const xident = { ...sdk, Xident };

/** Runs a source and gives back its exports. `scope` holds the names that it expects around it. */
function run(source: string, modules: Record<string, unknown>, secret: string | undefined, scope: Record<string, unknown> = {}): any {
  const exports = {};
  const load = (from: string) => {
    if (!(from in modules)) throw new Error(`unknown module ${from}`);
    return modules[from];
  };
  const env = { XIDENT_SECRET_KEY: 'sk_test_x', XIDENT_WEBHOOK_SECRET: secret, NEXT_PUBLIC_APP_URL: 'https://site.test' };
  new Function('require', 'exports', 'process', ...Object.keys(scope), compile(source))(load, exports, { env, exit: () => {} }, ...Object.values(scope));
  return exports;
}

/** The two handlers that the Next.js example holds as comments, each a file of its own. */
function nextjs(secret: string | undefined): Site {
  class NextResponse {
    answer: Answer;
    constructor(body: unknown, options: { status?: number } = {}) { this.answer = { status: options.status ?? 200, body }; }
    static json(body: unknown, options?: { status?: number }) { return new NextResponse(body, options); }
    static redirect(to: string) {
      const response = new NextResponse(undefined);
      response.answer = { status: 302, to: to.replace('https://site.test', '') };
      return response;
    }
  }
  const text = readFileSync('examples/nextjs-app-router.ts', 'utf8');
  const file = (method: string) => {
    const block = text.split('/**').find((part) => part.includes(`* export async function ${method}(`))!;
    const lines = block.slice(0, block.indexOf('\n */')).split('\n').map((line) => line.replace(/^ \* ?/, ''));
    return lines.slice(lines.findIndex((line) => line.startsWith('import '))).join('\n');
  };
  const modules = { 'next/server': { NextRequest: Object, NextResponse }, '@xident/node': xident };
  let signedIn: string | null = null;
  const callback = run(file('GET'), modules, secret, { getSignedInUserId: async () => signedIn });
  const webhook = run(file('POST'), modules, secret, { NextResponse, xident: new Xident('sk_test_x'), REQUIRED_MIN_AGE: 18 });
  return {
    webhook: async (body, headers) => (await webhook.POST({
      text: async () => body, json: async () => JSON.parse(body), headers: new Map(Object.entries(headers)),
    })).answer,
    callback: async (user, query = QUERY) => {
      signedIn = user;
      return (await callback.GET({ nextUrl: { searchParams: new Map(Object.entries(query)) } })).answer;
    },
  };
}

function start(file: File, secret: string | undefined = SECRET): Site {
  if (file === 'examples/nextjs-app-router.ts') return nextjs(secret);
  const [framework, site] = file === 'examples/fastify.ts' ? fastify() : express();
  let source = readFileSync(file, 'utf8');
  let scope = {};
  if (file === 'README.md') {
    const blocks = [...source.matchAll(/```typescript\n([\s\S]*?)```/g)].map(([, code]) => code!);
    source = blocks.filter((code) => /^app\.(get|post)\(/m.test(code)).join('\n');
    scope = { app: (framework as () => unknown)(), express: framework, xident: new Xident('sk_test_x') };
  }
  const modules = { express: { __esModule: true, default: framework }, fastify: { __esModule: true, default: framework }, '@xident/node': xident };
  run(source, modules, secret, scope);
  return site;
}

/** What the API answers to the next read of a result. */
function api(status: number, data?: object) {
  const body = data ? { success: true, data } : { success: false, error: { code: 'X', message: 'internal words' } };
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })));
}

const result = (status: string, more: object = {}, gate = 18) => ({
  token: 'xtk_1', status, verified: status === 'success', external_user_id: 'user-1',
  checks: { age: { performed: true, passed: status === 'success', gate } }, ...more,
});

const signature = (text: string, secret = SECRET) => {
  const at = Math.floor(Date.now() / 1000);
  return { 'x-xident-signature': `t=${at},v1=${createHmac('sha256', secret).update(`${at}.${text}`).digest('hex')}` };
};

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe.each(FILES)('the callback of %s', (file) => {
  it.each([
    ['a pass at the age of the site', result('success'), '/verified'],
    ['a pass at a lower age', result('success', {}, 15), '/failed'],
    ['a pass of a test key', result('success', { test: true }), '/failed'],
    ['a refusal', result('failed'), '/failed'],
    ['an open review', result('pending_tenant_review'), '/verify/under-review'],
    ['a wish for new photos', result('awaiting_retake'), '/verify/again'],
  ])('has a page for %s', async (_name, data, to) => {
    api(200, data);
    expect(await start(file).callback('user-1')).toMatchObject({ status: 302, to });
  });

  it('reads the result on "canceled" too, and then shows a page of its own', async () => {
    const query = { ...QUERY, status: 'canceled' };
    api(200, result('success'));
    expect(await start(file).callback('user-1', query)).toMatchObject({ to: '/verified' });
    api(200, result('canceled'));
    expect(await start(file).callback('user-1', query)).toMatchObject({ to: '/verify/canceled' });
  });

  // The owner is asked before anything else: a review is not for a stranger either.
  it.each(['success', 'pending_tenant_review', 'awaiting_retake', 'failed'])('says nothing about the "%s" of somebody else', async (status) => {
    for (const external_user_id of ['user-2', undefined]) {
      api(200, result(status, { external_user_id }));
      const answer = await start(file).callback('user-1');
      expect(answer).toMatchObject({ status: 403 });
      expect(JSON.stringify(answer.body)).toContain('This result belongs to somebody else');
    }
  });

  // Nobody knows how it ended: "failed" would be wrong, "under review" a guess from the address.
  it.each([401, 402, 404, 500])('gives no verdict when the API answers %i', async (status) => {
    api(status);
    const answer = await start(file).callback('user-1');
    expect(answer).toMatchObject({ status: 503 });
    expect(JSON.stringify(answer.body)).toContain(TRY_AGAIN);
    expect(JSON.stringify(answer.body)).not.toContain('internal words');
  });

  it('asks for the login, or says that no check was started, before it reads anything', async () => {
    api(200, result('success', { external_user_id: undefined }));
    expect(await start(file).callback(null)).toMatchObject({ to: '/login' });
    expect(await start(file).callback('user-1', { status: 'canceled' })).toMatchObject({ to: '/verify/canceled' });
    expect(fetch).not.toHaveBeenCalled();
  });
});

it('the README lets nobody in with a result of another website', async () => {
  for (const [website_public_key, to] of [['pk_live_your_public_key', '/verified'], ['pk_live_other', '/failed']]) {
    api(200, result('success', { website_public_key }));
    expect(await start('README.md').callback('user-1')).toMatchObject({ to });
  }
});

describe.each(FILES)('the webhook of %s', (file) => {
  it.each([
    ['as JSON.stringify writes it', JSON.stringify(EVENT)],
    ['with spaces', JSON.stringify(EVENT, null, 2)],
    ['with an escaped "&", as our API writes it', JSON.stringify(EVENT).replace('&', '\\u0026')],
  ])('takes a signed body %s', async (_name, text) => {
    expect(await start(file).webhook(text, signature(text))).toMatchObject({ status: 200, body: { received: true } });
  });

  // Xident counts every 2xx as delivered, so a 200 here would lose the event.
  it('refuses a body that is not the signed one, also when only a space differs', async () => {
    for (const text of [JSON.stringify({ ...EVENT, type: 'session.success' }), JSON.stringify(EVENT, null, 1)]) {
      expect(await start(file).webhook(text, signature(JSON.stringify(EVENT)))).toMatchObject({ status: 400, body: { error: 'Invalid webhook' } });
    }
  });

  it('refuses a wrong secret, no signature and no secret', async () => {
    const text = JSON.stringify(EVENT);
    expect(await start(file).webhook(text, signature(text, 'whsec_wrong'))).toMatchObject({ status: 400 });
    expect(await start(file).webhook(text, {})).toMatchObject({ status: 400 });
    for (const headers of [signature(text, ''), signature(text)]) {
      expect(await start(file, '').webhook(text, headers)).toMatchObject({ status: 400 });
    }
  });

  it('takes the secret from the environment and from nowhere else', () => {
    const found = [...readFileSync(file, 'utf8').matchAll(/\benv(?:\['XIDENT_WEBHOOK_SECRET'\]|\.XIDENT_WEBHOOK_SECRET)(.*)/g)];
    expect(found.map(([, rest]) => rest)).toEqual([expect.stringMatching(/^(!,| \?\? '';)$/)]);
  });
});

/** The only webhook sample that does something visible with a pass: it writes who is verified. */
describe('the webhook of examples/express.ts', () => {
  const said = async (type: string, data: object) => {
    const text = JSON.stringify({ ...EVENT, type, data });
    expect(await start('examples/express.ts').webhook(text, signature(text))).toMatchObject({ status: 200 });
    return vi.mocked(console.log).mock.calls.filter(([words]) => /verified/i.test(String(words)));
  };

  it.each(['session.success', 'review.approved'])('says who is verified on %s', async (type) => {
    expect(await said(type, result('success'))).toEqual([['User age-verified:', 'user-1']]);
  });

  // Signed and a success, and still no proof that this person has the age.
  it.each([
    ['at a lower age', result('success', {}, 15)],
    ['without an age, as an ID check gives it', result('success', { checks: {} })],
    ['of a test key', result('success', { test: true })],
    ['of nobody', result('success', { external_user_id: undefined })],
  ])('says nothing about a pass %s', async (_name, data) => {
    for (const type of ['session.success', 'review.approved']) expect(await said(type, data)).toEqual([]);
  });
});

it('the other routes of examples/fastify.ts still get parsed JSON', async () => {
  expect(await start('examples/fastify.ts').webhook('{"a":1}', {}, '/api/verify')).toMatchObject({ status: 401, parsed: { a: 1 } });
});

// With 3.4.0 the new members are undefined, and an open review would end on "failed".
it.each([...FILES, 'examples/basic.ts'])('%s says at its top which version it needs', (file) => {
  const text = readFileSync(file, 'utf8');
  expect(text).toMatch(/SessionStatus\.(PendingTenantReview|AwaitingRetake)/);
  expect(text.slice(0, 700).replace(/\s+(\* )?/g, ' ')).toMatch(/needs version 3\.5\.0 or later of this package/);
});
