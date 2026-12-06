import { supabase } from './loadListings.js';

const form = document.querySelector('#publish-listing');
const status = document.querySelector('#listing-status');
let publicationId;
form.addEventListener('input', () => { publicationId = undefined; });

try {
  const { data: { session }, error } = await supabase.auth.getSession();
  if (error) throw error;
  form.hidden = !session;
  status.textContent = session ? '' : 'Sign in from the host dashboard to publish a camper.';
} catch {
  status.textContent = 'Unable to check your sign-in. Refresh the page to retry.';
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = form.querySelector('button');
  const fields = new FormData(form);
  button.disabled = true;

  try {
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      status.textContent = 'Sign in again from the host dashboard.';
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
    const { error } = await supabase.rpc('publish_camper_with_photos', {
      p_id: publicationId,
      p_title: title,
      p_location: location,
      p_rate: Number(fields.get('rate')),
      p_description: String(fields.get('description')).trim(),
      p_photo_urls: photoUrls,
    });

    if (error) throw error;
    form.reset();
    publicationId = undefined;
    status.textContent = 'Your camper is published and available for booking requests.';
  } catch {
    status.textContent = 'Unable to publish your camper. Please try again.';
  } finally {
    button.disabled = false;
  }
});
