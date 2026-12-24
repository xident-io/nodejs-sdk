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
    expect(pass![1]).toContain('result.provesAge(REQUIRED_MIN_AGE)');
    expect(pass![1]).toContain('result.externalUserId');

    // The event comes for a refusal and for new photos. Only the status tells.
    const no = /case 'review\.rejected':([\s\S]*?)break;/.exec(text);
    expect(no, 'review.rejected has a branch').not.toBeNull();
    expect(no![1]).toContain("=== 'awaiting_retake'");
  });
});
