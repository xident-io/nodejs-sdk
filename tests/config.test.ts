import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { XidentConfig } from '../src/config.js';

const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };

describe('XidentConfig', () => {
  it('should create with valid API key', () => {
    const config = new XidentConfig('sk_test_abc123');
    expect(config.apiKey).toBe('sk_test_abc123');
    expect(config.baseUrl).toBe('https://api.xident.io');
    expect(config.timeout).toBe(30_000);
    expect(config.maxRetries).toBe(3);
  });

  it('should throw on empty API key', () => {
    expect(() => new XidentConfig('')).toThrow('API key cannot be empty');
  });

  it('should accept custom base URL', () => {
    const config = new XidentConfig('sk_test_abc', { baseUrl: 'https://custom.api.io' });
    expect(config.baseUrl).toBe('https://custom.api.io');
  });

  it('should strip trailing slashes from base URL', () => {
    const config = new XidentConfig('sk_test_abc', { baseUrl: 'https://api.xident.io///' });
    expect(config.baseUrl).toBe('https://api.xident.io');
  });

  it('should accept custom timeout', () => {
    const config = new XidentConfig('sk_test_abc', { timeout: 60_000 });
    expect(config.timeout).toBe(60_000);
  });

  it('should enforce minimum timeout of 1', () => {
    const config = new XidentConfig('sk_test_abc', { timeout: -5 });
    expect(config.timeout).toBe(1);
  });

  it('should accept custom maxRetries', () => {
    const config = new XidentConfig('sk_test_abc', { maxRetries: 5 });
    expect(config.maxRetries).toBe(5);
  });

  it('should enforce minimum maxRetries of 0', () => {
    const config = new XidentConfig('sk_test_abc', { maxRetries: -1 });
    expect(config.maxRetries).toBe(0);
  });

  it('should accept custom headers', () => {
    const config = new XidentConfig('sk_test_abc', {
      headers: { 'X-Custom': 'value' },
    });
    expect(config.headers).toEqual({ 'X-Custom': 'value' });
  });

  it('should freeze headers to prevent mutation', () => {
    const config = new XidentConfig('sk_test_abc', {
      headers: { 'X-Custom': 'value' },
    });
    expect(() => {
      (config.headers as Record<string, string>)['X-New'] = 'bad';
    }).toThrow();
  });

  it('should compute apiUrl correctly', () => {
    const config = new XidentConfig('sk_test_abc', { baseUrl: 'https://api.xident.io' });
    expect(config.apiUrl).toBe('https://api.xident.io/verify/v1');
  });

  it('should compute userAgent with SDK and Node version', () => {
    const config = new XidentConfig('sk_test_abc');
    expect(config.userAgent).toBe(`Xident-Node/${pkg.version} Node/${process.version}`);
    expect(config.userAgent).toMatch(/^Xident-Node\/\d+\.\d+\.\d+ Node\/v/);
  });

  it('should expose SDK_VERSION as a static constant', () => {
    // Injected from package.json at build time, so this is a real anti-drift
    // guard: hardcoding a literal back into src/config.ts fails here the
    // moment package.json moves on.
    expect(XidentConfig.SDK_VERSION).toBe(pkg.version);
    expect(XidentConfig.SDK_VERSION).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('should expose API_VERSION as a static constant', () => {
    expect(XidentConfig.API_VERSION).toBe('verify/v1');
  });

  it('should default headers to empty object', () => {
    const config = new XidentConfig('sk_test_abc');
    expect(config.headers).toEqual({});
  });

  it('should reject public key (pk_live_xxx)', () => {
    expect(() => new XidentConfig('pk_live_xxx')).toThrow('Public keys');
  });

  it('should reject invalid format (random-key)', () => {
    expect(() => new XidentConfig('random-key')).toThrow('format');
  });

  it('should accept sk_live_ key', () => {
    const config = new XidentConfig('sk_live_abc123');
    expect(config.apiKey).toBe('sk_live_abc123');
  });

  it('should accept sk_test_ key', () => {
    const config = new XidentConfig('sk_test_abc123');
    expect(config.apiKey).toBe('sk_test_abc123');
  });

  // The API accepts an agent key (ak_) on POST /verify/v1/init. Until this
  // release the SDK refused it in the constructor, so an agent integration
  // could not even build a client.
  it('should accept ak_live_ and ak_test_ agent keys', () => {
    expect(new XidentConfig('ak_live_abc123').apiKey).toBe('ak_live_abc123');
    expect(new XidentConfig('ak_test_abc123').apiKey).toBe('ak_test_abc123');
  });

  it('should still refuse keys that only look similar', () => {
    for (const key of ['ak_abc', 'ak_prod_abc', 'xat_abc', 'sk_abc', 'AK_LIVE_abc']) {
      expect(() => new XidentConfig(key), key).toThrow('format');
    }
  });
});
