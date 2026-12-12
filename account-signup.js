import { supabase } from './loadListings.js';

const form = document.querySelector('#account-signup');
const status = document.querySelector('#signup-status');
const destination = form.dataset.next === 'host-portal.html'
  ? 'host-portal.html'
  : 'book-a-stay.html';
// Keep email links on the public deployment even for localhost or protected previews.
const confirmation = new URL(destination, 'https://stay-camped-v-7-krr4.vercel.app/');
const next = new URL(destination, window.location.href);

const resend = document.createElement('button');
resend.type = 'button';
resend.textContent = 'Resend confirmation email';
status.after(resend);
let coolingDown = false;
resend.addEventListener('click', async () => {
  const input = form.elements.email;
  if (coolingDown || resend.disabled || !input.reportValidity()) return;
  resend.disabled = true;
  const submit = form.querySelector('button[type="submit"]');
  submit.disabled = true;
  status.textContent = 'Requesting a new link…';
  try {
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: input.value.trim(),
      options: { emailRedirectTo: confirmation.href },
    });
    if (error) throw error;
    status.textContent = 'If your account needs confirmation, check your inbox and spam folder. Use the newest link.';
  } catch {
    status.textContent = 'Could not request another email. Wait a minute and try again.';
  } finally {
    submit.disabled = false;
    coolingDown = true;
    setTimeout(() => { coolingDown = false; resend.disabled = false; }, 60000);
  }
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = form.querySelector('button');
  button.disabled = true;
  resend.disabled = true;
  status.textContent = 'Creating your account…';

  try {
    const { data, error } = await supabase.auth.signUp({
      email: form.elements.email.value.trim(),
      password: form.elements.password.value,
      options: { emailRedirectTo: confirmation.href },
    });

    if (error) throw error;
    form.elements.password.value = '';
    if (data.session) {
      window.location.assign(next.href);
      return;
    }
    status.textContent = 'Check your email for a confirmation link. If you already have an account, use the sign-in link below.';
  } catch {
    status.textContent = 'Unable to create your account. Check your email and password or try signing in.';
  } finally {
    button.disabled = false;
    resend.disabled = coolingDown;
  }
});
