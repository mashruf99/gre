# Launch agenda

Combined from three read-only audits on 2026-12-01: UI/UX, frontend and backend. Duplicate findings are merged.
Paths: `BE` = `gre_backend/src`, `FE` = `gre_frontend/src`.
`tsc` and `eslint` pass on both apps; no links point to removed routes.

## Decisions needed from you

1. **Brand:** the name, a logo and icons. `FE/app/icon.png` and `favicon.ico` are still the old product's logo.
2. **Prices:** keep 49/79/99 BDT for 1/2/3 months? Should admins be able to change prices without a code change?
3. **Bonus month:** once per account ever (recommended), or once per assessment pass?
4. **Free tier:** open all 20 free cards for study (recommended, since the assessment tests all 20), or keep 10?
5. **Wallets:** one number for all four, or a separate number per wallet (bKash / Nagad / Rocket / Upay)?
6. **Support contact:** WhatsApp, Facebook page or email, to show in the paywall, footer and policies.
7. **Quiz trust:** should quizzes be cheat-proof? Questions would be built on the server so the browser never holds the answer key (more work). This matters if mastery or the bonus is worth gaming.

## Phase 1: critical bugs and security (done 2026-12-01)

### Backend

- [x] **Quiz scoring trusts the format the client sends.** Fixed. The browser still holds the answer key, so a determined student can still cheat (decision 7). With `format:'blank'` the answer is the word itself, so every quiz scores 100%.
  - Choose the formats in `startQuiz` and store them in the session. (`BE/api/study/controllers/study.ts:187`)
- [x] **The bonus month can be re-earned forever.** The trial can be retaken, and the bonus flag resets after approval.
  - Add `bonusClaimedAt` and grant the bonus once. (`study.ts:195`, `admin.ts:164`)
- [x] **Anyone who signs up first with an `ADMIN_EMAILS` address becomes Admin,** because email verification is off.
  - Promote only confirmed or Google accounts. (`study.ts:51`)
- [x] **Unique constraints aren't enforced in the database** (Strapi 5 `unique` is app-level only).
  - Add unique indexes on `payments.transaction_id`, `words.master_id`, `words.word` and `lower(up_users.email)`. (`BE/index.ts:134`)
- [x] **Logged-out or deleted sessions still accept the token for 24h.**
  - Treat a missing or non-active session as 401. (`BE/middlewares/session-check.ts:33`)
- [x] **Login over HTTPS would return 500 on Railway.** Koa doesn't trust the proxy, so it refuses to set the secure cookie.
  - Set `proxy: { koa: { maxIpsCount: 1 } }`. (`gre_backend/config/server.ts`)
- [x] **A missing env var silently falls back to SQLite,** which is ephemeral on Railway.
  - Default to postgres, or fail at boot in production. (`gre_backend/config/database.ts:6`)
- [x] **`/api/auth/local/register` is open and creates broken accounts.**
  - Forbid `auth.register` for Public.
- [x] **Logout and refresh are not granted.** Add `auth.logout` and `auth.refresh` to the Student and Admin grants.
- [x] **Add the user, role and upload actions to `FORBIDDEN_GRANTS`.** (`BE/index.ts:97`)

### Frontend

- [x] **A decimal daily target (e.g. 2.5) makes every later progress sync fail with 400, forever.**
  - Round and validate the target and exam date. Drop the bad field on a 400. (`FE/components/study/StudyMetrics.tsx:34`)
- [x] **Session expiry isn't handled.** A 401 is treated as a network error, which means a toast every 2 minutes and a dead session.
  - Redirect to `/login?next=` and keep the local buffer. Set the cookie `maxAge` to match the backend's 24h. (`Workspace.tsx:216`, `lib/server/approval.ts:73`)
- [x] **Progress from another device or tab can be overwritten,** because `wordHistory` and `dailyLog` are replaced wholesale.
  - Merge per word by `updatedDate` and take the max per day, on both the client and the server. (`Workspace.tsx:141`, `BE study.ts:103`)
- [x] **The tab-hide sync fails silently above about 1,100 words** (the keepalive body limit is 64KB).
  - Send only what changed since the last sync. (`Workspace.tsx:205`)
- [x] **"Deal next" can open the next card showing its definition** (an uncleared 750ms timer). (`StudyDeck.tsx:94`)

## Phase 2: student experience (done 2026-12-01)

**Payment flow**

- [x] **Show the payment status everywhere.**
  - Show pending, approved (with the pass end date) and rejected (with the reason) in the Shell and paywall.
  - The backend returns the last payments in `/study/state`.
  - Send an email on approve or reject, and alert the admin on each new payment.
- [x] **Write clear payment steps.**
  - Open the app → Send Money → number → exact amount → TrxID from the SMS.
  - Add copy buttons, the expected approval time and the support contact. Use 14px text, not 10px. (`PaywallModal.tsx:386`)
- [x] **Fix the sender number input.**
  - Accept Bangla digits (০-৯).
  - Check Rocket's 12-digit numbers.
  - Use `type="tel"`.
- [x] **Improve the TrxID input.** Uppercase it, add a hint on where to find it, and show a friendly duplicate error.

**Onboarding and free tier**

- [x] **Add first-run onboarding for free users.** A 3-step card: study the free cards → take the 5-minute test (15/20 earns +1 month) → buy a pass.
- [x] **The assessment tests words the student never saw** (10 of the 20). All 20 free cards are now open for study (decision 4, recommended option; `OPEN_CARDS` in `study-rules.ts`).
- [x] **Fix the free-user dead ends.**
  - The "Take the bonus assessment" button opens the paywall instead of the quiz.
  - The paywall pops up at the end of any filtered pile.
  - Metrics count all words instead of the free cards.
  - "Quiz this pile" sends the `unlearned` pile as `all`.
- [x] **Quiz page for free users.**
  - Title it "Free assessment".
  - Say it can be retaken.
  - Show the best score.

**Quiz safety**

- [x] **Warn before leaving a running quiz.** Disable navigation, and show a confirm and a `beforeunload` warning.
- [x] **A double-tap answers the next question.** Lock input for about 300ms after a choice.
- [x] **Show the student's own answer next to the correct one in results.**

**Deck behaviour**

- [x] **The deck's action rate limiter freezes input silently.** Show a toast, or remove the limiter.
- [x] **Swipe is too sensitive.** Require mostly horizontal movement and disable it on the honesty-check face.

**Mobile**

- [x] **The card is below the fold.** Collapse metrics and filters into a sheet, and shrink Jiji.
- [x] **Log out and settings are hidden in a scrolling pill row.** Move them to a menu.
- [x] **Tap targets are too small.** Make them at least 44px: alphabet buttons, `.btn-sm`, pills, accent dots and quiz letters.
- [x] **Text is too small.** Use at least 12px, and 14px for Bangla.
- [x] **Fix iPhone safe areas and shorten the mobile nav labels.**

**Accessibility**

- [x] **Light mode contrast.** Darken the success, gold and emerald colours. Test light mode end to end.
- [x] **Dark mode contrast.** Small text in `text-primary` is too dim on the dark background.
- [x] **Focus is lost on card flip and quiz answer.** Also announce "Question 5 of 20" and the timer warnings.
- [x] **Jiji's live region announces chatter.** Have it announce the card instead.
- [x] **Mark Bangla text with `lang="bn"`.**

**Account and copy**

- [x] **Add a show/hide toggle to password fields.**
- [x] **Signup "Name" is really a unique username.** Relabel it, or generate the username on the server.
- [x] **Hide the password change for Google accounts.** It currently returns 500 on the backend.
- [x] **Plainer copy.** Fewer card-game terms ("hand", "deal", "talon") and less uppercase mono text.
- [x] **Empty states.**
  - History: add a link to the deck.
  - Word Database: add a "+N more words" teaser for free users.
  - "Deal #": give feedback when the card isn't found.

## Phase 3: admin tools (done 2026-12-01, except per-wallet numbers and editable prices)

**Word import**

- [x] **Large imports overwrite earlier cards.** Batch 2 numbers words from 1 again. Require a `masterId` or add an offset. (`BE admin.ts:40`)
- [x] **"Mark free" is on by default** and reassigns the free cards on every import. Turn it off by default.
- [x] **Add a dry-run preview before import, CSV support, and the full error list.**

**Word manager**

- [x] **Add a word table.** Searchable, with edit and delete (the backend delete route already exists).

**Payments**

- [x] **Search** by TrxID, sender or email.
- [x] **Paginate** the list.
- [x] **Show the time** as well as the date.
- [x] **Flag duplicates and amount mismatches.**
- [x] **Confirm actions in an in-app modal,** replacing `prompt`/`confirm`.

**Users**

- [x] **Paginate and search,** and stop loading every user's full history.
- [x] **Confirm "+1 month".**
- [x] **Block/unblock users.**
- [x] **Record an audit log** of admin actions.

**Settings**

- [x] **Validate the wallet number** (11 digits) and confirm before saving.
- [ ] **Per-wallet numbers and editable prices,** depending on decisions 2 and 5.

## Phase 4: content and brand

- [ ] **Import the real word list.** Remove the 25 sample words.
- [ ] **Brand name, logo, favicon, apple icon and OG image.**
- [ ] **Landing page.**
  - Pricing in ৳ and wallet logos.
  - The free-tier details and the real word count.
  - An FAQ: payment, approval time, refunds, devices.
  - Screenshots and Bangla sub-copy.
  - Make the sample card work or restyle it.
- [ ] **Privacy (finished), Terms and Refund pages, plus contact info,** linked from the footer, signup and paywall.
- [ ] **Account deletion** (needed for privacy and Google OAuth verification) and a data export.

## Phase 5: deployment

**Railway (backend and Postgres)**

- [ ] **Env checklist:**
  - `NODE_ENV`
  - `DATABASE_URL` and SSL settings
  - secrets
  - `PUBLIC_URL`, `FRONTEND_URL`, `CORS_ORIGINS`
  - `INTERNAL_API_SECRET`
  - `ADMIN_EMAILS`
  - `EMAIL_*`
- [ ] **Health and backups.** Healthcheck path `/_health`, and Postgres backups.
- [ ] **Build hygiene.**
  - Pin Node 22.
  - Remove the dead npm scripts and the unused deps (`plugin-cloud`, nodemailer).
  - Move `better-sqlite3` to dev dependencies.
- [ ] **Lock down uploads and CORS.**
  - Disable uploads or limit them to images.
  - Drop localhost from CORS in production.
- [ ] **gzip and an ETag on `/study/words`.**
- [ ] **Bounded rate-limit memory.** Use an LRU map, or Redis. Also apply the IP limit even when a Bearer token is sent.

**Vercel (frontend)**

- [ ] **Env vars:**
  - `API_URL`
  - `INTERNAL_API_SECRET`
  - `NEXT_PUBLIC_SITE_URL` (it currently falls back to localhost)
  - `NEXT_PUBLIC_BRAND_NAME`
  - `NEXT_PUBLIC_GOOGLE_AUTH`
- [ ] **Security headers:** CSP, frame-ancestors, HSTS, nosniff and Referrer-Policy. Also set `poweredByHeader: false`.
- [ ] **Redirects and error pages.**
  - Redirect from the server (`src/proxy.ts`) to login when the cookie is missing.
  - Add branded 404, error and loading pages.
- [ ] **Indexing and region.** Keep preview deploys out of search engines (robots), and set the region near Railway.

**Accounts and email**

- [ ] **Email:**
  - Verify the Resend domain.
  - Turn on `EMAIL_VERIFICATION_ENABLED`.
  - Send pass-expiry reminder emails.
- [ ] **Google sign-in** credentials for the real domain.
- [ ] **Sessions:**
  - Short access tokens with a 30-day refresh, so users don't log in daily.
  - Revoke other sessions on a password change or reset.
  - Revoke the session on logout.

## Phase 6: performance and cleanup

- [ ] **Faster word list.**
  - Cache it in IndexedDB.
  - Memoise the context value.
  - Defer search filtering.
- [ ] **Smaller fixes:**
  - `AmbientCanvas` reads styles on every frame.
  - Jiji's SVG IDs are duplicated.
  - Trim the font weights.
- [ ] **Use the Bangladesh calendar day.** "Today" is UTC, so the day rolls over at 6am in Bangladesh. Use `Asia/Dhaka`.
- [ ] **Clean up storage.**
  - Purge stale quiz sessions and expired sessions.
  - Clear the local progress buffer on logout.
- [ ] **Remove LMS leftovers:**
  - the `approvalStatus` field and payment `notes`
  - old comments
  - the `.gitignore` entry
  - the duplicate `addMonths`
  - the unused `hasActiveSubscription`
  - the boilerplate READMEs
- [ ] **Desktop keyboard shortcuts** (Space to flip, K/U, 1–4) and a consistent `:focus-visible` style.
