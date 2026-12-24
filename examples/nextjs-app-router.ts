/**
 * Next.js App Router integration example
 *
 * This example needs version 3.5.0 or later of this package.
 *
 * Place this file at: app/api/xident/route.ts
 *
 * Environment variables needed:
 *   XIDENT_SECRET_KEY=sk_live_xxx
 *   XIDENT_WEBHOOK_SECRET=whsec_xxx
 *   NEXT_PUBLIC_APP_URL=https://your-site.com
 *
 * Flow:
 *   1. POST /api/xident            -> create session, return verifyUrl
 *   2. (browser completes the widget)
 *   3. GET  /verify/callback       -> widget redirects the BROWSER here with
 *                                     ?status&token&user_id (see block below)
 *
 * The webhook handler (bottom) is an OPTIONAL, separate server-to-server channel.
 */
import { NextRequest, NextResponse } from 'next/server';
import { Xident, AuthenticationError, RateLimitError, ValidationError } from '@xident/node';

const xident = new Xident(process.env.XIDENT_SECRET_KEY!);

// The age YOUR site requires: 12 to 25. Checked exactly on a document (19 stays 19); the camera
// check starts from the next of 12, 15, 18, 21 or 25 at or above it.
// A server setting: never read it from the
// request, or the visitor could send 12. Use the same value in the callback.
const REQUIRED_MIN_AGE = 18;

/**
 * The signed-in user, from YOUR login session. Replace the body with your own
 * lookup (Auth.js `auth()`, Clerk `auth()`, iron-session, ...). Until you do,
 * nobody is signed in and the route answers 401. Never take the user id from
 * the request body or the query string.
 */
async function getSignedInUserId(_req: NextRequest): Promise<string | null> {
  return null;
}

// POST /api/xident — Create a verification session
export async function POST(req: NextRequest) {
  const userId = await getSignedInUserId(req);
  if (!userId) {
    return NextResponse.json({ error: 'Sign in first' }, { status: 401 });
  }

  try {
    const init = await xident.verification.init({
      // A GET route the browser is redirected to (NOT the webhook endpoint).
      callback_url: `${process.env.NEXT_PUBLIC_APP_URL}/verify/callback`,
      min_age: REQUIRED_MIN_AGE, // the server's setting, not the request's
      user_id: userId,           // the signed-in user, not the request's
    });

    // init.token is the xit_ init token — only used to build verifyUrl.
    return NextResponse.json({
      token: init.token,
      verifyUrl: init.verifyUrl,
    });
  } catch (err) {
    if (err instanceof RateLimitError) {
      return NextResponse.json(
        { error: 'Rate limited', retryAfter: err.retryAfter },
        { status: 429 },
      );
    }
    if (err instanceof AuthenticationError) {
      return NextResponse.json(
        { error: 'API key configuration error' },
        { status: 500 },
      );
    }
    if (err instanceof ValidationError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

/**
 * Callback handler — place at: app/verify/callback/route.ts
 *
 * The widget redirects the BROWSER here (a GET, not a webhook) with query
 * params: ?status=success|failed|canceled&token=xtk_...&user_id=...
 * (and xident_review=pending while a person still checks the document).
 * Read the xtk_ RESULT token and verify it server-side. The status and user_id
 * in the URL are hints only: anyone can edit a URL.
 *
 * import { NextRequest, NextResponse } from 'next/server';
 * import { SessionStatus, Xident, type SessionResult } from '@xident/node';
 *
 * const xident = new Xident(process.env.XIDENT_SECRET_KEY!);
 * const REQUIRED_MIN_AGE = 18; // the same server setting as in app/api/xident/route.ts
 *
 * export async function GET(req: NextRequest) {
 *   const base = process.env.NEXT_PUBLIC_APP_URL!;
 *   const userId = await getSignedInUserId(req); // YOUR session, never the query
 *   if (!userId) {
 *     return NextResponse.redirect(`${base}/login`);
 *   }
 *
 *   const params = req.nextUrl.searchParams;
 *   const status = params.get('status');
 *   const token = params.get('token');   // xtk_ result token (NOT init.token)
 *
 *   if (!token) {
 *     return NextResponse.redirect(`${base}/verify/canceled`); // no check was started
 *   }
 *
 *   let result: SessionResult;
 *   try {
 *     result = await xident.verification.getResult(token);
 *   } catch (err) {
 *     // Nobody knows yet how it ended, so say neither "failed" nor "under review".
 *     console.error('Could not read the Xident result:', err);
 *     return new NextResponse(
 *       'We cannot read your result right now. Please open this page again in a few minutes.',
 *       { status: 503 },
 *     );
 *   }
 *
 *   // Ask first whose result it is: a token copied from somebody else's callback
 *   // can be a real success, or a real review, for somebody else.
 *   if (result.externalUserId !== userId) {
 *     return new NextResponse('This result belongs to somebody else.', { status: 403 });
 *   }
 *   // Grant access only when it proves the age this site requires (false for an
 *   // ID-only result, and for a weaker 18+ result when you require 21).
 *   if (result.provesAge(REQUIRED_MIN_AGE)) {
 *     // mark `userId` age-verified in your database
 *     return NextResponse.redirect(`${base}/verified`);
 *   }
 *   // A person still checks the document. Do not start a new verification: the
 *   // decision comes as the webhook review.approved or review.rejected.
 *   if (result.status === SessionStatus.PendingTenantReview) {
 *     return NextResponse.redirect(`${base}/verify/under-review`);
 *   }
 *   // The reviewer asked for new photos. That is not a refusal: let the person
 *   // start a new verification.
 *   if (result.status === SessionStatus.AwaitingRetake) {
 *     return NextResponse.redirect(`${base}/verify/again`);
 *   }
 *   // The status only picks the page. The result is read on "canceled" too: a
 *   // reviewer may have passed the document after the person left.
 *   return NextResponse.redirect(`${base}${status === 'canceled' ? '/verify/canceled' : '/failed'}`);
 * }
 */

/**
 * OPTIONAL webhook handler — place at: app/api/xident/webhook/route.ts
 *
 * A separate server-to-server channel; NOT the browser callback above.
 *
 * import { SessionResult } from '@xident/node';
 *
 * export async function POST(req: NextRequest) {
 *   const body = await req.text();
 *   const signature = req.headers.get('x-xident-signature') ?? '';
 *
 *   try {
 *     const event = xident.webhooks.constructEvent(
 *       body,
 *       signature,
 *       process.env.XIDENT_WEBHOOK_SECRET!,
 *     );
 *
 *     switch (event.type) {
 *       case 'session.success':
 *       case 'review.approved': { // a reviewer's pass: no session.success follows
 *         // Signed by Xident, so its data can be trusted. Check the age
 *         // anyway: a success for an ID verification proves no age.
 *         const result = SessionResult.fromObject(event.data);
 *         if (result.externalUserId && result.provesAge(REQUIRED_MIN_AGE)) {
 *           // mark result.externalUserId as age-verified
 *         }
 *         break;
 *       }
 *       case 'session.failed':
 *         // Handle failure
 *         break;
 *       case 'review.rejected':
 *         if (event.data['status'] === 'awaiting_retake') {
 *           // New photos needed, not a refusal: let the person verify again
 *         } else {
 *           // Refused by the reviewer: handle it like session.failed
 *         }
 *         break;
 *     }
 *
 *     return NextResponse.json({ received: true });
 *   } catch {
 *     return NextResponse.json({ error: 'Invalid webhook' }, { status: 400 });
 *   }
 * }
 */
