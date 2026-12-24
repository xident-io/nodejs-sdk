import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

/**
 * A person can go back to the site while a reviewer still checks the document.
 * The callback then says status=canceled. When the reviewer passes the document
 * and the person opens that address again, the result is a pass. The examples
 * sent everybody with "canceled" away before they read the result.
 */
const examples = {
  'README.md': "app.get('/verify/callback'",
  'examples/express.ts': "app.get('/verify/callback'",
  'examples/fastify.ts': "}>('/verify/callback'",
  'examples/nextjs-app-router.ts': 'export async function GET(',
};

describe('the callback examples', () => {
  it.each(Object.entries(examples))('%s reads the result before it looks at "canceled"', (file, start) => {
    const text = readFileSync(file, 'utf8');
    const from = text.indexOf(start);
    expect(from, 'the callback route').toBeGreaterThan(-1);
    const route = text.slice(from);

    const read = route.indexOf('getResult(');
    const canceled = route.indexOf("=== 'canceled'");
    expect(read, 'the result is read').toBeGreaterThan(-1);
    expect(canceled, 'a person who left gets a page of their own').toBeGreaterThan(-1);
    expect(read).toBeLessThan(canceled);
  });

  /** The result says it, not the address: anyone can edit an address. */
  it.each(Object.entries(examples))('%s shows "under review" when the result says so', (file, start) => {
    const text = readFileSync(file, 'utf8');
    const route = text.slice(text.indexOf(start));

    const review = route.indexOf('result.status === SessionStatus.PendingTenantReview');
    expect(review, 'the result is asked').toBeGreaterThan(route.indexOf('getResult('));
    expect(review).toBeLessThan(route.indexOf("=== 'canceled'"));
    expect(route.slice(review, review + 160)).toContain('/verify/under-review');
  });

  /** New photos are not a refusal: "failed" would tell the person the wrong thing. */
  it.each(Object.entries(examples))('%s asks for a new try when the reviewer wants new photos', (file, start) => {
    const text = readFileSync(file, 'utf8');
    const route = text.slice(text.indexOf(start));

    const retake = route.indexOf('result.status === SessionStatus.AwaitingRetake');
    expect(retake, 'the result is asked').toBeGreaterThan(route.indexOf('getResult('));
    expect(retake).toBeLessThan(route.indexOf("=== 'canceled'"));
    expect(route.slice(retake, retake + 160)).toContain('/verify/again');
  });

  /** isPending() is true for both words, so each must be asked before it. */
  it('examples/basic.ts tells a review and new photos from "still waiting"', () => {
    const text = readFileSync('examples/basic.ts', 'utf8');
    const says = (word: string, words: string) => text.search(
      new RegExp(`result\\.status === SessionStatus\\.${word}\\) \\{\\s+console\\.log\\('${words}`),
    );
    const waiting = text.indexOf('result.isPending()');
    for (const at of [
      says('PendingTenantReview', 'A person still checks the document'),
      says('AwaitingRetake', 'The reviewer asked for new photos'),
    ]) {
      expect(at).toBeGreaterThan(-1);
      expect(at).toBeLessThan(waiting);
    }
  });

  it.each(['README.md', ...Object.keys(examples).slice(1), 'examples/basic.ts'])('%s names the hint of the address', (file) => {
    expect(readFileSync(file, 'utf8')).toContain('xident_review=pending');
  });
});

/** The token in the address can belong to somebody else, and a pass can be one at a lower age. */
describe('the condition that lets a person in', () => {
  const age = 'result.provesAge(REQUIRED_MIN_AGE)';
  it.each([
    ['README.md', `if (result.externalUserId === currentUser.id && ${age} && forThisWebsite) {\n  console.log('User verified!`],
    ['README.md', `if (result.externalUserId === userId && ${age} && forThisWebsite) {\n    // mark userId as age-verified`],
    ['examples/express.ts', `if (result.externalUserId === userId && ${age}) {\n      // e.g. mark \`userId\` age-verified`],
    ['examples/fastify.ts', `if (result.externalUserId === userId && ${age}) {\n      // e.g. mark \`userId\` age-verified`],
    ['examples/nextjs-app-router.ts', `if (result.externalUserId === userId && ${age}) {\n *     // mark \`userId\` age-verified`],
    ['examples/basic.ts', `if (
    result.externalUserId === SIGNED_IN_USER_ID &&
    result.provesAge(REQUIRED_MIN_AGE, { allowTest: ALLOW_TEST_RESULTS })
  ) {\n    console.log('User is age-verified!`],
  ])('%s asks for the person and the age', (file, condition) => {
    expect(readFileSync(file, 'utf8').split(condition)).toHaveLength(2);
  });
});

/**
 * A reviewer's decision sends review.approved or review.rejected, and never also
 * session.success. A site that knows only session.success never lets the person
 * in whom a reviewer passed.
 */
describe('the webhook examples', () => {
  it.each(Object.keys(examples))('%s gives access on review.approved with the checks of session.success', (file) => {
    // The Next.js example is one long comment, so a line can start with a star.
    const text = readFileSync(file, 'utf8').replace(/^ \* ?/gm, '');

    const pass = /case 'session\.success':\s+case 'review\.approved': \{([\s\S]*?)break;/.exec(text);
    expect(pass, 'both events share one branch').not.toBeNull();
    // The whole condition and the only one: with "||" a pass that proves no age would open the door.
    const website = file === 'README.md' ? ' && forThisWebsite' : '';
    expect(pass![1].match(/\bif \(.*/g)).toEqual([`if (result.externalUserId && result.provesAge(REQUIRED_MIN_AGE)${website}) {`]);
    if (website) {
      expect(pass![1]).toContain('const forThisWebsite = result.websitePublicKey === null || result.websitePublicKey === OUR_PUBLIC_KEY;\n');
    }

    // The event comes for a refusal and for new photos. Only the status tells.
    const no = /case 'review\.rejected':([\s\S]*?)break;/.exec(text);
    expect(no, 'review.rejected has a branch').not.toBeNull();
    expect(no![1]).toMatch(/=== 'awaiting_retake'\) \{\n.*New photos needed.*\n\s*\} else \{\n.*Refused by /);
  });

  // The old session of a person who starts again still sends session.expired.
  it('the README says which events to ignore', () => {
    const text = readFileSync('README.md', 'utf8').replace(/\s+/g, ' ');
    expect(text).toContain('- `session.expired` comes when nobody decides in time, and also when the new photos never came.');
    expect(text).toContain('Keep the token of the newest one, and ignore events of the older ones. Otherwise a late `session.expired` of the old session can take away the access that the new one gave.');
  });
});
