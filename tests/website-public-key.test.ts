import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { SessionResult } from '../src/responses/session-result';

/**
 * website_public_key is OPTIONAL on the wire (added to the API in api #186).
 * Two fixtures pin both states: the base golden has no key and must parse to
 * null; the website golden has it and must parse to its value.
 */
const load = (name: string): Record<string, unknown> =>
  JSON.parse(fs.readFileSync(path.join(__dirname, 'testdata', name), 'utf8')) as Record<string, unknown>;

describe('websitePublicKey', () => {
  it('is null on the base golden (absent)', () => {
    const result = SessionResult.fromObject(load('tenant_result_v1.golden.json'));
    expect(result.websitePublicKey).toBeNull();
  });

  it('is parsed from its golden', () => {
    const result = SessionResult.fromObject(load('tenant_result_v1_website.golden.json'));
    expect(result.websitePublicKey).toBe('pk_live_golden0001');
  });

  // An empty string the API sent stays an empty string: only an absent key
  // becomes null. `||` instead of `??` would turn "" into null and make a
  // present (if empty) value look absent.
  it('keeps an empty string as an empty string, not null', () => {
    const data = { ...load('tenant_result_v1_website.golden.json'), website_public_key: '' };
    const result = SessionResult.fromObject(data);
    expect(result.websitePublicKey).toBe('');
  });
});
