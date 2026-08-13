import { describe, expect, it } from 'vitest';
import { XidentConfig } from '../src/config';

/**
 * Every request must carry the dated API version this SDK was built against.
 *
 * Pinning in the SDK rather than relying on the project's dashboard setting is
 * what guarantees this release's response types match the payload the server
 * sends: a customer pinned to an older version still receives the shape this SDK
 * parses. Without the header, a newer SDK reading an older shape would silently
 * leave fields empty — the same failure class as the three fields this SDK
 * dropped for a week in August.
 */
describe('pinned API version', () => {
  it('defaults to the version this release was built against', () => {
    const config = new XidentConfig('sk_test_x');
    expect(config.apiVersion).toBe(XidentConfig.PINNED_API_VERSION);
  });

  it('can be overridden to trial a newer version', () => {
    const config = new XidentConfig('sk_test_x', { apiVersion: '2027-01-01' });
    expect(config.apiVersion).toBe('2027-01-01');
  });

  it('falls back to the default on an empty override', () => {
    // The server rejects an empty X-API-Version as invalid, so honouring ''
    // would break every request rather than doing nothing.
    const config = new XidentConfig('sk_test_x', { apiVersion: '' });
    expect(config.apiVersion).toBe(XidentConfig.PINNED_API_VERSION);
  });

  it('is a date, and is not the URL path prefix', () => {
    expect(XidentConfig.PINNED_API_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // API_VERSION is the path segment (verify/v1). Naming these alike is how the
    // verification_mode / verification_type confusion started.
    expect(XidentConfig.PINNED_API_VERSION).not.toBe(XidentConfig.API_VERSION);
  });
});
