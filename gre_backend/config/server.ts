import type { Core } from '@strapi/strapi';

const config = ({ env }: Core.Config.Shared.ConfigParams): Core.Config.Server => ({
  /**
   * The backend's own public origin. Strapi builds absolute URLs from this —
   * leave it unset and links generated server-side point at 0.0.0.0:1337.
   */
  url: env('PUBLIC_URL', undefined),
  host: env('HOST', '0.0.0.0'),
  port: env.int('PORT', 1337),
  app: {
    keys: env.array('APP_KEYS')!,
  },
  webhooks: {
    populateRelations: env.bool('WEBHOOKS_POPULATE_RELATIONS', false),
  },
});

export default config;
