const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

interface BookingEmail {
  booking_id: string;
  recipient_role: "host" | "guest";
  event: "requested" | "accepted" | "declined";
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
  const subject = host ? "New booking request"
    : booking.event === "accepted" ? "Your Stay Camped request was accepted"
    : booking.event === "declined" ? "Your Stay Camped request was declined"
    : "We received your booking request";
  const nights = (Date.parse(booking.check_out) - Date.parse(booking.check_in)) / 86400000;
  const rental = nights * Math.round(booking.nightly_price * 100);
  const delivery = booking.delivery_setup_cents;
  const details = [
    booking.camper_title ?? "Stay Camped camper",
    booking.check_in + " to " + booking.check_out,
    [booking.campground, booking.campsite && "Site " + booking.campsite].filter(Boolean).join(" · "),
    "Camper rental: " + money.format(rental / 100),
    delivery === null ? "Delivery quote pending." : "Delivery, setup, and pickup: " + money.format(delivery / 100),
    ...(delivery === null ? [] : ["Rental and delivery total: " + money.format((rental + delivery) / 100)]),
    ...(booking.event === "accepted" && booking.setup_window ? ["Setup window: " + booking.setup_window] : []),
    booking.event === "requested" ? "Host approval is pending." : "",
    "Campsite fees are paid separately to the campground.",
    new URL(host ? "/host-portal.html" : "/guest-portal.html#stay-" + booking.booking_id, site).href,
  ];
  return { subject, text: details.filter(Boolean).join("\n") };
}

Deno.serve(async (request) => {
  const secret = Deno.env.get("BOOKING_EMAIL_WORKER_SECRET");
  if (request.method !== "POST" || !secret || request.headers.get("X-Booking-Worker-Secret") !== secret) {
    return new Response("Unauthorized", { status: 401 });
  }
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const resend = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("BOOKING_EMAIL_FROM");
  const base = Deno.env.get("SUPABASE_URL");
  const site = Deno.env.get("BOOKING_EMAIL_SITE_URL");
  if (!key || !resend || !from || !base || !site) return new Response("Email delivery is not configured", { status: 503 });

  const headers = { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" };
  const pending = await fetch(base + "/rest/v1/rpc/pending_booking_emails", {
    method: "POST", headers, body: "{}",
  });
  if (!pending.ok) return new Response("Unable to read email queue", { status: 502 });
  const queue: BookingEmail[] = await pending.json();
  let sent = 0;
  for (const booking of queue) {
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
      if (!email.ok) continue;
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
