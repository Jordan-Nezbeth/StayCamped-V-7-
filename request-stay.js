import { supabase } from './loadListings.js';

const signIn = document.querySelector('#renter-sign-in');
const bookingForm = document.querySelector('#request-stay');
const status = document.querySelector('#stay-status');
const browse = document.querySelector('#browse-campers');
const estimate = document.querySelector('#stay-estimate');
const nightlyRates = new Map();
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

const destination = new URLSearchParams(window.location.search).get('campground');
if (destination === 'paintsville-lake') {
  bookingForm.elements.campground.value = 'Paintsville Lake State Park';
}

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

bookingForm.addEventListener('input', updateEstimate);

function updateEstimate() {
  const { camper, arrival, departure } = bookingForm.elements;
  const nights = (departure.valueAsNumber - arrival.valueAsNumber) / 86_400_000;
  const rate = nightlyRates.get(camper.value);

  if (!Number.isInteger(nights) || nights < 1 || !Number.isFinite(rate)) {
    estimate.textContent = 'Select your dates to estimate the camper rental.';
    return;
  }

  const subtotal = dollars.format(nights * Math.round(rate * 100) / 100);
  const duration = nights === 1 ? '1 night' : nights + ' nights';
  estimate.textContent = 'Camper subtotal: ' + subtotal + ' (' + duration + ' × ' + dollars.format(rate) + ').';
}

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
    const { campground, campsite } = bookingForm.elements;
    const { error } = await supabase.rpc('request_campsite_booking', {
      p_listing: camper.value,
      p_check_in: arrival.value,
      p_check_out: departure.value,
      p_campground: campground.value.trim(),
      p_campsite: campsite.value.trim(),
    });
    if (error) throw error;
    status.textContent = 'Check your guest portal for the current status of this request.';
    arrival.value = '';
    departure.value = '';
    updateEstimate();
  } catch {
    status.textContent = 'Unable to request that stay. Check your dates and try again.';
  } finally {
    button.disabled = false;
  }
});

function renderCamper(camper) {
  const card = document.createElement('li');
  if (/^https:\/\/\S+$/.test(camper.sale_url ?? '')) {
    const sale = document.createElement('a');
    sale.className = 'camper-sale-banner';
    sale.href = camper.sale_url;
    sale.target = '_blank';
    sale.rel = 'noopener noreferrer';
    sale.textContent = 'Buy This Camper';
    card.append(sale);
  }
  const title = document.createElement('h3');
  title.textContent = camper.title;
  const rate = document.createElement('p');
  rate.textContent = [camper.location, dollars.format(camper.price_per_night) + ' per night']
    .filter(Boolean).join(' · ');
  card.append(title, rate);
  if (camper.description) {
    const description = document.createElement('p');
    description.textContent = camper.description;
    card.append(description);
  }
  const gallery = document.createElement('div');
  gallery.className = 'camper-gallery';
  for (const [index, url] of (camper.photo_urls ?? []).entries()) {
    if (!/^https:\/\/\S+$/.test(url)) continue;
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    const image = document.createElement('img');
    image.src = url;
    image.alt = camper.title + ' photo ' + (index + 1) + ' (opens full size)';
    image.loading = index === 0 ? 'eager' : 'lazy';
    image.referrerPolicy = 'no-referrer';
    image.addEventListener('error', () => link.remove());
    link.append(image);
    gallery.append(link);
  }
  if (gallery.childElementCount) card.append(gallery);
  if (camper.is_owned) {
    const manage = document.createElement('a');
    manage.href = 'host-portal.html';
    manage.textContent = 'Manage your listing';
    card.append(manage);
  } else {
    const request = document.createElement('button');
    request.type = 'button';
    request.className = 'button';
    request.textContent = 'Request this camper';
    request.addEventListener('click', () => {
      if (signIn.hidden) {
        bookingForm.elements.camper.value = camper.id;
        updateEstimate();
        bookingForm.elements.arrival.focus();
      } else {
        signIn.elements.email.focus();
      }
    });
    card.append(request);
  }
  return card;
}

async function loadCampers() {
  const { data: { session } } = await supabase.auth.getSession();
  signIn.hidden = Boolean(session);
  const { data, error } = await supabase.rpc('browse_camper_catalog');
  if (error) {
    document.querySelector('#catalog-status').textContent = 'Camper listings are temporarily unavailable.';
    return;
  }

  browse.hidden = data.length === 0;
  browse.replaceChildren(...data.map(renderCamper));
  document.querySelector('#catalog-status').textContent = data.length ? '' : 'Check back for camper listings.';
  if (!session) {
    status.textContent = data.length ? 'Sign in to request a stay.' : 'No campers are listed right now.';
    return;
  }

  const bookable = data.filter(camper => !camper.is_owned);
  for (const camper of bookable) nightlyRates.set(camper.id, Number(camper.price_per_night));
  bookingForm.elements.camper.replaceChildren(...bookable.map(camper => new Option(
    [camper.title, camper.location, dollars.format(camper.price_per_night) + ' per night']
      .filter(Boolean).join(' · '),
    camper.id,
  )));
  bookingForm.hidden = bookable.length === 0;
  updateEstimate();
  status.textContent = bookable.length ? '' : 'Your own listings are visible above. Use a separate guest account to test a booking.';
}

await loadCampers();
