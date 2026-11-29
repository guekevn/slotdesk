# Deploying the SlotDesk demo

Target: a public demo on Vercel with its own Supabase project, Stripe in test mode and
Turnstile bot protection. Every service below has a free tier. Order matters: Turnstile
and the Stripe webhook need the Vercel URL, so Vercel comes before them.

## 1. Supabase project for the demo (separate from development)
1. Create a new project (for example `slotdesk-demo`), region close to the audience.
2. Apply all migrations without re-linking this folder (it stays linked to development):
   ```bash
   npx supabase db push --remote=<demo-ref>
   npx supabase db advisors --remote=<demo-ref>   # expect only account settings
   ```
3. Authentication settings:
   - Email provider: **Confirm email** off, unless you set up custom SMTP (step 6). The
     built-in mailer only delivers to your own team's addresses.
   - **Leaked password protection** on.
   - URL configuration (after step 2): Site URL `https://<your-domain>`, Redirect URLs
     `https://<your-domain>/**`. Email links go to `/auth/confirm` on the site that sent
     them; a URL missing from this list falls back to the Site URL, which is
     `http://localhost:3000` on a new project.
   - Email template "Reset password" (editable only with custom SMTP, step 6): link to
     `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/reset-password`.
     The default template works too (it lands on `/auth/confirm?code=...`), but only in
     the browser that asked for the reset. Without custom SMTP, Supabase only emails
     your own team's addresses.

## 2. Vercel
Import the GitHub repository and set these environment variables (Production):

| Variable | Value |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | demo project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | demo publishable key |
| `SUPABASE_SECRET_KEY` | demo secret key (server only) |
| `STRIPE_SECRET_KEY` | `sk_test_...` (live keys are refused by the app) |
| `NEXT_PUBLIC_SITE_URL` | `https://<your-domain>` |
| `NEXT_PUBLIC_DEMO_MODE` | `1` |
| `CRON_SECRET` | a long random string |

`NEXT_PUBLIC_*` values are baked in at build time: redeploy after changing them.
Until step 3 is done, a production deployment refuses bookings on purpose.

## 3. Cloudflare Turnstile
Add a widget for your Vercel domain; set `NEXT_PUBLIC_TURNSTILE_SITE_KEY` and
`TURNSTILE_SECRET_KEY`, then redeploy.

## 4. Stripe webhook (test mode)
Developers > Webhooks > Add endpoint: `https://<your-domain>/api/stripe/webhook`,
events `checkout.session.completed` and `checkout.session.async_payment_succeeded`.
Set the signing secret as `STRIPE_WEBHOOK_SECRET`. (The success page confirms payments
too; the webhook covers customers who close the tab before returning.)

## 5. Demo data
```bash
curl -H "Authorization: Bearer <CRON_SECRET>" https://<your-domain>/api/demo/reset
```
This creates the demo barbershop (`/book/sharp-cuts`) and the shared demo logins
(`@example.com`, shown on the login page). Vercel Cron repeats it daily (`vercel.json`).
In demo mode the shared logins cannot change their password.

## 6. Email (optional, needs a domain you own)
Booking confirmations use Resend (`RESEND_API_KEY`, `EMAIL_FROM`). Without a verified
domain Resend only delivers to your own address, so leave them unset for a domain-less
demo: the booking page itself shows the manage link. With a domain, also use Resend as
Supabase's SMTP (`smtp.resend.com`, port 465, user `resend`, password = API key) and turn
**Confirm email** on.

## Smoke test
Book with card `4242 4242 4242 4242`, cancel from the booking page, check the refund in
Stripe, log in with the demo login, switch to Bahasa Indonesia.
