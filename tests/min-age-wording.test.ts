import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The API stores min_age exactly since 2026-11-16 (api 53764a0b: "19 stays
 * 19"). It does not round it to a band, and checks.age.gate reports the
 * stored age. These checks keep the old rounding text out of what
 * developers read: the README, the library source and the examples.
 * A leading comment marker (" * ", "//", "#") is removed from each line and
 * whitespace is then collapsed, so a phrase wrapped over two lines, comment
 * lines included, is still found. CHANGELOG files are history and are not
 * read.
 * (projects plans/sdk-min-age-texts.md, section 6.0)
 */

function filesUnder(dir: string, ext: RegExp): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...filesUnder(p, ext));
    else if (ext.test(name)) out.push(p);
  }
  return out;
}

const files = ['README.md', ...filesUnder('src', /\.ts$/), ...filesUnder('examples', /\.ts$/)];

// Case is ignored. The first four are the MCP guard's patterns.
const stale = [
  /enforced as/i,
  /\bround(s|ed|ing)?\b(\s+\S+){0,2}\s+(up|to (the )?(next )?band|to 1[2-9]|to 2[0-5])\b/i,
  /enforces that band/i,
  /turns 19 into 21/i,
  /enforce[sd]? (the )?band/i,
  /\bband 21\b/i,
  /checked as 21/i,
  /age band/i,
  /the band 12/i,
  /session'?s band/i,
  /\brounds? it\b/i,
  /\bthe band (the session|it was)\b/i,
];

const flat = (text: string): string =>
  text
    .split('\n')
    .map((line) => line.replace(/^\s*(\*|#:?|\/\/)\s?/, ''))
    .join('\n')
    .replace(/\s+/g, ' ');

describe('min_age wording matches the API (19 is checked at 19)', () => {
  it.each(files)('%s has no rounding text', (file) => {
    const text = flat(readFileSync(file, 'utf8'));
    for (const re of stale) expect(text, `${file}: ${re}`).not.toMatch(re);
  });

  it('catches the old phrasings it is meant to catch', () => {
    // Fails if a pattern is loosened so far that it misses a known stale phrase.
    for (const phrase of [
      'Xident rounds it up to the next of 12, 15, 18, 21 or 25',
      'so 19 is enforced as 21',
      'rounded up to the band (19 is enforced as 21)',
      'gate is the age band tested against',
      'the band the session was checked against',
      'the API rounds it',
      '19 is enforced as\n band 21',
      // Wrapped across comment lines: the " * " or "//" must not split it.
      'so 19 is enforced\n   * as 21',
      'the API rounds\n  // it',
      "the gate is the session's band",
    ]) {
      expect(stale.some((re) => re.test(flat(phrase))), phrase).toBe(true);
    }
  });

  it('leaves the true texts alone', () => {
    for (const phrase of [
      'the camera check starts from the next of 12, 15, 18, 21 or 25 at or above it',
      'browser-only (liveness and/or age bracket, no document)',
      'Checked exactly on a document (19 stays 19)',
      'So 19 is checked at 19 on a document and from 21 on the camera.',
    ]) {
      expect(stale.some((re) => re.test(flat(phrase))), phrase).toBe(false);
    }
  });

  it('the README says the Auto Mode rule and the exact age in its min_age text', () => {
    // The two places that define min_age (the list of init rules and the
    // parameter table) must each carry both.
    const paragraphs = readFileSync('README.md', 'utf8').split(/\n\s*\n/).map(flat);
    const minAge = paragraphs.filter((p) => p.includes('Xident stores it exactly'));
    expect(minAge.length).toBe(2);
    for (const p of minAge) {
      expect(p).toContain('Auto Mode');
      expect(p).toContain('checked at 19');
    }
  });
});
