import { supabase } from './loadListings.js';

export function bindSignOut(status) {
  const button = document.querySelector('#portal-sign-out');

  supabase.auth.onAuthStateChange((event, session) => {
    button.hidden = !session;
    if (event === 'SIGNED_OUT') window.location.reload();
  });

  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      const { error } = await supabase.auth.signOut({ scope: 'local' });
      if (error) throw error;
    } catch {
      status.textContent = 'Unable to sign out. Please try again.';
      button.disabled = false;
    }
  });
}
