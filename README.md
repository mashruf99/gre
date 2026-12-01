# GRE Vocab (working name)

A GRE vocabulary site: flashcards with honesty checks, timed quizzes in five formats, and a Bangla meaning for every word. Free accounts get a small study hand and a timed assessment. Paid passes come from manual bKash / Nagad / Rocket / Upay payments that an admin approves.

Branding is still a placeholder. The name comes from `gre_frontend/src/lib/brand.ts` and `BRAND_NAME` on the backend.

| Layer | Tech | Planned hosting |
|---|---|---|
| Frontend | Next.js 16 (App Router, TypeScript, Tailwind 4) | Vercel |
| Backend | Strapi 5 (TypeScript) | Railway |
| Database | PostgreSQL | Railway |

The UI follows the reference design in `wordsmart-learn-main/` (git-ignored, kept only for reference).

## What's in it

**Student workspace**

- **Word Deck** (`/study`): a 3D flip card for each word.
  - *Known* opens a 4-option honesty check. *Unknown* shows the definition and puts the word in the practice pile.
  - Filter by letter, pile or search, jump to a card number, or shuffle. Arrow keys and swipes deal the next card.
- **Alphabet Quiz** (`/quiz`): timed quizzes with a choice of letters, pile, hand size (10–50) and format.
  - Formats: definition match, fill in the blank, closest synonym, antonym (with a synonym trap), Bangla to English, or mixed.
  - **The server scores every quiz.** A correct answer is the only way a word becomes *Mastered*.
- **Word Database** (`/vault`) and **Learning History** (`/history`): searchable, paginated lists, with "quiz this pile".
- **Metrics**: daily target (computed from your exam date, or set by hand), mastered count, streak, and a 14-day heatmap.
- **Jiji**, the cat, reacts to every answer.
- **Settings**: theme, accent colour, text size, change password.

**Free tier.** Cards #1–20 are the free cards.

- The first 10 can be studied.
- All 20 make up a 5-minute assessment. A score of 15/20 or more adds one free month to the next package (used once).

**Passes.** Packages are 1, 2 or 3 months, set in `gre_backend/src/utils/pricing.ts`.

- A student sends money, then enters the sender number and TrxID.
- An admin approves the payment. The pass then extends by calendar months from whichever is later: today or the current expiry.

**Staff roles.** Two website roles use the admin page (`/admin`), and one Strapi panel role:

| Where | Role | Can do |
|---|---|---|
| Website | **Owner** | Everything below, plus +1 month / end a pass / sign out all, the word manager, the wallet number and sales. `ADMIN_EMAILS` accounts become Owner. |
| Website | **Admin** | Approve or reject payments, see the payment history (who decided and when), see users, delete student accounts. |
| Strapi panel (`:1337/admin`) | **Payment Manager** | See every payment, approve or reject pending ones (approving extends the pass, like the website), see users, delete student accounts. Cannot edit amounts, users or words. |

- Make someone a website Admin in the Strapi panel: Content Manager → User → set Role to Admin.
- Give someone panel access: Settings → Users → Invite new user → role Payment Manager. You stay Super Admin.
- A decision is final: an approved or rejected payment cannot be changed back. Rejecting needs a reason.
- Deleted students' payments stay in the history. Only the Owner deletes Admins; nobody deletes the Owner from the website, and in the panel only a Super Admin can delete website staff.
- The roles and their permissions are rewritten on every backend start (`src/index.ts`, `src/panel-roles.ts`).

**Anti-sharing.** An account holds at most 2 active sessions; signing in on a 3rd device signs out the oldest. This replaces the reference's 2-device lock.

## Word list format

Import a JSON array in Admin → Word manager, by pasting it or choosing a `.json` file. A `const wordsData = [...]` JS file also works. See [docs/words.example.json](docs/words.example.json):

```json
[
  {
    "masterId": 1,
    "word": "ABATE",
    "pos": "verb",
    "meaningBn": "হ্রাস পাওয়া; কমে যাওয়া",
    "meaningEn": "to become less intense or widespread",
    "syn": "subside, diminish, wane",
    "ant": "intensify, increase",
    "sentence": "The storm abated by morning."
  }
]
```

- Only `word` is required. Without `masterId`, cards are numbered in the order given.
- `syn` and `ant` can be a comma-separated string or an array. The first entry is the quiz answer.
- Re-importing a card number updates that card.
- `snake_case` names (`meaning_bn`, `master_id`) are accepted too.

## Run it locally

You need Node 20+ and a PostgreSQL database. Local development uses a PostgreSQL database named `gre_dev` (here: Docker, port 5433).

```bash
cd gre_backend && npm install && npm run develop     # http://localhost:1337
```

```bash
cd gre_frontend && npm install && npm run dev        # http://localhost:3000
```

**Backend `.env`.** Copy `gre_backend/.env.example` and fill in:

- fresh secrets (`openssl rand -base64 32` for each)
- the `DATABASE_*` values
- `INTERNAL_API_SECRET`
- `ADMIN_EMAILS`: your email, so your account becomes Admin

**Frontend `.env.local`:**

```env
API_URL=http://localhost:1337
INTERNAL_API_SECRET=<same value as the backend>
# NEXT_PUBLIC_GOOGLE_AUTH=1   # only once Google credentials are set on the backend
```

**What the first boot creates.** Strapi creates the Student and Admin roles and every permission the app needs (see `gre_backend/src/index.ts`). Nothing has to be set up by hand in the Strapi admin panel.

**Your first admin.** Sign up with an address listed in `ADMIN_EMAILS`. Your account becomes Owner on its first visit to the workspace, once the address is proven: signed in with Google, or confirmed by email while `EMAIL_VERIFICATION_ENABLED=true`.

**Email in development.** With no `EMAIL_API_KEY`, account emails (with their links) are printed in the backend terminal.

Further setup: [Google sign-in](docs/google-signin.md), [email verification](docs/email-go-live.md).

## Layout

```
gre_backend/
  src/api/study/        student + admin API (/api/study/*)
  src/api/word/         Word content type
  src/api/quiz-session/ timed quiz sessions (scored server-side)
  src/api/payment/      payments, approval service, signup, change password
  src/utils/            pricing, study rules, word cache + validation
  src/index.ts          boot: roles, permission grants, indexes
gre_frontend/
  src/app/(ws)/         signed-in workspace: study, quiz, vault, history, admin
  src/components/study/ workspace UI
  src/app/api/          auth routes + an allow-listed proxy to Strapi
```

The browser never sees the JWT. It lives in an httpOnly cookie, and `/api/proxy/*` forwards only the allow-listed routes.
