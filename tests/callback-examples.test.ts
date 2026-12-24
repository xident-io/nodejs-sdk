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

  it.each(['README.md', ...Object.keys(examples).slice(1), 'examples/basic.ts'])('%s names the hint of the address', (file) => {
    expect(readFileSync(file, 'utf8')).toContain('xident_review=pending');
  });
});
