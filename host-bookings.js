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
    .select('id,check_in,check_out,status')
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
  if (booking.status !== 'pending') return card;

  for (const [label, accept] of [['Accept', true], ['Decline', false]]) {
    const button = document.createElement('button');
    button.className = 'btn';
    button.textContent = label;
    button.addEventListener('click', async () => {
      const actions = card.querySelectorAll('button');
      actions.forEach(action => { action.disabled = true; });
      const { error } = await supabase.rpc('decide_booking', {
        p_booking: booking.id,
        p_accept: accept,
      });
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
