//middlewares.ts
import type { Core } from '@strapi/strapi';

const config: Core.Config.Middlewares = [
  'strapi::logger',
  'strapi::errors',
  'strapi::security',
  {
    name: 'strapi::cors',
    config: {
      // The frontend's origin(s). Add the production domain(s) through
      // CORS_ORIGINS, comma-separated, when deploying.
      origin: [
        'http://localhost:3000',
        ...String(process.env.CORS_ORIGINS ?? '')
          .split(',')
          .map((o) => o.trim())
          .filter(Boolean),
      ],
      credentials: true,
    },
  },
  {
    name: 'global::session-check',
    config: {},
  },
  'strapi::query',
  'strapi::body',
  // Must sit after strapi::body: the login limiter keys on the submitted
  // identifier so one account cannot be brute-forced from rotating IPs.
  {
    name: 'global::rate-limit',
    config: {},
  },
  'strapi::session',
  {
    name: 'global::session-cap',
    config: {},
  },
  'strapi::favicon',
  'strapi::public',
];

export default config;
