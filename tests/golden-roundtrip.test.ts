import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { SessionResult } from '../src/responses/session-result';

/**
 * Every field the API sends must have somewhere to land.
 *
 * The test this SDK needed and did not have.
 *
 * `tests/testdata/tenant_result_v1.golden.json` is a copy of the API's own
 * frozen fixture, and this suite claimed it was a byte-for-byte copy. For a
 * week it was not: the API's was 836 bytes and all four SDK copies were 659,
 * missing `risk`, `checks.eu_wallet` and `checks.aml`. Nothing caught it,
 * because:
 *
 * - `parseChecks` only reads the keys it names, so an unnamed key is ignored
 *   (which is what keeps this SDK working against an older deployment, and is
 *   therefore not the bug); and
 * - the existing tests parse the fixture and assert individual properties, so a
 *   field that neither the fixture nor the interface contained was invisible.
 *
 * The fixture and the interface agreed with each other perfectly while both
 * disagreed with the API.
 *
 * This SDK renames wire keys to camelCase, so a decoded-map comparison (which
 * is what the Go and PHP suites do) would report every snake_case key as
 * dropped. The mapping is therefore declared explicitly below: a new wire key
 * fails the test until someone adds it here AND adds the property, which is
 * exactly the pair of edits that was missed in August.
 */

const load = (name: string): Record<string, unknown> =>
  JSON.parse(fs.readFileSync(path.join(__dirname, 'testdata', name), 'utf8')) as Record<
    string,
    unknown
  >;
const golden = load('tenant_result_v1.golden.json');

/**
 * Every fixture whose top-level keys the round trip must cover. The base
 * golden never holds website_public_key, so a result type that forgot that
 * property would pass on it alone.
 */
const ROUND_TRIP_FIXTURES = ['tenant_result_v1.golden.json', 'tenant_result_v1_website.golden.json'];

/** wire key -> property path on SessionResult. */
const WIRE_TO_PROP: Record<string, string> = {
  token: 'token',
  status: 'status',
  verified: 'verified',
  reason: 'reason',
  verification_type: 'verificationType',
  ip_country: 'ipCountry',
  external_user_id: 'externalUserId',
  website_public_key: 'websitePublicKey',
  checks: 'checks',
  risk: 'risk',
  created_at: 'createdAt',
  completed_at: 'completedAt',
  expires_at: 'expiresAt',
};

/** wire key under `checks` -> property on ResultChecks. */
const CHECK_WIRE_TO_PROP: Record<string, string> = {
  liveness: 'liveness',
  age: 'age',
  document: 'document',
  face_match: 'faceMatch',
  eu_wallet: 'euWallet',
  aml: 'aml',
};

describe('golden fixture round trip', () => {
  it.each(ROUND_TRIP_FIXTURES)('has a property for every top-level wire key of %s', (name) => {
    const fixture = load(name);
    const result = SessionResult.fromObject(fixture) as unknown as Record<string, unknown>;
    const unmapped: string[] = [];
    const undefinedProps: string[] = [];

    for (const wireKey of Object.keys(fixture)) {
      const prop = WIRE_TO_PROP[wireKey];
      if (prop === undefined) {
        unmapped.push(wireKey);
        continue;
      }
      if (result[prop] === undefined) undefinedProps.push(`${wireKey} -> ${prop}`);
    }

    expect(unmapped, `wire keys with no declared property mapping: ${unmapped.join(', ')}`).toEqual(
      [],
    );
    expect(
      undefinedProps,
      `mapped but undefined after parsing — the API sends these and this SDK discards them: ${undefinedProps.join(', ')}`,
    ).toEqual([]);
  });

  it('has a property for every wire key under checks', () => {
    const result = SessionResult.fromObject(golden);
    const checks = result.checks as unknown as Record<string, unknown>;
    const wireChecks = golden['checks'] as Record<string, unknown>;

    const problems: string[] = [];
    for (const wireKey of Object.keys(wireChecks)) {
      const prop = CHECK_WIRE_TO_PROP[wireKey];
      if (prop === undefined) {
        problems.push(`checks.${wireKey} (no declared mapping)`);
      } else if (checks[prop] === undefined) {
        problems.push(`checks.${wireKey} -> checks.${prop} (undefined after parsing)`);
      }
    }

    expect(problems, `dropped check results: ${problems.join(', ')}`).toEqual([]);
  });

  it('keeps the fixture in step with the API copy', () => {
    // A future sync that silently trims the fixture fails here rather than in a
    // customer's integration.
    for (const name of ['liveness', 'age', 'document', 'face_match', 'eu_wallet', 'aml']) {
      expect(
        golden['checks'] as Record<string, unknown>,
        `fixture is missing checks.${name} — out of sync with the API's copy`,
      ).toHaveProperty(name);
    }
    expect(golden, 'fixture is missing the risk object').toHaveProperty('risk');
  });

  it('exposes the recovered fields as readable values', () => {
    const result = SessionResult.fromObject(golden);
    expect(result.risk).not.toBeNull();
    expect(result.risk?.band).toBe((golden['risk'] as Record<string, string>)['band']);
    // eu_wallet and aml are both performed:false in the fixture, so asserting on
    // `passed` would prove nothing — what matters is the wire value arrives.
    expect(result.checks.euWallet.performed).toBe(false);
    expect(result.checks.aml.performed).toBe(false);
  });

  it('leaves an absent risk object as null, not a band of ""', () => {
    // `risk` is omitempty on the wire, so absent means "no risk signals", which
    // is materially different from an empty band. Callers branch on
    // `risk === null`, so collapsing the two would change their control flow.
    expect(SessionResult.fromObject({ token: 'xtk_x', status: 'success' }).risk).toBeNull();
    expect(SessionResult.fromObject({ token: 'xtk_x', status: 'success', risk: {} }).risk).toBeNull();
  });
});
