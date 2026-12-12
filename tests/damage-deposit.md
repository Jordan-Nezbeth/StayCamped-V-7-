# Stay Camped booking agreement proposal

Draft for review before accepting paid stays. No deposit is enabled. Keep any security hold separate from the booking fee.

## Guest review before requesting a stay

**Temporary security hold of [amount]**

On [date], we’ll ask your bank to reserve [amount] on your card. This reduces your available balance or credit. We’ll request release by [deadline] if there’s no claim. Your bank controls when funds become available again.

If the host reports damage, we’ll share the photos and estimated cost. You’ll have [response window] to respond before Stay Camped decides whether to charge any part of the hold. Ordinary wear and pre-existing damage are excluded.

- [ ] I authorize Stripe to save my payment method for this stay and Stay Camped to place the stated hold and collect documented, approved damage costs up to that amount under the linked agreement.

## Host review before approval

- [ ] I agree to document the camper at delivery and pickup, submit photos and itemized costs by [claim deadline], and let Stay Camped review claims. I understand payment is not guaranteed.

## Release checks

- Resolve all placeholders and review terms before enabling. Record each party's identity, time, booking, amount and agreement version. Require renewed acceptance for changes.
- Test separate Stripe authorizations near delivery. Check capture_before covers pickup and review. Require an alternative if it does not. A saved card alone reserves no funds.
- Test failed authorization, additional authentication, cancellation, clean return, disputed claim, partial capture, expiry and duplicate events. No automatic full capture on timeout. No host access to card data.
