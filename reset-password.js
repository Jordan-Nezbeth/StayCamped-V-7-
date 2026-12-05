import { supabase } from './loadListings.js';

const requestForm = document.querySelector('#request-recovery');
const updateForm = document.querySelector('#update-password');
const status = document.querySelector('#recovery-status');
let recoveryUserId;

supabase.auth.onAuthStateChange((event, session) => {
  if (event === 'PASSWORD_RECOVERY' && session?.user?.id) {
    recoveryUserId = session.user.id;
    requestForm.hidden = true;
    updateForm.hidden = false;
    status.textContent = 'Enter and confirm your new password.';
  } else if (recoveryUserId && (!session || session.user.id !== recoveryUserId)) {
    recoveryUserId = undefined;
    updateForm.hidden = true;
    requestForm.hidden = false;
  }
});

requestForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = requestForm.querySelector('button');
  button.disabled = true;
  try {
    const redirectTo = new URL('./reset-password.html', window.location.href).href;
    const { error } = await supabase.auth.resetPasswordForEmail(
      requestForm.elements.email.value.trim(), { redirectTo },
    );
    if (error) throw error;
    status.textContent = 'If this email belongs to an account, check your inbox for a reset link.';
    requestForm.reset();
  } catch {
    status.textContent = 'Unable to send a reset link right now. Try again shortly.';
  } finally {
    button.disabled = false;
  }
});

updateForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!recoveryUserId) return;

  const { password, confirmation } = updateForm.elements;
  if (password.value !== confirmation.value) {
    status.textContent = 'The passwords must match.';
    confirmation.focus();
    return;
  }

  const button = updateForm.querySelector('button');
  button.disabled = true;
  try {
    const { error } = await supabase.auth.updateUser({ password: password.value });
    if (error) throw error;
    recoveryUserId = undefined;
    updateForm.reset();
    updateForm.hidden = true;
    status.textContent = 'Password updated. Continue to the guest or host portal.';
  } catch {
    status.textContent = 'Unable to save the password. Try a stronger password or request a new reset link.';
  } finally {
    button.disabled = false;
  }
});
