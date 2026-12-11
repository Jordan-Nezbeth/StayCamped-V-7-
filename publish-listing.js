import { supabase } from './loadListings.js';

const form = document.querySelector('#publish-listing');
const status = document.querySelector('#listing-status');
const editId = new URLSearchParams(location.search).get('delivery');
const rates = document.querySelector('#delivery-rates');
const submit = form.querySelector('[type="submit"]');

function addRate(rate = {}) {
  const row = document.createElement('div');
  const campground = document.createElement('input');
  campground.name = 'deliveryCampground';
  campground.maxLength = 160;
  campground.required = true;
  campground.value = rate.campground ?? '';
  const campgroundLabel = document.createElement('label');
  campgroundLabel.append('Campground name', campground);
  const fee = document.createElement('input');
  fee.name = 'deliveryFee';
  fee.type = 'number';
  fee.min = '0';
  fee.max = '10000';
  fee.step = '0.01';
  fee.required = true;
  fee.value = rate.cents == null ? '' : (rate.cents / 100).toFixed(2);
  const feeLabel = document.createElement('label');
  feeLabel.append('Flat delivery fee (USD)', fee);
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.textContent = 'Remove campground';
  remove.addEventListener('click', () => {
    row.remove();
    if (!rates.childElementCount) addRate();
  });
  row.append(campgroundLabel, feeLabel, remove);
  rates.append(row);
}

document.querySelector('#add-delivery-rate').addEventListener('click', () => addRate());
if (editId) {
  document.querySelector('h1').textContent = 'Edit campground delivery rates';
  const listingFields = document.querySelector('#listing-fields');
  listingFields.hidden = true;
  listingFields.querySelectorAll('input, textarea').forEach(field => { field.disabled = true; });
  submit.textContent = 'Save delivery rates';
}

let publicationId;
form.addEventListener('input', () => { publicationId = undefined; });

try {
  const { data: { session }, error } = await supabase.auth.getSession();
  if (error) throw error;
  if (session && editId) {
    const { data, error: deliveryError } = await supabase.rpc('camper_delivery_options', { p_listing: editId });
    if (deliveryError || !data) throw deliveryError ?? new Error('Listing unavailable');
    data.rates.forEach(addRate);
    form.elements.allowQuote.checked = data.allow_quote;
  }
  if (!rates.childElementCount) addRate();
  form.hidden = !session;
  status.textContent = session ? '' : 'Sign in from the host dashboard to publish a camper.';
} catch {
  status.textContent = 'Unable to check your sign-in. Refresh the page to retry.';
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = submit;
  const fields = new FormData(form);
  button.disabled = true;

  try {
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      status.textContent = 'Sign in again from the host dashboard.';
      return;
    }

    const fees = fields.getAll('deliveryFee');
    const deliveryRates = fields.getAll('deliveryCampground').map((campground, index) => ({
      campground: campground.trim(),
      cents: Math.round(Number(fees[index]) * 100),
    }));
    const options = { p_rates: deliveryRates, p_allow_quote: fields.has('allowQuote') };
    if (editId) {
      const { error } = await supabase.rpc('set_camper_delivery_options', { p_listing: editId, ...options });
      if (error) throw error;
      status.textContent = 'Delivery rates saved.';
      return;
    }

    const title = String(fields.get('title')).trim();
    const location = String(fields.get('location')).trim();
    if (!title || !location) {
      status.textContent = 'Enter a camper name and a delivery area or campground.';
      return;
    }

    publicationId ??= crypto.randomUUID();
    const photoUrls = String(fields.get('photo-urls')).split('\n').map(url => url.trim()).filter(Boolean);
    if (photoUrls.length > 6 || photoUrls.some(url => !/^https:\/\/\S+$/.test(url) || url.length > 2000)) {
      status.textContent = 'Enter up to six direct HTTPS photo links, one per line.';
      return;
    }
    const { error } = await supabase.rpc('publish_camper_with_delivery', {
      p_id: publicationId,
      p_title: title,
      p_location: location,
      p_rate: Number(fields.get('rate')),
      p_description: String(fields.get('description')).trim(),
      p_photo_urls: photoUrls,
      ...options,
    });

    if (error) throw error;
    form.reset();
    rates.replaceChildren();
    addRate();
    publicationId = undefined;
    status.textContent = 'Your camper is published and available for booking requests.';
  } catch {
    status.textContent = 'Unable to save. Check that campground names are unique and fees are valid.';
  } finally {
    button.disabled = false;
  }
});
