const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

interface BookingEmail {
  booking_id: string;
  recipient_role: "host" | "guest" | "support";
  event: string;
  email: string;
  camper_title: string | null;
  check_in: string;
  check_out: string;
  campground: string | null;
  campsite: string | null;
  nightly_price: number;
  delivery_setup_cents: number | null;
  setup_window: string | null;
}

function message(booking: BookingEmail, site: URL) {
  const host = booking.recipient_role === "host";
  const support = booking.recipient_role === "support";
  const templates: Record<string,string[]> = {
    alert: ["Email delivery needs attention", "Check the booking mail log for failed attempts."],
    payment_success: ["Test payment succeeded", "Check your portal for payment details."],
    payment_failure: ["Test payment unsuccessful", "Contact support before planning delivery."],
    changed: ["Stay details updated", "Check your portal for the latest arrangements."],
    delivered: ["Delivery complete", "Please report any setup problems to support."],
    completed: ["Stay complete", "Thank you for using Stay Camped."],
    cancelled: ["Booking cancelled", "Check refund status separately with support."],
    refunded: ["Test refund processed", "Contact support for the refund breakdown."],
    payout: ["Test payout update", "Contact support for the payout breakdown."],
    review: ["New review", "Contact support with questions about this review."],
    three_days: ["Three days until arrival", "Confirm access, hookups and setup timing."],
    today: ["Check-in today", "Coordinate delivery before heading to the campsite."],
    followup: ["How was the stay?", "Reply with feedback or any unresolved concerns."],
    requested: ["New booking request", host ? "Review the request and respond in your host portal." : "Waiting for the host to respond. These dates are not confirmed."],
    accepted: ["Host approved the request", "Check payment status in the portal before making plans. Approval alone does not confirm payment."],
    declined: ["Host declined the request", "These dates were not reserved."],
    withdrawn: ["Guest withdrew the request", "No further action is needed."],
    cancellation_requested: ["Cancellation requested", "Cancellation is pending review. Contact support before changing plans."],
    week: ["One week until check-in", "Review campsite details, hookups and setup timing."],
    arrival: ["Check-in tomorrow", "Review the site number and setup window before arrival."],
    departure: ["Checkout tomorrow", "Confirm pickup timing and check for personal belongings."],
  };
  const [title,action] = templates[booking.event.split(":")[0]];
  if (!title) throw Error("Unknown event");
  const subject = "Stay Camped pilot · " + title;
  const nights = (Date.parse(booking.check_out) - Date.parse(booking.check_in)) / 86400000;
  const rental = nights * Math.round(booking.nightly_price * 100);
  const delivery = booking.delivery_setup_cents;
  const details = [
    subject, action, "Test booking only. No real charge or delivery.", "Reference " + booking.booking_id,
    booking.camper_title ?? "Stay Camped camper",
    booking.check_in + " to " + booking.check_out,
    [booking.campground, booking.campsite && "Site " + booking.campsite].filter(Boolean).join(" · "),
    "Camper rental: " + money.format(rental / 100),
    delivery === null ? "Delivery quote pending." : "Delivery, setup, and pickup: " + money.format(delivery / 100),
    ...(delivery === null ? [] : ["Rental and delivery total: " + money.format((rental + delivery) / 100)]),
    ...(["accepted","today","three_days","week","arrival","departure"].includes(booking.event) && booking.setup_window ? ["Setup window: " + booking.setup_window] : []),
    "Questions? Reply to support@staycamped.com.",
    "Campsite fees are paid separately to the campground.",
    support ? "" : new URL(host ? "/host-portal.html" : "/guest-portal.html#stay-" + booking.booking_id, site).href,
  ];
  return { subject, text: details.filter(Boolean).join("\n") };
}

Deno.serve(async (request) => {
  const secret = Deno.env.get("BOOKING_EMAIL_WORKER_SECRET");
  if (request.method !== "POST") {
    return new Response("Unauthorized", { status: 401 });
  }
  if (!request.headers.get("X-Booking-Worker-Secret")) return new Response("Unauthorized", {status:401});
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const base = Deno.env.get("SUPABASE_URL");
  const site = "https://www.staycamped.com";
  // Pilot messages must stay in the approved test mailbox.
  const target = Deno.env.get("BOOKING_TEST_RECIPIENT") ?? "support@staycamped.com";
  if (target !== "support@staycamped.com" || !key || !base || !site) return new Response("Email delivery is not configured", { status: 503 });

  const headers = { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" };
  const supplied = request.headers.get("X-Booking-Worker-Secret");
  if (!supplied) return new Response("Unauthorized", {status:401});
  if (!secret || secret !== supplied) {
    const auth = await fetch(base + "/rest/v1/rpc/check_booking_worker", {
      method:"POST", headers, body: JSON.stringify({candidate:supplied})
    });
    if (!auth.ok || await auth.json() !== true) return new Response("Unauthorized", {status:401});
  }
  const pending = await fetch(base + "/rest/v1/rpc/pending_booking_emails", {
    method: "POST", headers, body: "{}",
  });
  if (!pending.ok) return new Response("Unable to read email queue", { status: 502 });
  const queue: BookingEmail[] = await pending.json();
  let sent = 0;
  for (const booking of queue) {
    await new Promise(resolve => setTimeout(resolve, 550));
    const args = {bid:booking.booking_id,recipient:booking.recipient_role,kind:booking.event};
    const rpc = async (name:string, data:object) => {
      const r = await fetch(base + "/rest/v1/rpc/" + name, {
        method:"POST", headers, body:JSON.stringify(data), signal:AbortSignal.timeout(5000)
      });
      if (!r.ok) throw Error("Queue unavailable");
      return r.json();
    };
    const n = await rpc("claim_booking_mail",args);
    if (!Number.isInteger(n)) continue;
    let provider = null, failure = null;
    try {
      const id = [booking.booking_id, booking.recipient_role, booking.event].join("/");
      const content = message(booking,new URL(site));
      const payload = JSON.stringify({id,...content,subject:content.subject+" ["+booking.recipient_role+"]"});
      const hash = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(payload));
      const payload_hash = Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,"0")).join("");
      const ticket = await rpc("issue_mail_ticket",{payload_hash});
      const email = await fetch(site+"/api/booking-mail",{
        method:"POST",headers:{"Content-Type":"application/json"},redirect:"error",
        body:JSON.stringify({ticket,payload}),signal:AbortSignal.timeout(15000)
      });
      if (email.ok) {
        provider = (await email.json()).id;
        if (!provider) { provider=null; failure="missing_id"; }
      } else failure="http_"+email.status;
    } catch {
      failure="transport_error";
    }
    if (await rpc("finish_booking_mail",{...args,n,provider,failure}) && provider) sent++;
  }
  return Response.json({ attempted: queue.length, sent }, { status: sent === queue.length ? 200 : 502 });
});
