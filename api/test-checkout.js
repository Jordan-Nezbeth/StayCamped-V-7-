const stripeSessions = 'https://api.stripe.com/v1/checkout/sessions';
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const vercelHost = /^[a-z0-9-]+\.vercel\.app$/;
const supabase = 'https://vqoirfycaqbaknfetdxj.supabase.co';

module.exports = async function testCheckout(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const stripeKey = process.env.STAYCAMPED_STRIPE_TEST_KEY;
  const supabaseKey = process.env.STAYCAMPED_SUPABASE_PUBLISHABLE_KEY;
  const configuredFee = process.env.STAYCAMPED_TEST_BOOKING_FEE_CENTS ?? '';
  const fee = Number(configuredFee);
  const previewHost = process.env.VERCEL_URL ?? '';
  const branchHost = process.env.VERCEL_BRANCH_URL ?? '';
  const productionHost = process.env.VERCEL_PROJECT_PRODUCTION_URL ?? '';
  const environment = process.env.VERCEL_ENV;
  const checkoutHost = environment === 'production' ? productionHost : previewHost;
  const publicHosts = ['www.staycamped.com', 'staycamped.com', 'stay-camped-v-7-krr4.vercel.app'];
  const production = environment === 'production';
  const requirements = {
    deploymentEnvironment: environment === 'preview' || environment === 'production',
    stripeTestKey: /^(sk|rk)_test_/.test(stripeKey ?? ''),
    supabasePublishableKey: Boolean(supabaseKey),
    bookingFee: /^\d{1,6}$/.test(configuredFee) && fee > 0,
    deploymentHost: vercelHost.test(checkoutHost) || (production && publicHosts.includes(checkoutHost)),
  };
  const missing = Object.entries(requirements)
    .filter(([, configured]) => !configured)
    .map(([name]) => name);
  const enabled = missing.length === 0;

  if (req.method === 'GET') {
    return res.status(200).json(enabled ? { enabled, feeCents: fee } : { enabled, missing });
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method unavailable.' });
  }
  if (!enabled) return res.status(503).json({ error: 'Test checkout is unavailable.' });

  const origin = req.headers.origin;
  const allowedOrigins = [previewHost, branchHost, productionHost, ...(production ? publicHosts : [])]
    .filter(host => vercelHost.test(host) || (production && publicHosts.includes(host)))
    .map((host) => 'https://' + host);
  if (!allowedOrigins.includes(origin)) {
    return res.status(403).json({ error: 'Use this Stay Camped site to start checkout.' });
  }
  const authorization = req.headers.authorization;
  if (!/^Bearer [^\s]+$/.test(authorization ?? '')) return res.status(401).json({ error: 'Sign in again.' });

  const bookingId = req.body?.bookingId;
  const sessionId = req.body?.sessionId;
  if (sessionId !== undefined && (typeof sessionId !== 'string' || !/^cs_test_[a-zA-Z0-9_]{1,200}$/.test(sessionId))) {
    return res.status(400).json({ error: 'Choose a valid test checkout session.' });
  }
  if (sessionId === undefined && (typeof bookingId !== 'string' || !uuid.test(bookingId))) {
    return res.status(400).json({ error: 'Choose a booking.' });
  }

  try {
    const headers = { apikey: supabaseKey, authorization };
    const auth = await fetch(supabase + '/auth/v1/user', { headers, signal: AbortSignal.timeout(8000) });
    if (!auth.ok) return res.status(401).json({ error: 'Sign in again.' });
    const user = await auth.json();
    if (!uuid.test(user.id ?? '') || user.is_anonymous) return res.status(401).json({ error: 'Use a guest account.' });

    if (sessionId !== undefined) {
      const result = await fetch(stripeSessions + '/' + encodeURIComponent(sessionId), {
        headers: { Authorization: 'Bearer ' + stripeKey },
        signal: AbortSignal.timeout(8000),
      });
      if (result.status === 404) return res.status(404).json({ error: 'Test checkout session not found.' });
      if (!result.ok) return res.status(502).json({ error: 'Could not verify test checkout.' });
      const checkout = await result.json();
      if (checkout.id !== sessionId || checkout.livemode !== false
          || checkout.metadata?.renter_id !== user.id
          || !uuid.test(checkout.client_reference_id ?? '')
          || checkout.metadata?.booking_id !== checkout.client_reference_id) {
        return res.status(404).json({ error: 'Test checkout session not found.' });
      }
      const paid = checkout.status === 'complete' && checkout.payment_status === 'paid'
        && checkout.currency === 'usd' && Number.isSafeInteger(checkout.amount_total)
        && checkout.amount_total > 0;
      return res.status(200).json({
        paid,
        ...(paid && { bookingId: checkout.client_reference_id, amountCents: checkout.amount_total }),
      });
    }

    const query = new URLSearchParams({
      select: 'check_in,check_out,nightly_price,delivery_setup_cents',
      id: 'eq.' + bookingId,
      renter_id: 'eq.' + user.id,
      status: 'eq.accepted',
      sandbox_session: 'is.null',
      setup_window: 'not.is.null',
      cancellation_requested_at: 'is.null',
      delivery_setup_cents: 'not.is.null',
    });
    const lookup = await fetch(supabase + '/rest/v1/booking_requests?' + query, { headers, signal: AbortSignal.timeout(8000) });
    if (!lookup.ok) return res.status(502).json({ error: 'Could not verify the booking.' });
    const [booking] = await lookup.json();
    if (!booking) return res.status(404).json({ error: 'An accepted booking with a delivery quote is required.' });

    const today = new Date().toISOString().slice(0, 10);
    if (booking.check_out <= today) {
      return res.status(409).json({ error: 'Test checkout has closed for this stay.' });
    }

    const nights = (Date.parse(booking.check_out) - Date.parse(booking.check_in)) / 86_400_000;
    const nightly = Math.round(Number(booking.nightly_price) * 100);
    const delivery = booking.delivery_setup_cents;
    const total = nightly * nights + delivery + fee;
    if (!Number.isSafeInteger(nights) || nights < 1 || !Number.isSafeInteger(nightly) || nightly < 1
        || !Number.isSafeInteger(delivery) || delivery < 0 || !Number.isSafeInteger(total)
        || total < 50 || total > 99_999_999) {
      return res.status(422).json({ error: 'The booking price could not be verified.' });
    }

    if (req.body?.expectedTotalCents !== total || req.body?.expectedFeeCents !== fee) {
      return res.status(409).json({ error: 'The test quote changed. Refresh and review it before checkout.' });
    }

    const body = new URLSearchParams({
      mode: 'payment',
      'payment_method_types[0]': 'card',
      success_url: origin + '/guest-portal.html?test_checkout={CHECKOUT_SESSION_ID}',
      cancel_url: origin + '/guest-portal.html',
      client_reference_id: bookingId,
      'metadata[booking_id]': bookingId,
      'metadata[renter_id]': user.id,
    });
    const items = [
      ['Camper rental', nightly, nights],
      ['Delivery and setup', delivery, 1],
      ['Stay Camped booking fee', fee, 1],
    ].filter(([, amount]) => amount > 0);
    items.forEach(([name, amount, quantity], index) => {
      const item = 'line_items[' + index + ']';
      body.set(item + '[price_data][currency]', 'usd');
      body.set(item + '[price_data][product_data][name]', name);
      body.set(item + '[price_data][unit_amount]', String(amount));
      body.set(item + '[quantity]', String(quantity));
    });

    const session = await fetch(stripeSessions, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + stripeKey,
        'Idempotency-Key': 'staycamped-test-v3-' + checkoutHost + '-' + bookingId,
      },
      body,
      signal: AbortSignal.timeout(10000),
    });
    if (session.status === 400 || session.status === 409) {
      const failure = await session.json();
      if (failure.error?.type === 'idempotency_error') {
        return res.status(409).json({ error: 'Reopen checkout from the Stay Camped link you originally used.' });
      }
    }
    if (!session.ok) return res.status(502).json({ error: 'Could not start Stripe test checkout.' });
    const checkout = await session.json();
    if (checkout.livemode !== false || typeof checkout.url !== 'string'
        || !checkout.url.startsWith('https://checkout.stripe.com/')) {
      return res.status(409).json({ error: 'No open test checkout session is available for this booking.' });
    }

    return res.status(200).json({ url: checkout.url });
  } catch {
    return res.status(502).json({ error: 'Test checkout is temporarily unavailable.' });
  }
};

