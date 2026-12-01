import type { Core } from '@strapi/strapi';

const allowedMediaTypes = [
  'image/*',
  'video/*',
  'audio/*',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.*',
  'text/plain',
  'text/csv',
];

const deniedExecutableTypes = [
  'application/vnd.microsoft.portable-executable',
  'application/x-msdownload',
  'application/x-msdos-program',
  'application/x-executable',
  'application/x-dosexec',
  'application/x-sh',
  'text/x-shellscript',
  'application/x-mach-binary',
];

const config = ({ env }: Core.Config.Shared.ConfigParams): Core.Config.Plugin => ({
  'users-permissions': {
    config: {
      /**
       * The plugin's own auth rate limiter is disabled in favour of
       * global::rate-limit.
       *
       * Its key for /auth/local is `noIdentifier:<path>:<ctx.request.ip>` —
       * /auth/local is on its ROUTES_WITHOUT_IDENTIFIER list, so the account
       * is deliberately left out of the key. Koa only reads X-Forwarded-For
       * when server.proxy is true, and we leave that off because Strapi is
       * publicly reachable and the header would be spoofable. The result
       * behind the Next.js proxy is ONE login bucket for the entire platform:
       * a handful of failed logins locks out every user.
       *
       * global::rate-limit replaces it with a per-account bucket plus a loose
       * per-IP bucket, and only trusts X-Forwarded-For when the request also
       * carries INTERNAL_API_SECRET.
       */
      ratelimit: { enabled: false },
      jwtManagement: 'refresh',
      sessions: {
        accessTokenLifespan: 86400, // 24 hours
        maxSessionLifespan: 86400, // 24 hours
        idleSessionLifespan: 86400, // 24 hours
        /**
         * false: the refresh token comes back in the body, which the Next.js
         * server ignores (it keeps only the JWT, in its own cookie). With true,
         * Strapi sets a `secure` cookie itself, and behind Railway's plain-HTTP
         * hop Koa refuses ("Cannot send secure cookie over unencrypted
         * connection"), so every login would answer 500 in production.
         */
        httpOnly: false,
      },
    },
  },
  upload: {
    config: {
      security: {
        allowedTypes: allowedMediaTypes,
        deniedTypes: deniedExecutableTypes,
      },
    },
  },
  email: {
    config: {
      /**
       * HTTPS, not SMTP.
       *
       * This used to be `nodemailer` aimed at smtp.resend.com:465. Railway
       * allows outbound SMTP only on Pro and above, so below that the mail
       * never left and nothing surfaced an error. Railway recommends an
       * HTTPS email API on every plan; port 443 is never blocked.
       *
       * The provider is a local module in ./providers, not an npm package,
       * so switching away from Resend later means editing one file rather
       * than adopting someone else's. See its header for what to change.
       */
      provider: 'strapi-provider-email-resend-http',
      providerOptions: {
        // Falls back to RESEND_API_KEY so existing deployments keep working
        // through the rename. With neither set, non-production logs the mail
        // (link included) instead of sending, and production refuses.
        apiKey: env('EMAIL_API_KEY', env('RESEND_API_KEY')),
      },
      settings: {
        /**
         * `onboarding@resend.dev` is Resend's shared test sender: it delivers
         * ONLY to the address that owns the Resend account and returns 403 for
         * everyone else. It is the fallback so local development works, not a
         * production value. Set EMAIL_FROM to an address on a domain verified
         * in Resend before any account email is expected to reach a user.
         */
        defaultFrom: env('EMAIL_FROM', 'onboarding@resend.dev'),
        defaultReplyTo: env('EMAIL_REPLY_TO', env('EMAIL_FROM', 'onboarding@resend.dev')),
      },
    },
  },
});

export default config;
