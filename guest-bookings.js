import { addTimeline } from './booking-timeline.js';
import { cardAction, receipt } from './card-client.js';
import { supabase } from './loadListings.js';
import { bindSignOut } from './portal-session.js';
import { addCancellationRequest } from './booking-cancellation.js';

const status = document.querySelector('#guest-status');
bindSignOut(status);
const requests = document.querySelector('#guest-requests');
const signIn = document.querySelector('#guest-sign-in');
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
let checkoutConfig;
const returnedCheckout = new URLSearchParams(window.location.search).get('test_checkout');

const bookingLabels = {
  pending: 'Waiting for host review',
  accepted: 'Accepted by host',
  declined: 'Declined by host',
  withdrawn: 'Withdrawn by guest',
};

try {
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;

  if (!session) {
    signIn.hidden = false;
    const returnParams = new URLSearchParams();
    if (/^cs_test_[a-zA-Z0-9_]{1,200}$/.test(returnedCheckout ?? '')) {
      returnParams.set('test_checkout', returnedCheckout);
    }
    const stay = window.location.hash.slice(1);
    if (/^stay-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(stay)) {
      returnParams.set('stay', stay);
    }
    if (returnParams.size) {
      signIn.querySelector('a').href = 'book-a-stay.html?' + returnParams + '#renter-sign-in';
    }
    status.textContent = 'Sign in to see where each booking stands.';
  } else {
    const setup=new URLSearchParams(location.search).get('setup');
    let feedback='';
    if(setup){
      try{
        const {id}=await cardAction({action:'finish',session:setup});
        history.replaceState(null,'','guest-portal.html#stay-'+id);
        feedback='Test card saved. Request sent for host review.';
      }catch{feedback='Request not verified. Check your stays below and refresh this page to retry.'}
    }
    const { data, error } = await supabase.from('booking_requests')
      .select('id,created_at,decided_at,cancellation_requested_at,camper_title,check_in,check_out,nightly_price,status,campground,campsite,setup_window,delivery_setup_cents,cancellation_requested_by,sandbox_session,sandbox_total')
      .eq('renter_id', session.user.id)
      .order('created_at', { ascending: false });
    if (error) throw error;

    status.textContent = feedback || (data.length ? '' : 'You haven’t requested a stay yet.');
    requests.replaceChildren(...data.map(renderRequest));
    const requestedCard = document.getElementById(window.location.hash.slice(1));
    if (requestedCard && requests.contains(requestedCard)) {
      requestedCard.focus();
    }
    await verifyTestCheckout(session);
  }
} catch {
  status.textContent = 'Unable to load your stays. Refresh the page to try again.';
}

async function verifyTestCheckout(session) {
  if (!/^cs_test_[a-zA-Z0-9_]{1,200}$/.test(returnedCheckout ?? '')) return;

  try {
    const response = await fetch('/api/test-checkout', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + session.access_token,
      },
      body: JSON.stringify({ sessionId: returnedCheckout }),
    });
    if (!response.ok) throw new Error('Test checkout verification failed');
    const result = await response.json();
    if (result.paid) {
      document.getElementById('test-checkout-' + result.bookingId)?.remove();
    }
    status.textContent = result.paid
      ? 'Stripe verified a test payment of ' + dollars.format(result.amountCents / 100) + '. No real charge was made.'
      : 'Stripe has not confirmed a test payment for this session.';
  } catch {
    status.textContent = 'Unable to verify the test payment. Refresh to try again.';
  }
}

async function addTestCheckout(card, booking, subtotalCents) {
  try {
    checkoutConfig ??= fetch('/api/test-checkout').then(response => response.ok ? response.json() : null);
    const config = await checkoutConfig;
    if (!config?.enabled || !Number.isSafeInteger(config.feeCents) || config.feeCents <= 0) {
      checkoutConfig = undefined;
      card.textContent = 'Stripe test checkout is temporarily unavailable. Refresh Your Stays to retry.';
      return;
    }

    const totalCents = subtotalCents + config.feeCents;
    const fee = document.createElement('p');
    fee.textContent = 'Stay Camped test booking fee: ' + dollars.format(config.feeCents / 100);
    const total = document.createElement('p');
    total.textContent = 'Test checkout total: ' + dollars.format(totalCents / 100) + '. No real charge.';
    card.append(fee, total);

    const button = document.createElement('button');
    button.className = 'btn';
    button.type = 'button';
    button.textContent = 'Open Stripe test checkout';
    const feedback = document.createElement('p');
    feedback.setAttribute('role', 'status');
    button.addEventListener('click', async () => {
      button.disabled = true;
      feedback.textContent = 'Opening Stripe test checkout…';
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) {
          feedback.textContent = 'Refresh Your Stays and sign in again to open test checkout.';
          button.disabled = false;
          return;
        }
        const checkout = await fetch('/api/test-checkout', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + session.access_token,
          },
          body: JSON.stringify({
            bookingId: booking.id,
            expectedFeeCents: config.feeCents,
            expectedTotalCents: totalCents,
          }),
        });
        const data = await checkout.json();
        if (checkout.status === 409) {
          feedback.textContent = data.error;
          button.disabled = false;
          return;
        }
        if (!checkout.ok) throw new Error(data.error);
        window.location.assign(data.url);
      } catch {
        feedback.textContent = 'Unable to open test checkout. Try again. If it still fails, refresh Your Stays.';
        button.disabled = false;
      }
    });
    card.append(button, feedback);
  } catch {
    checkoutConfig = undefined;
    card.textContent = 'Could not load Stripe test checkout. Refresh Your Stays to retry.'
  }
}

function renderRequest(booking) {
  const card = document.createElement('article');
  card.className = 'card';
  card.id = 'stay-' + booking.id;
  card.tabIndex = -1;
  const title = document.createElement('h2');
  title.textContent = booking.camper_title || 'Camper stay';
  const dates = document.createElement('p');
  dates.textContent = booking.check_in + ' to ' + booking.check_out;
  const detail = document.createElement('p');
  detail.textContent = bookingLabels[booking.status] + ' · ' + dollars.format(booking.nightly_price) + ' per night';
  if(booking.sandbox_session && booking.status==="accepted") receipt(card,booking);
  card.append(title, dates, detail);
  addTimeline(card, booking);
  if (booking.campground) {
    const delivery = document.createElement('p');
    const site = booking.campground + ' · Site ' + booking.campsite;
    delivery.textContent = booking.setup_window
      ? site + ' · Setup window: ' + booking.setup_window
      : site;
    card.append(delivery);
  }
  const checkoutControls = document.createElement('div');
  checkoutControls.id = 'test-checkout-' + booking.id;
  if (booking.status === 'accepted' && booking.delivery_setup_cents !== null) {
    const nights = (Date.parse(booking.check_out) - Date.parse(booking.check_in)) / 86_400_000;
    const camperCents = nights * Math.round(Number(booking.nightly_price) * 100);
    const quote = document.createElement('p');
    quote.textContent = 'Camper rental ' + dollars.format(camperCents / 100)
      + ' · Delivery and setup ' + dollars.format(booking.delivery_setup_cents / 100)
      + ' · Subtotal before taxes, fees, or deposit '
      + dollars.format((camperCents + booking.delivery_setup_cents) / 100);
    card.append(quote);
    const today = new Date().toISOString().slice(0, 10);
    if (!booking.sandbox_session && !booking.cancellation_requested_by && booking.check_out > today) {
      card.append(checkoutControls);
      void addTestCheckout(checkoutControls, booking, camperCents + booking.delivery_setup_cents);
    }
  }
  addCancellationRequest(card, booking, () => checkoutControls.remove());
  if (booking.status === 'pending') {
    const next = document.createElement('p');
    next.textContent = booking.sandbox_session ? 'Test card saved. Host approval triggers one simulated payment of '+dollars.format(booking.sandbox_total/100)+'. No real charge.' : 'No payment is due yet. Once your host approves delivery and confirms the price, reopen Your Stays to review the total and try Stripe test checkout. No real money will be charged.';
    card.append(next);
    const withdraw = document.createElement('button');
    withdraw.type = 'button';
    withdraw.className = 'btn';
    withdraw.textContent = 'Withdraw request';
    withdraw.addEventListener('click', async () => {
      if (!window.confirm('Withdraw this booking request?')) return;
      withdraw.disabled = true;
      try {
        const { error } = await supabase.rpc('withdraw_pending_booking', { p_booking: booking.id });
        if (error) throw error;
        detail.textContent = bookingLabels.withdrawn + ' · ' + dollars.format(booking.nightly_price) + ' per night';
        withdraw.remove();
        status.textContent = 'Booking request withdrawn.';
      } catch {
        status.textContent = 'Unable to withdraw this request. Refresh to check its latest status.';
        withdraw.disabled = false;
      }
    });
    card.append(withdraw);
  }
  return card;
}
