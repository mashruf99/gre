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
import { protectStaffAccounts, syncPanelRoles } from './panel-roles';
import {
  syncGoogleProvider,
  subscribeProviderUserDefaults,
  overrideGoogleProfile,
} from './google-auth';

/** What every signed-in staff account needs to open the workspace. */
const STAFF_BASE = [
  'api::profile.profile.me',
  'api::study.study.state',
  'api::study.study.words',
  'api::study.study.progress',
  'api::study.study.favorite',
  'api::study.study.startQuiz',
  'api::study.study.finishQuiz',
  'plugin::users-permissions.auth.logout',
];

/** The Admin role's job. */
const ADMIN_ACTIONS = [
  'api::study.admin.users',
  'api::study.admin.deleteUser',
  'api::study.admin.block',
  'api::study.admin.payments',
  'api::study.admin.approve',
  'api::study.admin.reject',
];

/** Only the Owner: the word list, the wallet number, and passes by hand. */
const OWNER_ACTIONS = [
  'api::study.admin.extend',
  'api::study.admin.revoke',
  'api::study.admin.signOut',
  'api::study.admin.importWords',
  'api::study.admin.deleteWord',
  'api::study.admin.settings',
  'api::study.admin.sales',
  'api::study.admin.log',
  'api::study.admin.words',
];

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
    'api::study.study.favorite',
    'api::study.study.startQuiz',
    'api::study.study.finishQuiz',
    'api::study.study.submitPayment',
    'plugin::users-permissions.auth.logout',
  ],
  /** Payments (approve, reject, history) and deleting student accounts. */
  Admin: [...STAFF_BASE, ...ADMIN_ACTIONS],
  /** Everything Admin has, plus the word list, the wallet number and passes. */
  Owner: [...STAFF_BASE, ...ADMIN_ACTIONS, ...OWNER_ACTIONS],
};

/**
 * Grants that must NOT exist.
 *
 * Words, quiz sessions and payments have no public routes; students reach
 * them only through /study/*, which applies the paywall and scores quizzes on
 * the server. If someone ticks a box in the Strapi panel that would expose
 * them directly, the next boot takes it away again.
 */
const FORBIDDEN_GRANTS: Record<string, string[]> = {
  // The Admin role never gets the Owner's tools, even if ticked in the panel.
  Admin: OWNER_ACTIONS,
  ...Object.fromEntries(
  ['Student', 'Authenticated', 'Public'].map((role) => [
    role,
    [
      /**
       * The plugin's own register route makes accounts with no role this app
       * uses (they 403 everywhere). Sign-up goes through /auth/register-free.
       */
      'plugin::users-permissions.auth.register',
      /**
       * Raw user and role routes: a stray `user.update` grant would let a
       * student write their own accessExpiresAt.
       */
      'plugin::users-permissions.user.find',
      'plugin::users-permissions.user.findOne',
      'plugin::users-permissions.user.create',
      'plugin::users-permissions.user.update',
      'plugin::users-permissions.user.destroy',
      'plugin::users-permissions.user.count',
      'plugin::users-permissions.role.find',
      'plugin::users-permissions.role.findOne',
      'plugin::users-permissions.role.createRole',
      'plugin::users-permissions.role.updateRole',
      'plugin::users-permissions.role.deleteRole',
      // Nothing here stores media.
      'plugin::upload.content-api.find',
      'plugin::upload.content-api.findOne',
      'plugin::upload.content-api.upload',
      'plugin::upload.content-api.destroy',
      'api::word.word.find',
      'api::word.word.findOne',
      'api::quiz-session.quiz-session.find',
      'api::quiz-session.quiz-session.findOne',
      'api::payment.payment.find',
      'api::payment.payment.findOne',
      'api::study.admin.users',
      'api::study.admin.deleteUser',
      'api::study.admin.block',
      'api::study.admin.sales',
      'api::study.admin.log',
      'api::study.admin.words',
      'api::admin-log.admin-log.find',
      'api::admin-log.admin-log.findOne',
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
  ])
  ),
};

/** Roles the app relies on. A fresh database has none of them. */
const ROLES = [
  { name: 'Student', type: 'student', description: 'Studies words and takes quizzes' },
  { name: 'Admin', type: 'admin', description: 'Approves payments, sees payment history, deletes student accounts' },
  { name: 'Owner', type: 'owner', description: 'Everything: users, payments, words, wallet number, sales' },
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
  /**
   * Strapi 5 enforces `unique` in schema.json in the app only (check, then
   * insert), so two requests at once can both pass. These make the database
   * refuse the second one.
   */
  {
    name: 'payments_transaction_id_uq',
    sql: 'CREATE UNIQUE INDEX IF NOT EXISTS payments_transaction_id_uq ON payments (transaction_id)',
  },
  {
    name: 'words_master_id_uq',
    sql: 'CREATE UNIQUE INDEX IF NOT EXISTS words_master_id_uq ON words (master_id)',
  },
  {
    name: 'words_word_uq',
    sql: 'CREATE UNIQUE INDEX IF NOT EXISTS words_word_uq ON words (word)',
  },
  {
    name: 'up_users_email_lower_uq',
    sql: 'CREATE UNIQUE INDEX IF NOT EXISTS up_users_email_lower_uq ON up_users (lower(email))',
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
      await syncPanelRoles(strapi);
      strapi.log.info('[bootstrap] panel role Payment Manager synced');
    } catch (err) {
      strapi.log.error('[bootstrap] failed to sync panel roles:', err);
    }
    protectStaffAccounts(strapi);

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
