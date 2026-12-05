import { supabase } from './loadListings.js';

const form = document.querySelector('#publish-listing');
const status = document.querySelector('#listing-status');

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

    const { error } = await supabase.from('Listings').insert({
      owner_id: user.id,
      title,
      location,
      price_per_night: Number(fields.get('rate')),
      description: String(fields.get('description')).trim(),
      is_published: true,
    });

    if (error) throw error;
    form.reset();
    status.textContent = 'Your camper is published and available for booking requests.';
  } catch {
    status.textContent = 'Unable to publish your camper. Please try again.';
  } finally {
    button.disabled = false;
  }
});
