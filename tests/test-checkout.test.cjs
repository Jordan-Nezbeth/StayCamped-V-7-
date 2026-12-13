const assert = require('node:assert/strict');
const { test } = require('node:test');
const checkout = require('../api/test-checkout.js');

const renterId = '00000000-0000-4000-8000-000000000001';
const bookingId = '00000000-0000-4000-8000-000000000002';
const origin = 'https://fixture.vercel.app';
const productionOrigin = 'https://fixture-production.vercel.app';
const quote = { bookingId, expectedFeeCents: 800, expectedTotalCents: 21300 };

function setPreviewEnvironment(t, overrides = {}) {
  const values = {
    VERCEL_ENV: 'preview',
    VERCEL_URL: 'fixture.vercel.app',
    VERCEL_BRANCH_URL: 'fixture-branch.vercel.app',
    VERCEL_PROJECT_PRODUCTION_URL: 'fixture-production.vercel.app',
    STAYCAMPED_STRIPE_TEST_KEY: 'sk_test_fixture',
    STAYCAMPED_SUPABASE_PUBLISHABLE_KEY: 'fixture',
    STAYCAMPED_TEST_BOOKING_FEE_CENTS: '800',
    ...overrides,
  };
  for (const [name, value] of Object.entries(values)) {
    const previous = process.env[name];
    process.env[name] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    });
  }
}

function call(method, body, requestOrigin = origin) {
  return checkout({
    method,
    body,
    headers: { origin: requestOrigin, authorization: 'Bearer fixture' },
  }, {
    setHeader() {},
    status(code) { this.code = code; return this; },
    json(body) { return { code: this.code, body }; },
  });
}

function mockQuote(t, { deliveryCents = 2500, createSession, expectedOrigin = origin } = {}) {
  const now = Date.now();
  return t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.endsWith('/auth/v1/user')) return Response.json({ id: renterId });
    if (url.includes('/rest/v1/booking_requests?')) {
      const filters = new URL(url).searchParams;
      assert.equal(filters.get('renter_id'), 'eq.' + renterId);
      assert.equal(filters.get('status'), 'eq.accepted');
      assert.equal(filters.get('cancellation_requested_at'), 'is.null');
      assert.equal(filters.get('delivery_setup_cents'), 'not.is.null');
      return Response.json([{
        check_in: new Date(now + 86_400_000).toISOString().slice(0, 10),
        check_out: new Date(now + 3 * 86_400_000).toISOString().slice(0, 10),
        nightly_price: 90,
        delivery_setup_cents: deliveryCents,
      }]);
    }
    assert.equal(url, 'https://api.stripe.com/v1/checkout/sessions');
    assert.equal(options.method, 'POST');
    assert.equal(options.headers.Authorization, 'Bearer sk_test_fixture');
    assert.ok(options.headers['Idempotency-Key'].endsWith(bookingId));
    assert.equal(options.body.get('line_items[0][quantity]'), '2');
    const lineItems = [...options.body.entries()]
      .filter(([field]) => field.endsWith('[unit_amount]'))
      .map(([, amount]) => Number(amount));
    assert.deepEqual(lineItems, deliveryCents ? [9000, deliveryCents, 800] : [9000, 800]);
    assert.equal(options.body.get('success_url'), expectedOrigin + '/guest-portal.html?test_checkout={CHECKOUT_SESSION_ID}');
    if (createSession) return createSession(options);
    return Response.json({ livemode: false, url: 'https://checkout.stripe.com/fixture' });
  });
}

test('production enables an explicitly configured test checkout without accepting a live key', async t => {
  setPreviewEnvironment(t, { VERCEL_ENV: 'production' });
  const fetch = mockQuote(t, { expectedOrigin: productionOrigin });
  assert.deepEqual(await call('GET'), { code: 200, body: { enabled: true, feeCents: 800 } });
  assert.equal((await call('POST', quote, productionOrigin)).code, 200);
  assert.equal(fetch.mock.callCount(), 3);

  process.env.STAYCAMPED_STRIPE_TEST_KEY = 'sk_live_fixture';
  assert.deepEqual(await call('GET'), {
    code: 200,
    body: { enabled: false, missing: ['stripeTestKey'] },
  });
  assert.equal((await call('POST', quote, productionOrigin)).code, 503);
});

test('preview refuses to use a live Stripe key', async t => {
  setPreviewEnvironment(t, { STAYCAMPED_STRIPE_TEST_KEY: 'sk_live_fixture' });
  assert.deepEqual(await call('GET'), {
    code: 200,
    body: { enabled: false, missing: ['stripeTestKey'] },
  });
  assert.equal((await call('POST', quote)).code, 503);
});

test('preview checkout remains disabled if any required setting is absent', async t => {
  for (const name of [
    'STAYCAMPED_STRIPE_TEST_KEY',
    'STAYCAMPED_SUPABASE_PUBLISHABLE_KEY',
    'STAYCAMPED_TEST_BOOKING_FEE_CENTS',
  ]) {
    await t.test(name, async subtest => {
      setPreviewEnvironment(subtest, { [name]: '' });
      const fetch = subtest.mock.method(globalThis, 'fetch', () => assert.fail('No external call expected'));
      const expected = {
        STAYCAMPED_STRIPE_TEST_KEY: 'stripeTestKey',
        STAYCAMPED_SUPABASE_PUBLISHABLE_KEY: 'supabasePublishableKey',
        STAYCAMPED_TEST_BOOKING_FEE_CENTS: 'bookingFee',
      };
      assert.deepEqual(await call('GET'), {
        code: 200,
        body: { enabled: false, missing: [expected[name]] },
      });
      assert.equal((await call('POST', quote)).code, 503);
      assert.equal(fetch.mock.callCount(), 0);
    });
  }
});

test('preview sends the verified booking fee and quote to Stripe test checkout', async t => {
  setPreviewEnvironment(t);
  const fetch = mockQuote(t);
  assert.deepEqual(await call('GET'), { code: 200, body: { enabled: true, feeCents: 800 } });
  assert.deepEqual(await call('POST', quote), {
    code: 200,
    body: { url: 'https://checkout.stripe.com/fixture' },
  });
  assert.equal(fetch.mock.callCount(), 3);
});

test('preview stops if the displayed booking fee has changed', async t => {
  setPreviewEnvironment(t);
  const fetch = mockQuote(t);
  assert.equal((await call('POST', { ...quote, expectedFeeCents: 700 })).code, 409);
  assert.equal(fetch.mock.callCount(), 2);
});

test('included delivery preserves the booking fee without adding a delivery charge', async t => {
  setPreviewEnvironment(t);
  const fetch = mockQuote(t, { deliveryCents: 0 });
  assert.equal((await call('POST', { ...quote, expectedTotalCents: 18800 })).code, 200);
  assert.equal(fetch.mock.callCount(), 3);
});

test('retry after a lost Stripe response reuses the same checkout request', async t => {
  setPreviewEnvironment(t);
  const submissions = [];
  mockQuote(t, {
    createSession(options) {
      submissions.push({
        key: options.headers['Idempotency-Key'],
        body: options.body.toString(),
      });
      if (submissions.length === 1) throw new Error('Stripe response was lost');
      return Response.json({ livemode: false, url: 'https://checkout.stripe.com/fixture' });
    },
  });
  assert.deepEqual(await call('POST', quote), {
    code: 502,
    body: { error: 'Test checkout is temporarily unavailable.' },
  });
  assert.deepEqual(await call('POST', quote), {
    code: 200,
    body: { url: 'https://checkout.stripe.com/fixture' },
  });
  assert.equal(submissions.length, 2);
  assert.deepEqual(submissions[1], submissions[0]);
});

test('preview opens no Stripe session when the booking is ineligible or the stay has ended', async t => {
  setPreviewEnvironment(t);
  let bookings = [];
  const fetch = t.mock.method(globalThis, 'fetch', async url => {
    if (url.endsWith('/auth/v1/user')) return Response.json({ id: renterId });
    assert.ok(url.includes('/rest/v1/booking_requests?'));
    const filters = new URL(url).searchParams;
    assert.equal(filters.get('id'), 'eq.' + bookingId);
    assert.equal(filters.get('status'), 'eq.accepted');
    assert.equal(filters.get('setup_window'), 'not.is.null');
    assert.equal(filters.get('cancellation_requested_at'), 'is.null');
    return Response.json(bookings);
  });

  assert.equal((await call('POST', quote)).code, 404);
  bookings = [{ check_in: '2020-01-01', check_out: '2020-01-03', nightly_price: 90, delivery_setup_cents: 2500 }];
  assert.deepEqual(await call('POST', quote), {
    code: 409,
    body: { error: 'Test checkout has closed for this stay.' },
  });
  assert.equal(fetch.mock.callCount(), 4);
});

test('checkout return reports a paid test session only for its renter', async t => {
  setPreviewEnvironment(t);
  const sessionId = 'cs_test_fixture';
  const session = {
    id: sessionId,
    client_reference_id: bookingId,
    metadata: { booking_id: bookingId, renter_id: renterId },
    livemode: false,
    status: 'complete',
    payment_status: 'paid',
    amount_total: quote.expectedTotalCents,
    currency: 'usd',
  };
  let signedInUser = renterId;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.endsWith('/auth/v1/user')) return Response.json({ id: signedInUser });
    assert.equal(url, 'https://api.stripe.com/v1/checkout/sessions/' + sessionId);
    assert.equal(options.headers.Authorization, 'Bearer sk_test_fixture');
    return Response.json(session);
  });

  assert.deepEqual(await call('POST', { sessionId }), {
    code: 200,
    body: { paid: true, bookingId, amountCents: quote.expectedTotalCents },
  });

  session.status = 'open';
  session.payment_status = 'unpaid';
  assert.deepEqual(await call('POST', { sessionId }), { code: 200, body: { paid: false } });

  session.status = 'complete';
  session.payment_status = 'paid';
  signedInUser = '00000000-0000-4000-8000-000000000003';
  assert.equal((await call('POST', { sessionId })).code, 404);
});

test('custom production domain enables test checkout on both public links only for trusted origins', async t => {
  setPreviewEnvironment(t,{VERCEL_ENV:'production',VERCEL_PROJECT_PRODUCTION_URL:'www.staycamped.com'});
  assert.equal((await call('GET')).body.feeCents,800);
  assert.equal((await call('POST',quote,'https://www.staycamped.com.example.org')).code,403);
  for (const expectedOrigin of ['https://www.staycamped.com','https://stay-camped-v-7-krr4.vercel.app']) {
    const stub=mockQuote(t,{expectedOrigin});
    assert.equal((await call('POST',quote,expectedOrigin)).code,200);
    stub.mock.restore();
  }
  process.env.VERCEL_PROJECT_PRODUCTION_URL='staycamped.com';
  assert.equal((await call('GET')).body.enabled,true);
  process.env.STAYCAMPED_STRIPE_TEST_KEY='rk_live_fixture';
  assert.equal((await call('GET')).body.enabled,false);
});
