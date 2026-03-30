/**
 * Basic Xident SDK usage — pure Node.js
 *
 * Run: npx tsx examples/basic.ts
 */
import { Xident, XidentError, SessionStatus } from '@xident/node';

const xident = new Xident('sk_test_your_key_here', {
  // baseUrl: 'http://localhost:9000',  // uncomment for local development
});

async function main() {
  // 1. Create an init token
  console.log('Creating verification session...');
  const init = await xident.verification.init({
    callback_url: 'https://your-site.com/api/webhooks/xident',
    min_age: 18,
    success_url: 'https://your-site.com/verified',
    failed_url: 'https://your-site.com/failed',
    user_id: 'user_12345',
    metadata: 'signup-flow',
  });

  console.log('Token:', init.token);
  console.log('Redirect user to:', init.verifyUrl);

  // 2. Later, retrieve the result (e.g. in your callback handler)
  const result = await xident.verification.getResult(init.token);

  console.log('Session ID:', result.id);
  console.log('Status:', result.status);
  console.log('Verified?', result.isVerified());
  console.log('Age bracket:', result.ageBracket());
  console.log('Method:', result.method());

  // 3. Check status helpers
  if (result.isVerified()) {
    console.log('User is verified! Age bracket:', result.ageBracket());
  } else if (result.isFailed()) {
    console.log('Verification failed.');
  } else if (result.isPending()) {
    console.log('Still waiting for user to complete verification.');
  }

  // 4. Check if terminal (no more changes expected)
  if (result.isTerminal()) {
    console.log('Session is in a final state.');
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
