> Carried over from the previous project. The steps still apply; the domains in the examples (sorkariit.com) are the old ones — substitute this product's domains.

# Turning on email verification

Everything below is already built and merged. None of it is active: the
master switch defaults to off, so today the site behaves exactly as it did
before. This file is the sequence for switching it on once the domain exists.

**Do not skip to step 4.** Turning the switch on while the sender is still
`onboarding@resend.dev` means every new signup is asked to confirm an address
via an email that is never delivered, and none of them can log in.

---

## Why this is blocked on the domain

Resend's `onboarding@resend.dev` is a shared test sender. It delivers **only
to the inbox that owns the Resend account** and returns 403 for every other
recipient.

That is not just a problem for the new verification feature. It means
**password reset is broken in production right now** — has been all along —
for every user except you. The reset pages, the proxy routes and the rate
limiting were all built correctly; the mail simply never leaves.

So buying the domain is not a nice-to-have for later. It is the one thing
standing between these two features and working.

---

## 0. Already done: mail no longer uses SMTP

The backend used to send through nodemailer to `smtp.resend.com:465`. Railway
allows outbound SMTP only on the Pro plan and above, so on anything cheaper
that connection could never open and no mail left the server at all —
regardless of which sender address was configured.

That transport is gone. `providers/strapi-provider-email-resend-http` now
posts to Resend's HTTPS API on port 443, which is never blocked, and which
Railway recommends on every plan including Pro. **You no longer need to care
which Railway plan you are on for email to work.**

Two things worth knowing about it:

- With no `EMAIL_API_KEY` set, it prints each message and its links to the
  terminal instead of sending. That is how you test signup and reset locally
  with no Resend account at all. In production it refuses instead, so mail
  can never be dropped silently.
- Everything Resend-specific is `toResendPayload` and `RESEND_ENDPOINT` in
  that one file. Moving to Mailgun, Postmark or Brevo later is a rewrite of
  one short function, not a migration.

---

## 1. Verify the domain in Resend

Add the domain on Resend's Domains page and publish the DNS records it gives
you (SPF, DKIM, and the return-path CNAME). Wait until the dashboard shows
**Verified** — not "pending".

While you are in DNS, set up DMARC. Without it, Gmail and Outlook are
increasingly willing to drop or spam-folder mail from a new domain, and a
confirmation email in the spam folder is the same as no confirmation email.

## 2. Set the backend variables (Railway)

| Variable | Value | Why |
|---|---|---|
| `EMAIL_API_KEY` | your Resend API key | `RESEND_API_KEY` still works as a fallback. |
| `EMAIL_FROM` | `no-reply@yourdomain` | Must be on the verified domain, or Resend 403s. |
| `EMAIL_FROM_NAME` | `Sorkari IT` | The name in the inbox list. |
| `EMAIL_REPLY_TO` | your real business address | Where a confused reply should land. |
| `FRONTEND_URL` | `https://yourdomain` | Builds the links inside the emails. No trailing slash. |
| `PUBLIC_URL` | the backend's own origin | Strapi's absolute URLs. |

Leave `EMAIL_VERIFICATION_ENABLED` alone for now.

## 3. Deploy and test password reset

Redeploy so the bootstrap rewrites the templates with the new links, then run
a real reset on an address that is **not** the Resend account owner's. A
second personal address works.

Check the link in the mail points at your own domain and lands on
`/reset-password`, and that the new password works. If it does, item 2 on
your list is finished and verification has not been touched yet.

## 4. Switch verification on

Set `EMAIL_VERIFICATION_ENABLED=true` and redeploy.

On that first boot the backend marks every account that already exists as
confirmed, exactly once, and logs how many. That is deliberate: none of those
people was ever sent a link, and some of them have paid. Without it they
would all be locked out the moment the switch flips.

Then sign up with a fresh address and confirm that:

- signup does **not** log you in, it sends you to `/verify-email`
- the mail arrives and the link confirms the account
- logging in before confirming is refused, and the refusal offers to resend
- a second click on the same link says the link was already used

## 5. Update CORS

`gre_backend/config/middlewares.ts` has the allowed origins hardcoded, and
the current list is localhost plus the Vercel preview URL. Add the real
domain there, or the frontend cannot call the backend at all.

---

## What is still not done after this

- **Google sign-in.** Needs a Google Cloud OAuth client, the provider enabled
  in Strapi, and — the awkward part — a backend endpoint to turn the JWT that
  Strapi hands back in a URL into the httpOnly session cookie this app uses.
  Strapi's OAuth flow and this app's session model do not meet without that.
- **The privacy policy's contact address** is still a placeholder in
  `gre_frontend/src/app/privacy/page.tsx`. Same domain purchase fixes it.
