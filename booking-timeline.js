import { supabase } from './loadListings.js';

const names = {
  accepted: 'Host approved', withdrawn: 'Guest withdrew request', declined: 'Host declined',
  payment_success: 'Test payment successful', payment_failure: 'Test payment failed',
  changed: 'Stay updated', delivered: 'Camper delivered', completed: 'Stay completed',
  cancelled: 'Cancelled', refunded: 'Test refund processed', review: 'Review submitted'
};
const timestamp = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/New_York'
});

export function addTimeline(card, booking) {
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = 'Booking history · Eastern time';
  summary.style.cursor = 'pointer';
  const list = document.createElement('ol');
  details.append(summary, list);
  card.append(details);
  const entries = [[booking.created_at, 'Request received']];
  if (names[booking.status]) entries.push([booking.decided_at, names[booking.status]]);
  if (booking.cancellation_requested_at) entries.push([booking.cancellation_requested_at, 'Cancellation requested']);
  function render() {
    entries.sort(([a],[b]) => Date.parse(a) - Date.parse(b));
    list.replaceChildren(...entries.map(([when,label]) => {
      const item = document.createElement('li');
      item.textContent = label + (when ? ' · ' + timestamp.format(new Date(when)) : '');
      return item;
    }));
  }
  render();
  details.addEventListener('toggle', async () => {
    if (!details.open) return;
    const { data, error } = await supabase.from('booking_events')
      .select('kind,occurred_at').eq('booking_id', booking.id);
    if (error) {
      const notice = document.createElement('p');
      notice.textContent = 'Some updates could not be loaded. Refresh to try again.';
      details.append(notice);
      return;
    }
    for (const e of data) if (names[e.kind]) entries.push([e.occurred_at,names[e.kind]]);
    render();
  }, { once: true });
}
