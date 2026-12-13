import { cardAction, receipt } from './card-client.js';
import { supabase } from './loadListings.js';

const signIn = document.querySelector('#renter-sign-in');
const bookingForm = document.querySelector('#request-stay');
const status = document.querySelector('#stay-status');
const browse = document.querySelector('#browse-campers');
const estimate = document.querySelector('#stay-estimate');
const panel = document.querySelector('#camper-booking');
// Supabase can return a stale confirmation to the catalog in either URL component.
if ([location.hash.slice(1), location.search].some(part =>
  new URLSearchParams(part).get('error_code') === 'otp_expired'
)) {
  const notice = document.createElement('p');
  notice.setAttribute('role', 'alert');
  notice.className = 'booking-card';
  notice.textContent = 'This link has expired or was already used. Your email may already be confirmed. ';
  const login = document.createElement('a');
  login.className = 'button';
  login.href = 'book-a-stay.html?from=confirmation#renter-sign-in';
  login.textContent = 'Sign in';
  const retry = document.createElement('a');
  retry.href = 'guest-signup.html';
  retry.textContent = 'Request a new guest link';
  const host = document.createElement('a');
  host.href = 'owner-signup.html';
  host.textContent = 'Host account';
  notice.append(login, ' ', retry, ' · ', host);
  browse.before(notice);
}

let selectedCamper;
let signedIn = false;
const dayMs = 86_400_000;
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

const destination = new URLSearchParams(window.location.search).get('campground');
const customCampground = document.querySelector('#custom-campground');
const submitBooking = bookingForm.querySelector('button');
let deliveryOptions;
let submitting = false;
let testFeeCents;
fetch('/api/test-checkout').then(response => response.ok ? response.json() : null).then(config => {
  if (config?.enabled && Number.isSafeInteger(config.feeCents)) testFeeCents = config.feeCents;
  updateEstimate();
}).catch(() => {});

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

function clearConsent() {
  bookingForm.elements.terms.checked = bookingForm.elements.payment.checked = false;
}
bookingForm.addEventListener('input', e=>{
  if(!['terms','payment'].includes(e.target.name)) clearConsent();
  updateEstimate();
});
updateEstimate();

function updateEstimate() {
  const { arrival, departure } = bookingForm.elements;
  arrival.min = new Date().toISOString().slice(0, 10);
  const today = Date.parse(arrival.min);
  const earliestDeparture = new Date(Math.max(today, arrival.valueAsNumber || today) + dayMs);
  departure.min = Number.isFinite(earliestDeparture.getTime())
    ? earliestDeparture.toISOString().split('T')[0].replace(/^\+0*/, '')
    : '';

  const { campground, otherCampground } = bookingForm.elements;
  const quote = campground.value === 'quote';
  const delivery = deliveryOptions?.rates[Number(campground.value)];
  customCampground.hidden = !quote;
  otherCampground.disabled = !quote;
  otherCampground.required = quote;
  submitBooking.hidden = !signedIn;
  submitBooking.textContent = quote ? 'Request a delivery quote' : 'Continue to Stripe · Test card';
  document.querySelector('#card-consent').hidden=quote;
  bookingForm.elements.payment.required=!quote;
  submitBooking.disabled = submitting || (!quote && (!delivery || testFeeCents !== 800));

  const nights = (departure.valueAsNumber - arrival.valueAsNumber) / dayMs;
  const rate = Number(selectedCamper?.price_per_night);
  const price = delivery
    ? 'Delivery, setup, and pickup: ' + dollars.format(delivery.cents / 100) + '.'
    : quote ? 'Delivery quote pending.' : 'Delivery pricing is unavailable.';
  if (arrival.valueAsNumber < today || !Number.isInteger(nights) || nights < 1 || !Number.isFinite(rate)) {
    estimate.textContent = price + ' Select dates to see the rental total.';
    return;
  }

  const camperCents = nights * Math.round(rate * 100);
  estimate.textContent = 'Camper rental: ' + dollars.format(camperCents / 100) + '. ' + price
    + (delivery ? ' Rental and delivery total: ' + dollars.format((camperCents + delivery.cents) / 100) + '.' : '');
  if (delivery && testFeeCents !== undefined) {
    estimate.textContent += ' Test booking fee: ' + dollars.format(testFeeCents / 100)
      + '. Test checkout total: ' + dollars.format((camperCents + delivery.cents + testFeeCents) / 100)
      + '. No real charge.';
  }
}

bookingForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = bookingForm.querySelector('button');
  if (button.disabled || !signedIn) return;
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
  submitting = true;
  button.disabled = true;
  bookNowButtons.forEach(action => { action.disabled = true; });
  status.textContent = 'Sending your booking request…';
  try {
    const { campground, otherCampground, campsite } = bookingForm.elements;
    const quote = campground.value === 'quote';
    const delivery = deliveryOptions?.rates[Number(campground.value)];
    const draft={listing:camper.value,arrival:arrival.value,departure:departure.value,
      park:quote?otherCampground.value.trim():delivery.campground, site:campsite.value.trim(),
      nightly:Math.round(Number(selectedCamper.price_per_night)*100),delivery:quote?null:delivery.cents};
    if(!bookingForm.reportValidity()) return;
    if(!quote){
      status.textContent='Opening Stripe. Finish card setup to send your request.';
      const total=draft.nightly*((departure.valueAsNumber-arrival.valueAsNumber)/dayMs)+draft.delivery+testFeeCents;
      const {url}=await cardAction({action:'start',draft,total});
      window.location.assign(url);
      return;
    }
    const {data:bookingId,error}=await supabase.rpc('submit_test_stay',{p_draft:draft,p_session:null,p_total:null,p_terms:'sandbox-v1'});
    if (error?.code === 'P0001') {
      switch (error.message) {
        case 'Pricing changed. Refresh the camper list and review the new price.':
        case 'This campground is unavailable for delivery.':
          status.textContent = error.message;
          return;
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
    status.replaceChildren(quote ? 'Delivery quote requested. ' : 'Booking request received. Host approval is pending. ', guestPortal);
    clearConsent(); arrival.value = '';
    departure.value = '';
    updateEstimate();
  } catch {
    status.textContent = 'Unable to request that stay. Check your dates and try again.';
  } finally {
    submitting = false;
    updateEstimate();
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

async function openBooking(camper, card) {
  selectedCamper = camper;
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
  bookingForm.hidden = false;
  clearConsent(); deliveryOptions = undefined;
  const campground = bookingForm.elements.campground;
  campground.replaceChildren(new Option('Loading campgrounds…', ''));
  campground.disabled = true;
  updateEstimate();
  const { data, error } = await supabase.rpc('camper_delivery_options', { p_listing: camper.id });
  if (selectedCamper !== camper) return;
  deliveryOptions = error || !data ? undefined : data;
  const rates = deliveryOptions?.rates ?? [];
  campground.replaceChildren(...rates.map((rate, index) => new Option(
    rate.campground + ' · ' + dollars.format(rate.cents / 100), String(index)
  )));
  if (deliveryOptions?.allow_quote) campground.add(new Option('Other campground — request a quote', 'quote'));
  if (!campground.length) campground.add(new Option('No campgrounds available', ''));
  campground.disabled = !rates.length && !deliveryOptions?.allow_quote;
  if (destination === 'paintsville-lake') {
    const index = rates.findIndex(rate => rate.campground.toLowerCase().includes('paintsville lake'));
    if (index !== -1) campground.value = String(index);
  }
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
