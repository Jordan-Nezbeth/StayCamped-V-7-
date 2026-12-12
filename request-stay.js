import { supabase } from './loadListings.js';

const signIn = document.querySelector('#renter-sign-in');
const bookingForm = document.querySelector('#request-stay');
const status = document.querySelector('#stay-status');
const browse = document.querySelector('#browse-campers');
const estimate = document.querySelector('#stay-estimate');
const panel = document.querySelector('#camper-booking');
let selectedCamper;
let signedIn = false;
const dayMs = 86_400_000;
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
updateEstimate();

function updateEstimate() {
  const { arrival, departure } = bookingForm.elements;
  arrival.min = new Date().toISOString().slice(0, 10);
  const today = Date.parse(arrival.min);
  const earliestDeparture = new Date(Math.max(today, arrival.valueAsNumber || today) + dayMs);
  departure.min = Number.isFinite(earliestDeparture.getTime())
    ? earliestDeparture.toISOString().split('T')[0].replace(/^\+0*/, '')
    : '';

  const nights = (departure.valueAsNumber - arrival.valueAsNumber) / dayMs;
  const rate = Number(selectedCamper?.price_per_night);

  if (arrival.valueAsNumber < today || !Number.isInteger(nights) || nights < 1 || !Number.isFinite(rate)) {
    estimate.textContent = 'Select your dates to estimate the camper rental.';
    return;
  }

  const subtotal = dollars.format(nights * Math.round(rate * 100) / 100);
  const duration = nights === 1 ? '1 night' : nights + ' nights';
  estimate.textContent = 'Camper subtotal: ' + subtotal + ' (' + duration + ' × ' + dollars.format(rate) + ').';
}

bookingForm.addEventListener('input', event => {
  if (event.target !== bookingForm.elements.terms) bookingForm.elements.terms.checked = false;
});
bookingForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = bookingForm.querySelector('button');
  if (button.disabled) return;
  const { camper, arrival, departure } = bookingForm.elements;
  updateEstimate();
  if (!(arrival.valueAsNumber >= Date.parse(arrival.min))) {
    status.textContent = 'Choose a check-in date today or later.';
    arrival.focus();
    return;
  }
  if (!(departure.valueAsNumber > arrival.valueAsNumber)) {
    status.textContent = 'Choose a check-out date after check-in.';
    return;
  }

  const bookNowButtons = browse.querySelectorAll('.camper-book-now');
  button.disabled = true;
  bookNowButtons.forEach(action => { action.disabled = true; });
  status.textContent = 'Sending your booking request…';
  try {
    const { campground, campsite } = bookingForm.elements;
    const { data: bookingId, error } = await supabase.rpc('request_agreed_stay', {
      p_terms: bookingForm.elements.terms.checked ? 'v1' : null,
      p_listing: camper.value,
      p_check_in: arrival.value,
      p_check_out: departure.value,
      p_campground: campground.value.trim(),
      p_campsite: campsite.value.trim(),
    });
    if (error?.code === 'P0001') {
      switch (error.message) {
        case 'This camper is unavailable for booking.':
          status.textContent = 'This camper is no longer accepting requests. Refresh the camper list to choose another.';
          return;
        case 'A request already exists for those dates with different campsite details.': {
          const guestPortal = document.createElement('a');
          guestPortal.href = 'guest-portal.html';
          guestPortal.textContent = 'Open Your Stays';
          status.replaceChildren('You already requested these dates for a different campsite. ', guestPortal);
          return;
        }
        case 'Enter the campground name and campsite number.':
          status.textContent = 'Enter the campground name and campsite number.';
          return;
        case 'Sign in and choose valid stay dates.':
          status.textContent = 'Check that you’re signed in, then choose a check-in date today or later and a check-out date after it.';
          return;
      }
    }
    if (error) throw error;
    const guestPortal = document.createElement('a');
    guestPortal.href = 'guest-portal.html#stay-' + bookingId;
    guestPortal.textContent = 'View booking status';
    status.replaceChildren('Your booking request is on file. ', guestPortal);
    arrival.value = '';
    departure.value = '';
    updateEstimate();
  } catch {
    status.textContent = 'Unable to request that stay. Check your dates and try again.';
  } finally {
    button.disabled = false;
    bookNowButtons.forEach(action => { action.disabled = false; });
  }
});

function renderCamper(camper) {
  const card = document.createElement('li');
  card.id = 'camper-' + camper.id;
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
  const photos = (camper.photo_urls ?? []).filter(url => /^https:\/\/\S+$/.test(url));
  const cover = document.createElement('div');
  cover.className = 'camper-gallery';
  const morePhotos = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = 'View all photos (' + photos.length + ')';
  morePhotos.append(summary);
  const gallery = document.createElement('div');
  gallery.className = 'camper-gallery';
  morePhotos.append(gallery);

  for (const [index, url] of photos.entries()) {
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    const image = document.createElement('img');
    image.src = url;
    image.alt = camper.title + ' photo ' + (index + 1) + ' (opens full size)';
    image.loading = index === 0 ? 'eager' : 'lazy';
    image.referrerPolicy = 'no-referrer';
    image.addEventListener('error', () => {
      link.remove();
      if (!cover.childElementCount && gallery.childElementCount) {
        cover.append(gallery.firstElementChild);
      }
      if (!gallery.childElementCount) morePhotos.remove();
    });
    link.append(image);
    (index === 0 ? cover : gallery).append(link);
  }
  const request = document.createElement('button');
  request.type = 'button';
  request.className = 'button camper-book-now';
  request.textContent = 'BOOK NOW';
  request.addEventListener('click', () => openBooking(camper, card));
  card.append(request);
  if (camper.is_owned) {
    const manage = document.createElement('a');
    manage.href = 'host-portal.html';
    manage.textContent = 'Manage your listing';
    card.append(' ', manage);
  }
  if (cover.childElementCount) card.append(cover);
  if (gallery.childElementCount) card.append(morePhotos);
  return card;
}

function openBooking(camper, card) {
  selectedCamper = camper;
  bookingForm.elements.terms.checked = false;
  bookingForm.elements.camper.value = camper.id;
  status.textContent = '';
  const gallery = card.querySelector('.camper-gallery');
  card.insertBefore(panel, gallery);
  panel.hidden = false;
  if (camper.is_owned) {
    signIn.hidden = true;
    bookingForm.hidden = true;
    status.textContent = 'You host this camper. To try booking it, open Browse Campers in a private tab and sign in as a guest.';
    return;
  }
  signIn.hidden = signedIn;
  bookingForm.hidden = !signedIn;
  updateEstimate();
  if (signedIn) bookingForm.elements.arrival.focus();
  else signIn.elements.email.focus();
}

async function loadCampers() {
  const { data: { session } } = await supabase.auth.getSession();
  signedIn = Boolean(session);
  const portalSignIn = !selectedCamper && window.location.hash === '#renter-sign-in';
  if (portalSignIn && signedIn) {
    const params = new URLSearchParams(window.location.search);
    const checkout = params.get('test_checkout');
    const checkoutQuery = /^cs_test_[a-zA-Z0-9_]{1,200}$/.test(checkout ?? '')
      ? '?test_checkout=' + checkout
      : '';
    const stay = params.get('stay');
    const stayFragment = /^stay-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(stay ?? '') ? '#' + stay : '';
    window.location.replace('guest-portal.html' + checkoutQuery + stayFragment);
    return;
  }
  if (portalSignIn) {
    panel.hidden = false;
    signIn.hidden = false;
    signIn.elements.email.focus();
  }

  const { data, error } = await supabase.rpc('browse_camper_catalog');
  const catalogStatus = document.querySelector('#catalog-status');
  if (error) {
    catalogStatus.textContent = 'Camper listings are temporarily unavailable.';
    return;
  }

  const currentCamper = data.find(camper => camper.id === selectedCamper?.id);
  if (!portalSignIn) {
    browse.after(panel);
    panel.hidden = true;
  }
  browse.hidden = data.length === 0;
  browse.replaceChildren(...data.map(renderCamper));
  catalogStatus.textContent = data.length ? '' : 'Check back for camper listings.';
  if (currentCamper) {
    openBooking(currentCamper, document.getElementById('camper-' + currentCamper.id));
  } else if (selectedCamper) {
    selectedCamper = undefined;
    catalogStatus.textContent = data.length
      ? 'That camper is no longer accepting requests. Choose another camper from the list.'
      : 'That camper is no longer accepting requests. Check back for camper listings.';
  }
}

await loadCampers();
