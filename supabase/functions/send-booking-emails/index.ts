const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

interface BookingEmail {
  booking_id: string;
  recipient_role: "host" | "guest" | "support";
  event: "requested" | "accepted" | "declined" | "withdrawn" | "cancellation_requested" | "arrival" | "departure" | "week";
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
  const [title, action] = {
    requested: ["New booking request", host ? "Review the request and respond in your host portal." : "Waiting for the host to respond. These dates are not confirmed."],
    accepted: ["Host approved the request", "Check payment status in the portal before making plans. Approval alone does not confirm payment."],
    declined: ["Host declined the request", "These dates were not reserved."],
    withdrawn: ["Guest withdrew the request", "No further action is needed."],
    cancellation_requested: ["Cancellation requested", "Cancellation is pending review. Contact support before changing plans."],
    week: ["One week until check-in", "Review campsite details, hookups and setup timing."],
    arrival: ["Check-in tomorrow", "Review the site number and setup window before arrival."],
    departure: ["Checkout tomorrow", "Confirm pickup timing and check for personal belongings."],
  }[booking.event];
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
    ...(["accepted","week","arrival","departure"].includes(booking.event) && booking.setup_window ? ["Setup window: " + booking.setup_window] : []),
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
  const resend = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("BOOKING_EMAIL_FROM") || "Stay Camped <bookings@staycamped.com>";
  const base = Deno.env.get("SUPABASE_URL");
  const site = "https://www.staycamped.com";
  if (!key || !resend || !from || !base || !site) return new Response("Email delivery is not configured", { status: 503 });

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
    const filters = new URLSearchParams({
      booking_id: "eq." + booking.booking_id,
      recipient_role: "eq." + booking.recipient_role,
      event: "eq." + booking.event,
      sent_at: "is.null",
    });
    try {
      const email = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + resend,
          "Content-Type": "application/json",
          "Idempotency-Key": [booking.booking_id, booking.recipient_role, booking.event].join("/"),
        },
        body: JSON.stringify({ from, reply_to: "support@staycamped.com", to: [booking.email], ...message(booking, new URL(site)) }),
      });
      if (!email.ok) { console.error("Booking email rejected", email.status); continue; }
      const recorded = await fetch(base + "/rest/v1/booking_request_email_queue?" + filters, {
        method: "PATCH", headers, body: JSON.stringify({ sent_at: new Date().toISOString() }),
      });
      if (recorded.ok) sent++;
    } catch {
      // Leave this email pending for the next run.
    }
  }
  return Response.json({ attempted: queue.length, sent }, { status: sent === queue.length ? 200 : 502 });
});
