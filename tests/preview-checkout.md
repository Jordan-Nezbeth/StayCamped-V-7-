# Verify booking-fee checkout on Vercel Preview

In the `stay-camped-v-7-krr4` project's Environment Variables settings, apply these values to **Preview** for the `stay-camped-launch` branch.

| Variable | Value |
| --- | --- |
| `STAYCAMPED_STRIPE_TEST_KEY` | A server-side Stripe test secret or restricted key with permission to create and retrieve Checkout Sessions |
| `STAYCAMPED_SUPABASE_PUBLISHABLE_KEY` | The publishable key for Supabase project `vqoirfycaqbaknfetdxj` |
| `STAYCAMPED_TEST_BOOKING_FEE_CENTS` | A positive whole number of cents, such as `800` for an $8 test fee |

Use [Vercel system environment variables](https://vercel.com/docs/environment-variables/system-environment-variables) for `VERCEL_ENV` and `VERCEL_URL`. [Redeploy the preview after saving](https://vercel.com/docs/environment-variables/managing-environment-variables).

1. On the new preview origin, open `/api/test-checkout` and verify that it returns `enabled: true` with the configured `feeCents`.
2. With a guest account, request a stay on a designated test camper. Sign in as its host in a second browser profile and confirm the booking with a setup window and delivery quote.
3. Return to the same preview origin as the guest. Open **Your Stays** and compare the rental, delivery, and booking fee with the line items in Stripe Checkout.
4. Use [Stripe test payment details](https://docs.stripe.com/testing) and confirm that **Your Stays** reports the same paid test total on return.
