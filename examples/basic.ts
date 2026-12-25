/**
 * Basic Xident SDK usage — pure Node.js
 *
 * This example needs version 3.5.0 or later of this package.
 *
 * Run: npx tsx examples/basic.ts
 */
import { Xident, XidentError, SessionStatus } from '@xident/node';

const xident = new Xident('sk_test_your_key_here', {
  // baseUrl: 'http://localhost:9000',  // uncomment for local development
});

// The age YOUR site requires, a server setting: 12 to 25. Checked exactly on a document (19 stays 19); the camera
// check starts from the next of 12, 15, 18, 21 or 25 at or above it.
// Never take it from the browser.
const REQUIRED_MIN_AGE = 18;

// The signed-in user, from YOUR login session (hard-coded so this script runs).
const SIGNED_IN_USER_ID = 'user_12345';

// This script runs with a TEST key. A test key settles every session at once,
// with no real check, and the result says `test: true`; provesAge refuses it
// unless you opt in. Opt in only for local development with a test key, and
// only on purpose: XIDENT_ALLOW_TEST_RESULTS=1 npx tsx examples/basic.ts
// Production code never passes allowTest.
const ALLOW_TEST_RESULTS = process.env['XIDENT_ALLOW_TEST_RESULTS'] === '1';

async function main() {
  // 1. Create an init token, then redirect the browser to init.verifyUrl.
  console.log('Creating verification session...');
  const init = await xident.verification.init({
    callback_url: 'https://your-site.com/verify/callback', // a GET route you own
    min_age: REQUIRED_MIN_AGE,
    user_id: SIGNED_IN_USER_ID, // required: your own identifier for this person
  });

  console.log('Init token (xit_, one-time, 10 min):', init.token);
  console.log('Redirect user to:', init.verifyUrl);

  // 2. When the widget finishes it redirects the browser BACK to callback_url
  //    with query params: ?status=success|failed|canceled&token=xtk_...&user_id=...
  //    (and xident_review=pending while a person still checks the document).
  //    In your callback GET handler you'd read them from the request, e.g.:
  //
  //      const { status, token } = req.query;
  //
  //    `token` here is the xtk_ RESULT token — NOT init.token. Pass THAT to
  //    getResult(). (Hard-coded below just so this script runs standalone.)
  const resultToken = 'xtk_replace_with_token_query_param';

  // 3. Verify the result server-side using the xtk_ result token.
  const result = await xident.verification.getResult(resultToken);

  console.log('Result token:', result.token);
  console.log('Status:', result.status);
  console.log('Verified?', result.isVerified());
  console.log('Minimum age proven:', result.ageBracket());
  console.log('Method:', result.method());

  // 4. Ask first whose result it is. Never use the user_id or status from the
  //    callback URL: anyone can edit a URL, and a token copied from somebody
  //    else's callback is a real success, for somebody else. Then grant access
  //    only when the result proves the age you require.
  if (result.externalUserId !== SIGNED_IN_USER_ID) {
    console.log('This result belongs to somebody else.');
  } else if (result.provesAge(REQUIRED_MIN_AGE, { allowTest: ALLOW_TEST_RESULTS })) {
    console.log('User is age-verified! Minimum age proven:', result.ageBracket());
  } else if (result.isVerified()) {
    console.log('Verified, but not for this age (for example an ID-only result).');
  } else if (result.isFailed()) {
    console.log('Verification failed.');
  } else if (result.status === SessionStatus.PendingTenantReview) {
    console.log('A person still checks the document. The decision comes as a webhook: review.approved or review.rejected.');
  } else if (result.status === SessionStatus.AwaitingRetake) {
    console.log('The reviewer asked for new photos. That is not a refusal: start a new verification.');
  } else if (result.isPending()) {
    console.log('Still waiting for user to complete verification.');
  }

  // 5. Check if the session has ended
  if (result.isTerminal()) {
    console.log('This session has ended.');
  }
}

main().catch((err) => {
  if (err instanceof XidentError) {
    console.error('Xident API error:', err.message);
    console.error('Error code:', err.errorCode);
    console.error('Request ID:', err.requestId);
    console.error('HTTP status:', err.httpStatus);
  } else {
    console.error('Unexpected error:', err);
  }
  process.exit(1);
});
