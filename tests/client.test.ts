import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { Xident } from '../src/client.js';
import { XidentConfig } from '../src/config.js';
import { Blacklist } from '../src/resources/blacklist.js';
import { Face2FA } from '../src/resources/face2fa.js';
import { Verification } from '../src/resources/verification.js';
import { Webhooks } from '../src/resources/webhooks.js';
import { MockTransport } from './helpers/mock-transport.js';

describe('Xident', () => {
  it('should create a client with an API key', () => {
    const client = new Xident('sk_test_abc');
    expect(client.config.apiKey).toBe('sk_test_abc');
  });

  it('should throw on empty API key', () => {
    expect(() => new Xident('')).toThrow('API key cannot be empty');
  });

  it('should accept custom options', () => {
    const client = new Xident('sk_test_abc', {
      baseUrl: 'https://custom.api.io',
      timeout: 60_000,
      maxRetries: 5,
      headers: { 'X-Custom': 'value' },
    });
    expect(client.config.baseUrl).toBe('https://custom.api.io');
    expect(client.config.timeout).toBe(60_000);
    expect(client.config.maxRetries).toBe(5);
    expect(client.config.headers).toEqual({ 'X-Custom': 'value' });
  });

  it('should expose static VERSION', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
    expect(Xident.VERSION).toBe(pkg.version);
    expect(Xident.VERSION).toBe(XidentConfig.SDK_VERSION);
  });

  it('should lazily instantiate verification resource', () => {
    const client = new Xident('sk_test_abc');
    const v1 = client.verification;
    const v2 = client.verification;
    expect(v1).toBeInstanceOf(Verification);
    expect(v1).toBe(v2); // Same instance
  });

  it('should lazily instantiate webhooks resource', () => {
    const client = new Xident('sk_test_abc');
    const w1 = client.webhooks;
    const w2 = client.webhooks;
    expect(w1).toBeInstanceOf(Webhooks);
    expect(w1).toBe(w2); // Same instance
  });

  it('should lazily instantiate face2fa resource', () => {
    const client = new Xident('sk_test_abc');
    const f1 = client.face2fa;
    const f2 = client.face2fa;
    expect(f1).toBeInstanceOf(Face2FA);
    expect(f1).toBe(f2); // Same instance
  });

  it('should lazily instantiate blacklist resource', () => {
    const client = new Xident('sk_test_abc');
    const b1 = client.blacklist;
    const b2 = client.blacklist;
    expect(b1).toBeInstanceOf(Blacklist);
    expect(b1).toBe(b2); // Same instance
  });

  it('should expose config as read-only', () => {
    const client = new Xident('sk_test_abc');
    expect(client.config).toBeInstanceOf(XidentConfig);
  });

  it('should accept custom transport', async () => {
    const mock = new MockTransport();
    mock.queueSuccess({ token: 'xit_abc', verify_url: 'https://verify.xident.io/xit_abc' });

    const client = new Xident('sk_test_abc', { transport: mock.fetch });
    const result = await client.verification.init({
      callback_url: 'https://example.com/callback',
      user_id: 'user_1',
      min_age: 18,
    });

    expect(result.token).toBe('xit_abc');
    expect(mock.requestCount).toBe(1);
  });
});
