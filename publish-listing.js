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
    const { error } = await supabase.rpc('publish_marketplace_camper', {
      p_id: publicationId,
      p_title: title,
      p_location: location,
      p_rate: Number(fields.get('rate')),
      p_description: String(fields.get('description')).trim(),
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
