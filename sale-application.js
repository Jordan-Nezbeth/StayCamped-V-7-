import { supabase } from './loadListings.js';

const form = document.querySelector('#sale-application');
const status = document.querySelector('#sale-status');
const signIn = document.querySelector('#sale-sign-in');

const { data, error } = await supabase.auth.getSession();
if (error) {
  status.textContent = 'Unable to check your sign-in. Refresh to try again.';
} else {
  form.hidden = !data.session;
  signIn.hidden = Boolean(data.session);
  status.textContent = '';
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  const button = form.querySelector('button');
  const fields = new FormData(form);
  const camperName = String(fields.get('camperName')).trim();
  if (!camperName) {
    status.textContent = 'Enter the camper’s year, make, and model.';
    return;
  }
  button.disabled = true;
  try {
    const { error } = await supabase.from('camper_sale_applications').insert({
      camper_name: camperName,
      asking_price: Number(fields.get('askingPrice')),
      details: String(fields.get('details')).trim(),
    });
    if (error) throw error;
    form.hidden = true;
    form.reset();
    status.textContent = 'Your camper was submitted for review.';
  } catch {
    status.textContent = 'Unable to submit the application. Please try again.';
  } finally {
    button.disabled = false;
  }
});
