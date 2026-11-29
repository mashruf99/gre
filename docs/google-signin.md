> Carried over from the previous project. The steps still apply; the domains in the examples (sorkariit.com) are the old ones — substitute this product's domains.

# Turning on Google sign-in

The code is written and deployed-ready. Like email verification, it is off
until it is configured: the backend keeps the provider disabled while it has
no client credentials, and the frontend does not render the button. An
environment with nothing set behaves exactly as it does today.

What follows is the order to switch it on. Step 1 is in Google's console,
and nothing else works until it is done.

---

## How the flow actually works

Worth reading once, because the two URLs involved are easy to confuse and
each one fails differently.

```
  browser  ──▶  www.sorkariit.com/api/auth/google/start
                    │  302
                    ▼
                api.sorkariit.com/api/connect/google
                    │  302, with CSRF state in a session cookie
                    ▼
                accounts.google.com  ── the consent screen
                    │  302 back to the REDIRECT URI
                    ▼
                api.sorkariit.com/api/connect/google/callback
                    │  Strapi exchanges the code for a Google token,
                    │  then 302s to the CALLBACK with it in the query
                    ▼
  browser  ──▶  www.sorkariit.com/api/auth/google/callback?access_token=…
                    │  our route, server-side:
                    │    · swaps Google's token for ours via Strapi
                    │    · runs the same approval gate as a password login
                    │    · sets the httpOnly `jwt` cookie
                    ▼
                /dashboard
```

**The redirect URI** — `https://api.sorkariit.com/api/connect/google/callback`
— is Google's. Strapi builds it from `server.absoluteUrl`, which comes from
`PUBLIC_URL`. Google compares it byte for byte against its registered list,
so if `PUBLIC_URL` is wrong or missing every attempt dies at Google with
`redirect_uri_mismatch`. Bootstrap logs the exact string to register.

**The callback** — `https://www.sorkariit.com/api/auth/google/callback` — is
ours, and it is why this needed code at all. Strapi's default sends the
browser to its *own* JSON endpoint, where the user would land on
`{"jwt":"…","user":{…}}` with a bearer token in the address bar and no cookie
set. It is written into the provider config from `FRONTEND_URL` on every boot.

Google's access token does pass through the browser's address bar for that one
navigation — that is how Strapi's OAuth middleware hands it over, in the query
string. It carries the `email` scope only, it is short-lived, and it has
already been spent by the time the page redirects. **Our** JWT never appears
in a URL. For the same reason the callback route logs named parameters only,
never `request.url`.

---

## 1. Create the OAuth client in Google Cloud

The console reorganised this: it is **Google Auth Platform** now, not
APIs & Services → OAuth consent screen. Older guides still describe the old
path.

1. **Google Auth Platform → Branding.** App name, support email, and the
   privacy policy URL — `https://www.sorkariit.com/privacy`. It has a real
   contact address on it now, which Google does check.
2. **→ Audience.** External. While it is in **Testing** only the addresses
   listed there as test users can sign in, which is the right way to try
   this. Publishing is a separate click later.
3. **→ Data Access.** Add **only** `.../auth/userinfo.email`. The backend
   reads nothing else, and asking for more is what turns a quick
   self-certification into a verification review.
4. **→ Clients → Create client → Web application.**
5. **Authorised redirect URIs** — add both, exactly:

   ```
   https://api.sorkariit.com/api/connect/google/callback
   http://localhost:1337/api/connect/google/callback
   ```

   The second is for local development. Google requires HTTPS and makes
   localhost the one exception, so `http` is fine there and nowhere else. No
   trailing slash, no wildcards, no fragments.

6. Authorised JavaScript origins: leave empty. This is a server-side
   redirect flow; no browser JavaScript ever talks to Google.
7. Copy the client ID and client secret. **The secret is shown once**, on
   creation, and cannot be read again — if you lose it you create a new
   client.

Two things that cause wasted debugging:

- Google says changes to these settings can take **5 minutes to a few hours**
  to take effect. A `redirect_uri_mismatch` immediately after editing the
  list may just be propagation, so re-read the URI carefully and then wait
  before assuming something is wrong.
- With only the email scope, publishing needs no Google review.

## 2. Railway (backend)

| Variable | Value |
|---|---|
| `GOOGLE_CLIENT_ID` | from step 1 |
| `GOOGLE_CLIENT_SECRET` | from step 1 |

`PUBLIC_URL` and `FRONTEND_URL` are already set, and both matter here — see
the diagram above. Redeploy, then read the deploy log. Three lines tell you
whether it is on:

```
[bootstrap] Google sign-in on — browser returns to https://www.sorkariit.com/api/auth/google/callback
[bootstrap] register this redirect URI with Google: https://api.sorkariit.com/api/connect/google/callback
```

If instead you see `Google sign-in off`, one of the two credentials is missing
or blank. If you see the `server.absoluteUrl` error, `PUBLIC_URL` is wrong and
Google will reject every attempt.

## 3. Vercel (frontend)

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_GOOGLE_AUTH` | `1` |

This is what makes the button appear. It is a separate switch from the
backend's credentials on purpose: a button that always rendered would send
people to an error page in every environment without credentials, local
development included. Redeploy — Vercel does not apply a variable change to
an existing deployment.

## 4. Test it

In this order, because each step fails differently:

1. Click the button while signed out. You should reach Google's consent
   screen. If you get `redirect_uri_mismatch`, step 1.4 is wrong.
2. Approve. You should land on `/dashboard`, logged in. Check the `jwt`
   cookie exists and is `HttpOnly`.
3. In the database, the new row should have `provider = 'google'`,
   `confirmed = true`, `approval_status = 'approved'`, and the **Student**
   role. If the role is Authenticated, every practice page will 403 — see the
   lifecycle note in `src/google-auth.ts`.
4. Sign out and back in with Google. No second account should appear.
5. Sign in with Google three times from three browsers. The third should
   revoke the first — the two-session cap covers provider logins as of this
   change.
6. Try Google with an address that already has a password account. You
   should be sent back to `/login` with "That email address already has a
   password account here." — see below.

---

## The account-linking decision

`unique_email` is on, so Strapi refuses to attach a Google identity to an
address that already has a password account. That refusal is deliberate and
it is translated into plain English rather than hidden.

The alternative — linking the two automatically on a matching address — is a
real feature with a real risk, and it was not built because it is a decision
rather than a detail. Google does verify its addresses, so the risk is small
in practice; but "whoever controls an email address at this provider can take
over the matching account" is the kind of rule that should be chosen on
purpose, by you, not slipped in by me. Say the word and it is a short change
in `providers.connect`'s wrapper, with the sign-in required to be a verified
Google email.

Until then, a student in that position logs in with their password, which
still works. Nobody is locked out.

## What is still not done

- **Linking**, above.
- **The auth pages are English-only.** Login, signup and forgot-password use
  hardcoded strings — no `t()`, no Bengali — and that predates this change;
  the Google button matches the pages it sits on rather than being the one
  translated element on an English screen. The rest of the app is bilingual,
  so these pages are the odd ones out and worth a pass of their own.
- **No Google logo on the button.** Google's guidelines require their own
  supplied mark at their own proportions, and drawing an approximation would
  be both wrong and theirs. The button is laid out to take an icon on the
  left without reflowing; download the official asset and drop it in.
