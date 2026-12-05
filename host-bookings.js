import { supabase } from './loadListings.js';

const form = document.querySelector('#sign-in');
const message = document.querySelector('#booking-message');
const requests = document.querySelector('#requests');

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = form.querySelector('button');
  button.disabled = true;
  const { error } = await supabase.auth.signInWithPassword({
    email: form.elements.email.value.trim(),
    password: form.elements.password.value,
  });
  button.disabled = false;
  if (error) {
    message.textContent = 'Unable to sign in. Check your email and password.';
    return;
  }
  form.reset();
  await loadRequests();
});

async function loadRequests() {
  const { data: { session } } = await supabase.auth.getSession();
  form.hidden = Boolean(session);
  if (!session) {
    message.textContent = 'Sign in to see booking requests for your campers.';
    return;
  }
  const { data, error } = await supabase.from('booking_requests')
    .select('id,check_in,check_out,status,campground,campsite,setup_window')
    .eq('owner_id', session.user.id)
    .order('created_at', { ascending: false });

  if (error) {
    message.textContent = 'Unable to load booking requests. Please refresh to retry.';
    return;
  }
  message.textContent = data.length ? '' : 'You have no booking requests yet.';
  requests.replaceChildren(...data.map(renderRequest));
}

function renderRequest(booking) {
  const card = document.createElement('article');
  card.className = 'card';
  const summary = document.createElement('p');
  summary.textContent = booking.check_in + ' to ' + booking.check_out + ' · ' + booking.status;
  card.append(summary);
  if (booking.campground) {
    const site = document.createElement('p');
    site.textContent = booking.campground + ' · Site ' + booking.campsite;
    card.append(site);
  }
  if (booking.setup_window) {
    const confirmed = document.createElement('p');
    confirmed.textContent = 'Confirmed setup window: ' + booking.setup_window;
    card.append(confirmed);
  }
  if (booking.status !== 'pending') return card;

  const setupWindow = document.createElement('input');
  if (booking.campground) {
    const label = document.createElement('label');
    label.textContent = 'Delivery and setup window (local time)';
    setupWindow.placeholder = 'Example: 3–5 p.m. on check-in day';
    setupWindow.maxLength = 160;
    label.append(setupWindow);
    card.append(label);
  }

  for (const [label, accept] of [[booking.campground ? 'Confirm delivery and setup' : 'Accept', true], ['Decline', false]]) {
    const button = document.createElement('button');
    button.className = 'btn';
    button.textContent = label;
    button.addEventListener('click', async () => {
      const confirmSetup = accept && booking.campground;
      if (confirmSetup && !setupWindow.value.trim()) {
        message.textContent = 'Enter a delivery and setup window before confirming.';
        setupWindow.focus();
        return;
      }
      const actions = card.querySelectorAll('button');
      actions.forEach(action => { action.disabled = true; });
      const { error } = confirmSetup
        ? await supabase.rpc('confirm_campsite_setup', {
          p_booking: booking.id, p_window: setupWindow.value.trim(),
        })
        : await supabase.rpc('decide_booking', { p_booking: booking.id, p_accept: accept });
      if (error) {
        message.textContent = error.message;
        actions.forEach(action => { action.disabled = false; });
        return;
      }
      await loadRequests();
    });
    card.append(button);
  }
  return card;
}

await loadRequests();
