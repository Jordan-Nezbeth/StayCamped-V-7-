import { supabase } from './loadListings.js';

export function addCancellationRequest(card, booking, onRequested) {
  if (booking.status !== 'accepted') return;
  const today = new Date().toISOString().slice(0, 10);
  if (!booking.cancellation_requested_by && booking.check_out <= today) return;

  const notice = document.createElement('p');
  notice.setAttribute('role', 'status');
  const showRequested = role => {
    notice.textContent = (role === 'host' ? 'Host' : 'Guest')
      + ' requested cancellation. The dates are still reserved.';
  };
  card.append(notice);

  if (booking.cancellation_requested_by) {
    showRequested(booking.cancellation_requested_by);
    return;
  }

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn';
  button.textContent = 'Request cancellation';
  button.addEventListener('click', async () => {
    if (!window.confirm('Request cancellation? This will keep the dates reserved and won’t issue a refund.')) return;
    button.disabled = true;
    try {
      const { data, error } = await supabase.rpc('request_booking_cancellation', { p_booking: booking.id });
      if (error) throw error;
      booking.cancellation_requested_by = data;
      showRequested(data);
      button.remove();
      onRequested?.();
    } catch {
      notice.textContent = 'Unable to request cancellation. Refresh the page and try again.';
      button.disabled = false;
    }
  });
  card.append(button);
}
