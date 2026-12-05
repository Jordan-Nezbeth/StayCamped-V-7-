import { supabase } from './loadListings.js';

const signIn = document.querySelector('#renter-sign-in');
const bookingForm = document.querySelector('#request-stay');
const status = document.querySelector('#stay-status');
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

signIn.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = signIn.querySelector('button');
  button.disabled = true;
  try {
    const { error } = await supabase.auth.signInWithPassword({
      email: signIn.elements.email.value.trim(),
      password: signIn.elements.password.value,
    });
    if (error) throw error;
    signIn.reset();
    await loadCampers();
  } catch {
    status.textContent = 'Unable to sign in. Check your email and password and try again.';
  } finally {
    button.disabled = false;
  }
});

bookingForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const { camper, arrival, departure } = bookingForm.elements;
  if (departure.value <= arrival.value) {
    status.textContent = 'Choose a check-out date after check-in.';
    return;
  }

  const button = bookingForm.querySelector('button');
  button.disabled = true;
  try {
    const { error } = await supabase.rpc('request_booking', {
      p_listing: camper.value,
      p_check_in: arrival.value,
      p_check_out: departure.value,
    });
    if (error) throw error;
    status.textContent = 'Your request is on file for the host to review.';
    arrival.value = '';
    departure.value = '';
  } catch {
    status.textContent = 'Unable to request that stay. Check your dates and try again.';
  } finally {
    button.disabled = false;
  }
});

async function loadCampers() {
  const { data: { session } } = await supabase.auth.getSession();
  signIn.hidden = Boolean(session);
  if (!session) {
    status.textContent = 'Sign in to request a stay.';
    return;
  }

  const { data, error } = await supabase.from('Listings')
    .select('id,title,location,price_per_night')
    .gt('price_per_night', 0)
    .order('title');
  if (error) {
    status.textContent = 'Camper listings are temporarily unavailable.';
    return;
  }

  bookingForm.elements.camper.replaceChildren(...data.map(camper => new Option(
    [camper.title, camper.location, dollars.format(camper.price_per_night) + ' per night']
      .filter(Boolean).join(' · '),
    camper.id,
  )));
  bookingForm.hidden = data.length === 0;
  status.textContent = data.length ? '' : 'No campers are available to request right now.';
}

await loadCampers();
