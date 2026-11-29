/**
 * Boot-time invariants.
 *
 * Two things live here because neither can be expressed in a schema file:
 *   1. The users-permissions grants that must (and must not) exist. These are
 *      rows in the database, so without this they drift silently and are
 *      invisible to code review.
 *   2. Indexes for the columns every dashboard query filters on. Strapi's
 *      attribute-level "index" flag in schema.json is a no-op — only unique,
 *      primary and relation keys become indexes — so they are created here.
 */

import { syncAuthEmails } from './auth-emails';
import {
  syncGoogleProvider,
  subscribeProviderUserDefaults,
  overrideGoogleProfile,
} from './google-auth';

/** Grants that must exist: role name → route actions. */
const REQUIRED_GRANTS: Record<string, string[]> = {
  /**
   * Google sign-in rides on two plugin routes, and both are reached with no
   * token at all — the user is not logged in yet, by definition. They are
   * permission-gated like any other route, so without these grants the
   * button leads to a 403 that says nothing about what is wrong.
   *
   * `connect`  GET /api/connect/google        starts the round trip
   * `callback` GET /api/auth/google/callback  turns Google's token into ours
   *
   * Both are already granted in this database. They are listed here so a
   * fresh environment does not have to be told twice.
   */
  Public: [
    'plugin::users-permissions.auth.connect',
    'plugin::users-permissions.auth.callback',
    /**
     * The account-email family. A confirmation or reset link is clicked by
     * someone who is NOT logged in — by definition, that is why they need
     * it — so every one of these is reached with no token, and every one is
     * permission-gated like any other route.
     *
     * `emailConfirmation` was missing from production. The mail went out
     * with a perfectly good link, and clicking it answered 403 for every
     * token, from anyone, however fast they clicked. The frontend route
     * relayed that as "invalid or already used", so it read as an expired
     * link and not as what it was. It never showed locally because the dev
     * database had the grant: roles live in the database and were set up by
     * hand per environment, which is exactly what this list exists to stop.
     *
     * The other three already worked in production; they are listed so the
     * family is complete, and granting what exists is a no-op.
     */
    'plugin::users-permissions.auth.emailConfirmation',
    'plugin::users-permissions.auth.sendEmailConfirmation',
    'plugin::users-permissions.auth.forgotPassword',
    'plugin::users-permissions.auth.resetPassword',
  ],
  Student: [
    'api::profile.profile.me',
    'api::study.study.state',
    'api::study.study.words',
    'api::study.study.progress',
    'api::study.study.startQuiz',
    'api::study.study.finishQuiz',
    'api::study.study.submitPayment',
  ],
  Admin: [
    'api::profile.profile.me',
    'api::study.study.state',
    'api::study.study.words',
    'api::study.study.progress',
    'api::study.study.startQuiz',
    'api::study.study.finishQuiz',
    'api::study.study.submitPayment',
    'api::study.admin.users',
    'api::study.admin.extend',
    'api::study.admin.revoke',
    'api::study.admin.signOut',
    'api::study.admin.payments',
    'api::study.admin.approve',
    'api::study.admin.reject',
    'api::study.admin.importWords',
    'api::study.admin.deleteWord',
    'api::study.admin.settings',
  ],
};

/**
 * Grants that must NOT exist.
 *
 * Words, quiz sessions and payments have no public routes; students reach
 * them only through /study/*, which applies the paywall and scores quizzes on
 * the server. If someone ticks a box in the Strapi panel that would expose
 * them directly, the next boot takes it away again.
 */
const FORBIDDEN_GRANTS: Record<string, string[]> = Object.fromEntries(
  ['Student', 'Authenticated', 'Public'].map((role) => [
    role,
    [
      'api::word.word.find',
      'api::word.word.findOne',
      'api::quiz-session.quiz-session.find',
      'api::quiz-session.quiz-session.findOne',
      'api::payment.payment.find',
      'api::payment.payment.findOne',
      'api::study.admin.users',
      'api::study.admin.payments',
      'api::study.admin.approve',
      'api::study.admin.importWords',
      'api::study.admin.settings',
    ],
  ])
);

/** Roles the app relies on. A fresh database has neither. */
const ROLES = [
  { name: 'Student', type: 'student', description: 'Studies words and takes quizzes' },
  { name: 'Admin', type: 'admin', description: 'Runs the admin table' },
];

async function ensureRoles(strapi: any) {
  for (const role of ROLES) {
    const existing = await strapi.db
      .query('plugin::users-permissions.role')
      .findOne({ where: { type: role.type } });
    if (!existing) {
      await strapi.db.query('plugin::users-permissions.role').create({ data: role });
      strapi.log.info(`[bootstrap] created role ${role.name}`);
    }
  }
}

const INDEXES: { name: string; sql: string }[] = [
  {
    name: 'strapi_sessions_session_id_idx',
    sql: 'CREATE INDEX IF NOT EXISTS strapi_sessions_session_id_idx ON strapi_sessions (session_id)',
  },
  {
    name: 'payments_status_submitted_idx',
    sql: 'CREATE INDEX IF NOT EXISTS payments_status_submitted_idx ON payments (approval_status, submitted_at)',
  },
];

async function syncPermissions(strapi: any) {
  const roles = await strapi.db
    .query('plugin::users-permissions.role')
    .findMany({ select: ['id', 'name'] });

  const roleByName = new Map<string, number>(
    roles.map((r: any) => [r.name, r.id])
  );

  for (const [roleName, actions] of Object.entries(REQUIRED_GRANTS)) {
    const roleId = roleByName.get(roleName);
    if (!roleId) {
      strapi.log.warn(`[bootstrap] role "${roleName}" not found — skipping grants`);
      continue;
    }

    for (const action of actions) {
      const existing = await strapi.db
        .query('plugin::users-permissions.permission')
        .findOne({ where: { action, role: roleId } });

      if (!existing) {
        await strapi.db
          .query('plugin::users-permissions.permission')
          .create({ data: { action, role: roleId } });
        strapi.log.info(`[bootstrap] granted ${action} to ${roleName}`);
      }
    }
  }

  for (const [roleName, actions] of Object.entries(FORBIDDEN_GRANTS)) {
    const roleId = roleByName.get(roleName);
    if (!roleId) continue;

    for (const action of actions) {
      const existing = await strapi.db
        .query('plugin::users-permissions.permission')
        .findOne({ where: { action, role: roleId } });

      if (existing && !(REQUIRED_GRANTS[roleName] ?? []).includes(action)) {
        await strapi.db
          .query('plugin::users-permissions.permission')
          .delete({ where: { id: existing.id } });
        strapi.log.warn(
          `[bootstrap] REVOKED ${action} from ${roleName} — this exposes data that must not be public`
        );
      }
    }
  }
}

export default {
  register(/* { strapi } */) {},

  async bootstrap({ strapi }: { strapi: any }) {
    for (const index of INDEXES) {
      try {
        await strapi.db.connection.raw(index.sql);
      } catch (err) {
        strapi.log.error(`[bootstrap] failed to create index ${index.name}:`, err);
      }
    }
    strapi.log.info(`[bootstrap] ensured ${INDEXES.length} indexes`);

    try {
      await ensureRoles(strapi);
    } catch (err) {
      strapi.log.error('[bootstrap] failed to create roles:', err);
    }

    try {
      await syncPermissions(strapi);
      strapi.log.info('[bootstrap] permission matrix synced');
    } catch (err) {
      strapi.log.error('[bootstrap] failed to sync permissions:', err);
    }

    try {
      await syncAuthEmails(strapi);
    } catch (err) {
      strapi.log.error('[bootstrap] failed to sync auth emails:', err);
    }

    try {
      await syncGoogleProvider(strapi);
    } catch (err) {
      strapi.log.error('[bootstrap] failed to sync the Google provider:', err);
    }

    try {
      overrideGoogleProfile(strapi);
    } catch (err) {
      strapi.log.error('[bootstrap] failed to override the Google profile:', err);
    }

    // Subscribed here rather than in register(): signups happen at request
    // time, long after bootstrap, and strapi.db is unambiguously ready.
    try {
      subscribeProviderUserDefaults(strapi);
    } catch (err) {
      strapi.log.error('[bootstrap] failed to subscribe provider user defaults:', err);
    }

  },
};
