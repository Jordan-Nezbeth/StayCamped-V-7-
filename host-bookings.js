import { addTimeline } from './booking-timeline.js';
import { cardAction, receipt } from './card-client.js';
import { supabase } from './loadListings.js';
import { bindSignOut } from './portal-session.js';
import { addCancellationRequest } from './booking-cancellation.js';

const form = document.querySelector('#sign-in');
const message = document.querySelector('#booking-message');
bindSignOut(message);
const requests = document.querySelector('#requests');
const campers = document.querySelector('#host-campers');
const camperStatus = document.querySelector('#camper-status');
const camperList = document.querySelector('#camper-list');

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = form.querySelector('button');
  button.disabled = true;
  const { error } = await supabase.auth.signInWithPassword({
    email: form.elements.email.value.trim(),
    password: form.elements.password.value,
  });
  button.disabled = false;
  if (error) {
    message.textContent = 'Unable to sign in. Check your email and password.';
    return;
  }
  form.reset();
  await loadDashboard();
});

async function loadDashboard() {
  const { data: { session } } = await supabase.auth.getSession();
  form.hidden = Boolean(session);
  if (!session) {
    message.textContent = 'Sign in to see booking requests for your campers.';
    return;
  }
  campers.hidden = false;
  await Promise.all([loadRequests(session.user.id), loadCampers()]);
}

async function loadRequests(userId, confirmation = '') {
  const { data, error } = await supabase.from('booking_requests')
    .select('id,created_at,decided_at,cancellation_requested_at,camper_title,check_in,check_out,status,campground,campsite,setup_window,delivery_setup_cents,cancellation_requested_by,sandbox_session,sandbox_total')
    .eq('owner_id', userId)
    .order('created_at', { ascending: false });

  if (error) {
    message.textContent = confirmation
      ? confirmation + ' Refresh to see the updated request.'
      : 'Unable to load booking requests. Please refresh to retry.';
    return;
  }
  message.textContent = confirmation || (data.length ? '' : 'You have no booking requests yet.');
  requests.replaceChildren(...data.map(booking => renderRequest(booking, userId)));
}

function renderRequest(booking, userId) {
  const card = document.createElement('article');
  card.className = 'card';
  const title = document.createElement('h3');
  title.textContent = booking.camper_title || 'Camper stay';
  const summary = document.createElement('p');
  summary.textContent = booking.check_in + ' to ' + booking.check_out + ' · ' + booking.status;
  if(booking.sandbox_session && booking.status==="accepted") receipt(card,booking);
  card.append(title, summary);
  addTimeline(card, booking);
  if (booking.campground) {
    const site = document.createElement('p');
    site.textContent = booking.campground + ' · Site ' + booking.campsite;
    card.append(site);
  }
  if (booking.setup_window) {
    const confirmed = document.createElement('p');
    confirmed.textContent = 'Confirmed setup window: ' + booking.setup_window;
    card.append(confirmed);
    if (booking.delivery_setup_cents !== null) {
      const amount = document.createElement('p');
      amount.textContent = 'Delivery and setup: ' + new Intl.NumberFormat('en-US', {
        style: 'currency', currency: 'USD',
      }).format(booking.delivery_setup_cents / 100);
      card.append(amount);
    }
  }
  addCancellationRequest(card, booking);
  if (booking.status !== 'pending') return card;

  const setupWindow = document.createElement('input');
  const deliveryCharge = document.createElement('input');
  if (booking.campground) {
    const label = document.createElement('label');
    label.textContent = 'Delivery and setup window (local time)';
    setupWindow.placeholder = 'Example: 3–5 p.m. on check-in day';
    setupWindow.maxLength = 160;
    label.append(setupWindow);
    const chargeLabel = document.createElement('label');
    chargeLabel.textContent = 'Delivery and setup charge (USD, enter 0 if included)';
    deliveryCharge.type = 'number';
    deliveryCharge.min = '0';
    deliveryCharge.max = '10000';
    deliveryCharge.step = '0.01';
    deliveryCharge.required = true;
    chargeLabel.append(deliveryCharge);
    card.append(label);
    if (booking.delivery_setup_cents === null) {
      card.append(chargeLabel);
    } else {
      const price = document.createElement('p');
      price.textContent = 'Delivery, setup, and pickup: ' + (booking.delivery_setup_cents / 100)
        .toLocaleString('en-US', { style: 'currency', currency: 'USD' });
      card.append(price);
    }
  }

  const agreement=document.createElement('label');
  agreement.innerHTML='<input type="checkbox" style="width:auto" required> I agree to the <a href="booking-terms-v1.html" target="_blank" rel="noopener">host booking terms</a> for this stay.';
  card.append(agreement);
  const consent=agreement.querySelector('input');
  for(const field of [setupWindow,deliveryCharge])field.addEventListener('input',()=>consent.checked=false);
  const decisionStatus = document.createElement('p');
  decisionStatus.setAttribute('role', 'status');

  for (const [label, accept] of [[booking.campground ? 'Confirm delivery and setup' : 'Accept', true], ['Decline', false]]) {
    const button = document.createElement('button');
    button.className = 'btn';
    button.textContent = label;
    button.addEventListener('click', async () => {
      decisionStatus.textContent = '';
      if(accept&&!consent.reportValidity())return;
      const confirmSetup = accept && booking.campground;
      if (confirmSetup && !setupWindow.value.trim()) {
        decisionStatus.textContent = 'Enter a delivery and setup window before confirming.';
        setupWindow.focus();
        return;
      }
      if (confirmSetup && booking.delivery_setup_cents === null && !deliveryCharge.reportValidity()) return;
      const actions = card.querySelectorAll('button');
      actions.forEach(action => { action.disabled = true; });
      let saved = false;
      const confirmation = accept ? 'Booking accepted.' : 'Booking declined.';
      try {
        const delivery=booking.delivery_setup_cents ?? Math.round(deliveryCharge.valueAsNumber*100);
        if(accept && booking.sandbox_session){
          const result=await cardAction({action:'approve',booking:booking.id,session:booking.sandbox_session,delivery,window:setupWindow.value.trim()});
          saved=true;
          await loadRequests(userId,result.paid?'Test payment successful. Simulated stay confirmed.':'Test payment pending. Do not deliver.');
          return;
        }
        const {error}=accept?await supabase.rpc('approve_test_stay',{p_booking:booking.id,p_window:setupWindow.value.trim(),p_delivery:delivery,p_terms:'sandbox-v1'}):await supabase.rpc('decide_booking',{p_booking:booking.id,p_accept:false});
        if (error) {
          decisionStatus.textContent = error.message === 'An accepted stay already overlaps those dates.'
            ? 'This camper already has an accepted stay that overlaps these dates. This request was not accepted.'
            : error.message;
          return;
        }
        saved = true;
        summary.textContent = booking.check_in + ' to ' + booking.check_out + (accept ? ' · accepted' : ' · declined');
        decisionStatus.textContent = confirmation;
        await loadRequests(userId, confirmation);
      } catch {
        decisionStatus.textContent = saved
          ? confirmation + ' Refresh to see the updated request.'
          : 'Unable to confirm the latest booking status. Refresh before retrying.';
      } finally {
        if (!saved) actions.forEach(action => { action.disabled = false; });
      }
    });
    card.append(button);
  }
  card.append(decisionStatus);
  return card;
}

async function loadCampers() {
  const { data, error } = await supabase.rpc('host_marketplace_campers');
  if (error) {
    camperStatus.textContent = 'Unable to load your campers.';
    return;
  }
  camperStatus.textContent = data.length ? '' : 'You haven’t published a camper.';
  camperList.replaceChildren(...data.map(renderCamper));
}

function renderCamper(camper) {
  const item = document.createElement('li');
  const label = document.createElement('span');
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn';
  function refresh() {
    label.textContent = camper.title + (camper.paused ? ' · Paused ' : ' · Accepting requests ');
    button.textContent = camper.paused ? 'Resume requests' : 'Pause requests';
  }
  refresh();
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      const { data, error } = await supabase.rpc('set_marketplace_camper_paused', {
        p_listing: camper.id, p_paused: !camper.paused,
      });
      if (error) throw error;
      camper.paused = data;
      refresh();
      camperStatus.textContent = data ? 'New requests paused.' : 'New requests resumed.';
    } catch {
      camperStatus.textContent = 'Unable to update the listing. Please retry.';
    } finally {
      button.disabled = false;
    }
  });
  const deliverySettings = document.createElement('a');
  deliverySettings.href = 'host-listing-form.html?delivery=' + encodeURIComponent(camper.id);
  deliverySettings.textContent = 'Edit delivery rates';
  item.append(label, button, deliverySettings);
  return item;
}

await loadDashboard();
