/**
 * The Google provider's configuration, as code.
 *
 * Strapi keeps provider settings in core_store under the `grant` key — rows
 * an admin edits by hand in the panel. That is the same problem `auth-emails`
 * describes: the client secret and, more importantly, the URL the browser is
 * sent to after Google would be untracked database state, identical in
 * staging and production until somebody remembers to change one. This writes
 * them from the environment on every boot instead.
 *
 * The provider stays disabled unless both GOOGLE_CLIENT_ID and
 * GOOGLE_CLIENT_SECRET are set, so an environment that has not been given
 * credentials simply has no Google button rather than a button that fails at
 * Google with an unreadable error.
 *
 * Two URLs are involved and they are easy to confuse:
 *
 *   redirect_uri  ${PUBLIC_URL}/api/connect/google/callback
 *                 Google's own. Built by the plugin from server.absoluteUrl,
 *                 never by us, and it is the one that must be registered in
 *                 the Google Cloud console. PUBLIC_URL therefore has to be
 *                 set correctly or Google refuses the request outright.
 *
 *   callback      ${FRONTEND_URL}/api/auth/google/callback
 *                 Ours. Where Strapi sends the browser once the code has been
 *                 exchanged. Strapi's default points this at its own JSON
 *                 endpoint, which would leave the user looking at
 *                 `{"jwt":"...","user":{...}}` with the token in their
 *                 address bar. Pointing it at a route of ours is what lets
 *                 the token be read server-side and put in an httpOnly
 *                 cookie, the same cookie a password login produces.
 *
 * Two scopes are requested, `email` and `profile`, and `profile` is there
 * for exactly one field: the person's name. Stock Strapi asks for `email`
 * alone and derives a username from the address, so somebody who signed in
 * as `kazi.mashry01@gmail.com` was called `kazi.mashry01` everywhere in the
 * app. `overrideGoogleProfile` below reads `name` and nothing else; the
 * picture and Google id that come back in the same response are dropped, so
 * the privacy policy's claim that we hold a username and an email address
 * stays true.
 *
 * Both scopes must also be listed under Data Access in the Google console.
 */

/** The field the OAuth middleware actually reads is `callback`, not `callbackUrl`. */
const PROVIDER = 'google';

export function googleConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim()
  );
}

function frontendUrl(): string {
  return (process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/+$/, '');
}

export async function syncGoogleProvider(strapi: any) {
  const store = strapi.store({
    type: 'plugin',
    name: 'users-permissions',
    key: 'grant',
  });

  const grant = (await store.get()) ?? {};
  const enabled = googleConfigured();
  const callback = `${frontendUrl()}/api/auth/google/callback`;

  grant[PROVIDER] = {
    ...(grant[PROVIDER] ?? {}),
    enabled,
    icon: 'google',
    key: process.env.GOOGLE_CLIENT_ID?.trim() ?? '',
    secret: process.env.GOOGLE_CLIENT_SECRET?.trim() ?? '',
    // `callback` is what utils/oauth-connect reads. `callbackUrl` is what the
    // provider registry writes and the admin panel displays. Keeping both in
    // step means the panel cannot show one destination while the flow uses
    // another.
    callback,
    callbackUrl: callback,
    // `profile` is what makes Google return a name. See the header.
    scope: ['email', 'profile'],
  };

  await store.set({ value: grant });

  if (!enabled) {
    strapi.log.info(
      '[bootstrap] Google sign-in off — set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to enable it'
    );
    return;
  }

  strapi.log.info(`[bootstrap] Google sign-in on — browser returns to ${callback}`);

  // Google compares the redirect_uri byte for byte against its registered
  // list. If PUBLIC_URL is unset the plugin builds it from 0.0.0.0:1337 and
  // every attempt dies at Google's end with redirect_uri_mismatch, which is
  // worth saying here rather than leaving in a browser error page.
  const absolute = strapi.config.get('server.absoluteUrl');

  if (!absolute || !/^https?:\/\//.test(absolute) || absolute.includes('0.0.0.0')) {
    strapi.log.error(
      `[bootstrap] Google sign-in is on but server.absoluteUrl is "${absolute}" — ` +
        'set PUBLIC_URL to this backend\'s public origin, or Google will reject ' +
        'every sign-in with redirect_uri_mismatch'
    );
  } else {
    strapi.log.info(
      `[bootstrap] register this redirect URI with Google: ${absolute}/api/connect/${PROVIDER}/callback`
    );
  }
}

/**
 * Third-party signups get the same standing a free signup gets.
 *
 * The plugin's `providers.connect` creates the row itself with a fixed shape:
 * the default role, `confirmed: true`, and nothing else. Two fields this app
 * depends on are therefore missing, and both fail in a way that looks like a
 * different bug:
 *
 *   approvalStatus  The login route refuses anything that is not 'approved',
 *                   so a brand-new Google user would be told their account is
 *                   awaiting admin approval — forever, since nothing would
 *                   ever approve it. `register-free` auto-approves, and this
 *                   matches it: signing up is open, paying is what gates
 *                   access.
 *
 *   role            `advanced.default_role` is Authenticated, which holds no
 *                   permissions in this app. The user would log in happily
 *                   and then get 403 from every practice route. Setting it
 *                   here rather than changing default_role keeps the blast
 *                   radius to third-party signups: /auth/local/register, used
 *                   by the admin-approval path, is left exactly as it is.
 *
 * Local accounts are left alone — `register-free` already sets both, and this
 * must not become a second place that decides what a password signup looks
 * like.
 */
export function subscribeProviderUserDefaults(strapi: any) {
  strapi.db.lifecycles.subscribe({
    models: ['plugin::users-permissions.user'],

    async beforeCreate(event: any) {
      const data = event.params?.data;
      if (!data) return;

      const provider = data.provider;
      if (!provider || provider === 'local') return;

      if (!data.approvalStatus) {
        data.approvalStatus = 'approved';
      }

      const student = await strapi.db
        .query('plugin::users-permissions.role')
        .findOne({ where: { type: 'student' }, select: ['id'] });

      if (student) {
        data.role = student.id;
      } else {
        // Better a user with the wrong role than a failed signup, but say so:
        // every practice call they make will 403 until someone fixes it.
        strapi.log.error(
          `[${provider}] no "student" role found — new user keeps the default role and will have no permissions`
        );
      }

      strapi.log.info(`[${provider}] new account via provider, approved and given the student role`);
    },
  });
}

/**
 * Ask Google who the person is, not just what their address is.
 *
 * The plugin's built-in Google provider calls oauth2.googleapis.com/tokeninfo,
 * which answers with an address and nothing else, and builds a username from
 * it: `username: body.email.split('@')[0]`. That is why a Google signup showed
 * in the header as `kazi.mashry01` rather than a name. It was never a bug in
 * this app's code; it is what the stock provider returns.
 *
 * The registry exposes `add()`, so the provider is replaced rather than
 * patched. `providers.connect` prefers `profile.username` when there is one
 * and only falls back to the address, so returning the real name here is all
 * that is needed. `findValidUsername` keeps the name if it is free and appends
 * four random digits if not, so two students called Shafiul Islam both get a
 * readable name instead of a failed signup.
 *
 * Two things are checked that the stock provider does not check:
 *
 *   - `email_verified`. Google does not hand out unverified addresses for its
 *     own accounts, but Workspace domains can, and an unverified address is
 *     exactly where "whoever holds this address" stops being safe. Refused.
 *   - a rejected userinfo call, so a revoked or expired token becomes a clean
 *     error instead of an account created with an empty name.
 *
 * Existing Google accounts keep the username they were created with, because
 * `connect` returns an existing row untouched. Rename those by hand in the
 * admin panel; there should be very few.
 */
const USERINFO_ENDPOINT = 'https://www.googleapis.com/oauth2/v3/userinfo';

export function overrideGoogleProfile(strapi: any) {
  const registry = strapi.plugin('users-permissions').service('providers-registry');
  const stock = registry.get(PROVIDER) ?? {};

  registry.add(PROVIDER, {
    ...stock,
    async authCallback({ accessToken }: { accessToken: string }) {
      const res = await fetch(USERINFO_ENDPOINT, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      if (!res.ok) {
        throw new Error(`Google refused the profile request (${res.status})`);
      }

      const profile: any = await res.json();

      const email =
        typeof profile?.email === 'string' ? profile.email.trim().toLowerCase() : '';

      if (!email) {
        throw new Error('Google returned no email address.');
      }

      if (profile.email_verified === false) {
        throw new Error('The email address on that Google account is not verified.');
      }

      const name = typeof profile?.name === 'string' ? profile.name.trim() : '';

      // Only these two fields leave this function.
      return { username: name || email.split('@')[0], email };
    },
  });

  strapi.log.info('[bootstrap] Google profile reads the account name, not just the address');
}
