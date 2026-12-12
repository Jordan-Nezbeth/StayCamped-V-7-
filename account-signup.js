import { supabase } from './loadListings.js';

const form = document.querySelector('#account-signup');
const status = document.querySelector('#signup-status');
const destination = form.dataset.next === 'host-portal.html'
  ? 'host-portal.html'
  : 'book-a-stay.html';
// Keep email links on the public deployment even for localhost or protected previews.
const confirmation = new URL(destination, 'https://stay-camped-v-7-krr4.vercel.app/');
const next = new URL(destination, window.location.href);

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = form.querySelector('button');
  button.disabled = true;
  status.textContent = 'Creating your account…';

  try {
    const { data, error } = await supabase.auth.signUp({
      email: form.elements.email.value.trim(),
      password: form.elements.password.value,
      options: { emailRedirectTo: confirmation.href },
    });

    if (error) throw error;
    form.reset();
    if (data.session) {
      window.location.assign(next.href);
      return;
    }
    status.textContent = 'Check your email for a confirmation link. If you already have an account, use the sign-in link below.';
  } catch {
    status.textContent = 'Unable to create your account. Check your email and password or try signing in.';
  } finally {
    button.disabled = false;
  }
});
