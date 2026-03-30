/**
 * Next.js App Router integration example
 *
 * Place this file at: app/api/xident/route.ts
 *
 * Environment variables needed:
 *   XIDENT_SECRET_KEY=sk_live_xxx
 *   XIDENT_WEBHOOK_SECRET=whsec_xxx
 *   NEXT_PUBLIC_APP_URL=https://your-site.com
 */
import { NextRequest, NextResponse } from 'next/server';
import { Xident, AuthenticationError, RateLimitError, ValidationError } from '@xident/node';

const xident = new Xident(process.env.XIDENT_SECRET_KEY!);

// POST /api/xident — Create a verification session
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    const init = await xident.verification.init({
      callback_url: `${process.env.NEXT_PUBLIC_APP_URL}/api/xident/webhook`,
      min_age: body.minAge ?? 18,
      success_url: `${process.env.NEXT_PUBLIC_APP_URL}/verified`,
      failed_url: `${process.env.NEXT_PUBLIC_APP_URL}/failed`,
      user_id: body.userId,
    });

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
 * Webhook handler — place at: app/api/xident/webhook/route.ts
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
 *       case 'verification.completed':
 *         // Update user record in your database
 *         break;
 *       case 'verification.failed':
 *         // Handle failure
 *         break;
 *     }
 *
 *     return NextResponse.json({ received: true });
 *   } catch {
 *     return NextResponse.json({ error: 'Invalid webhook' }, { status: 400 });
 *   }
 * }
 */
