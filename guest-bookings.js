import { supabase } from './loadListings.js';

const status = document.querySelector('#guest-status');
const requests = document.querySelector('#guest-requests');
const signIn = document.querySelector('#guest-sign-in');
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

const bookingLabels = {
  pending: 'Waiting for host review',
  accepted: 'Accepted by host',
  declined: 'Declined by host',
};

try {
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;

  if (!session) {
    signIn.hidden = false;
    status.textContent = 'Sign in to view your booking requests.';
  } else {
    const { data, error } = await supabase.from('booking_requests')
      .select('check_in,check_out,nightly_price,status,campground,campsite,setup_window')
      .eq('renter_id', session.user.id)
      .order('created_at', { ascending: false });
    if (error) throw error;

    status.textContent = data.length ? '' : 'You haven’t requested a stay yet.';
    requests.replaceChildren(...data.map(renderRequest));
  }
} catch {
  status.textContent = 'Unable to load your stays. Refresh the page to try again.';
}

function renderRequest(booking) {
  const card = document.createElement('article');
  card.className = 'card';
  const title = document.createElement('h2');
  title.textContent = booking.check_in + ' to ' + booking.check_out;
  const detail = document.createElement('p');
  detail.textContent = bookingLabels[booking.status] + ' · ' + dollars.format(booking.nightly_price) + ' per night';
  card.append(title, detail);
  if (booking.campground) {
    const delivery = document.createElement('p');
    const site = booking.campground + ' · Site ' + booking.campsite;
    delivery.textContent = booking.setup_window
      ? site + ' · Setup window: ' + booking.setup_window
      : site;
    card.append(delivery);
  }
  return card;
}
