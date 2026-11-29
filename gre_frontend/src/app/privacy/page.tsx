import { PublicHeader } from '@/components/kit/PublicFrame';
import { BRAND_NAME } from '@/lib/brand';

/** Placeholder text — review it, and add a contact address, before going live. */
const SECTIONS = [
  {
    title: 'What we collect',
    items: [
      'Your account: name, email address and, if you use a password, a salted hash of it (never the password itself). With Google sign-in we receive your name and email from Google.',
      'Your study record: which words you have reviewed, mastered or put in your practice pile, daily card counts, quiz scores, study time, your exam date and daily target.',
      'Payments: the package, wallet, the number you sent from and the transaction ID, so an admin can match it against the wallet statement.',
      'Technical data needed to keep you signed in and to limit abuse, such as session records and the IP address of requests.',
    ],
  },
  {
    title: 'What it is used for',
    items: [
      'Running your account and saving your progress across devices.',
      'Verifying payments and activating your pass.',
      'Sending account emails (confirmation and password reset). No marketing email, no tracking scripts, no advertising.',
    ],
  },
  {
    title: 'Who can see it',
    items: [
      'Admins of this site see account details, study totals and payments in order to run it.',
      'Your data is not sold or shared with third parties beyond the hosting and email services needed to run the site.',
    ],
  },
  {
    title: 'On your device',
    items: [
      'Your browser stores your theme, accent and text-size choices, and a copy of unsynced study progress, in local storage.',
      'A session cookie keeps you signed in. It is not readable by scripts on the page.',
    ],
  },
];

export default function PrivacyPage() {
  return (
    <div className="public-page">
      <PublicHeader />
      <main className="mx-auto w-full max-w-3xl px-4 py-10">
        <h1 className="font-display text-3xl font-bold">Privacy policy</h1>
        <p className="mt-3 text-sm text-muted-foreground">How {BRAND_NAME} handles your information.</p>
        {SECTIONS.map((s) => (
          <section key={s.title} className="mt-8">
            <h2 className="text-lg font-semibold">{s.title}</h2>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-muted-foreground">
              {s.items.map((i) => (
                <li key={i}>{i}</li>
              ))}
            </ul>
          </section>
        ))}
      </main>
    </div>
  );
}
