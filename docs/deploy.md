# Deploying the SlotDesk demo

Target: a public demo on Vercel with its own Supabase project, Stripe in test mode,
Turnstile bot protection and confirmation emails. Every service below has a free tier.

## 1. Supabase project for the demo (separate from development)
1. Create a new project (for example `slotdesk-demo`), region close to the audience.
2. Link and apply all migrations:
   ```bash
   npx supabase link --project-ref <demo-ref>
   npx supabase db push --remote
   npx supabase db advisors --remote   # expect only account settings
   ```
3. Authentication settings:
   - Email provider: turn **Confirm email** on for real sign-ups (needs custom SMTP, step 4).
   - **Secure password change** on (a logged-in demo visitor cannot change the demo password).
   - **Leaked password protection** on.
   - URL configuration: Site URL `https://<your-domain>`; Redirect URLs `https://<your-domain>/**`.
   - Email template "Reset password": link to
     `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/reset-password`
4. SMTP: Authentication > Emails > SMTP settings with Resend (`smtp.resend.com`, port 465,
   user `resend`, password = Resend API key). The built-in mailer allows about 2 emails per hour.

## 2. Stripe (test mode)
1. Developers > API keys: copy the **test** secret key (`sk_test_...`). Live keys are refused by the app.
2. Developers > Webhooks > Add endpoint: `https://<your-domain>/api/stripe/webhook`,
   events `checkout.session.completed` and `checkout.session.async_payment_succeeded`.
   Copy the signing secret (`whsec_...`).

## 3. Cloudflare Turnstile
Add a widget for your domain; copy the site key and secret key.

## 4. Vercel
Import the GitHub repository and set these environment variables (Production):

| Variable | Value |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | demo project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | demo publishable key |
| `SUPABASE_SECRET_KEY` | demo secret key (server only) |
| `STRIPE_SECRET_KEY` | `sk_test_...` |
| `STRIPE_WEBHOOK_SECRET` | `whsec_...` |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` | from Cloudflare |
| `RESEND_API_KEY`, `EMAIL_FROM` | from Resend (verified domain to email customers) |
| `NEXT_PUBLIC_SITE_URL` | `https://<your-domain>` |
| `NEXT_PUBLIC_DEMO_MODE` | `1` |
| `CRON_SECRET` | a long random string |

Without Turnstile keys, a Vercel production deployment refuses bookings on purpose.

## 5. After the first deploy
```bash
curl -H "Authorization: Bearer <CRON_SECRET>" https://<your-domain>/api/demo/reset
```
This creates the demo barbershop (`/book/sharp-cuts`) and the demo owner login shown on
the login page. Vercel Cron repeats it daily (`vercel.json`).

Smoke test: book with card `4242 4242 4242 4242`, receive the email, cancel from the link,
check the refund in Stripe, log in as the demo owner, switch to Bahasa Indonesia.
