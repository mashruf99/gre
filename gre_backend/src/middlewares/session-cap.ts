const MAX_CONCURRENT_SESSIONS = 2;

/**
 * The paths that mint a session.
 *
 * This used to be `=== '/api/auth/local'`, which was the only way in. Google
 * sign-in finishes at /api/auth/google/callback and hands back the same
 * `{ jwt, user }` body, so without matching it too a user could hold any
 * number of sessions simply by signing in with Google each time — the cap
 * would quietly apply to one door and not the other.
 *
 * Written as a pattern rather than a list so the next provider is covered on
 * the day it is switched on, not on the day somebody notices.
 */
const SESSION_CREATING_PATH = /^\/api\/auth\/(local|[a-z0-9][a-z0-9-]*\/callback)$/;

export default (config: any, { strapi }: { strapi: any }) => {
  return async (ctx: any, next: any) => {
    await next();

    if (!SESSION_CREATING_PATH.test(ctx.request.path) || ctx.status !== 200) {
      return;
    }

    const userId = ctx.body?.user?.id;
    if (!userId) return;

    try {
      const knex = strapi.db.connection;

      const sessions = await knex('strapi_sessions')
        .where({
          user_id: String(userId),
          origin: 'users-permissions',
          type: 'refresh',
          status: 'active',
        })
        .orderBy('created_at', 'desc');

      if (sessions.length > MAX_CONCURRENT_SESSIONS) {
        const toRevokeIds = sessions.slice(MAX_CONCURRENT_SESSIONS).map((s: any) => s.id);

        await knex('strapi_sessions')
          .whereIn('id', toRevokeIds)
          .update({ status: 'revoked' });

        strapi.log.info(`[session-cap] revoked ${toRevokeIds.length} old session(s) for user ${userId}`);
      }
    } catch (err) {
      strapi.log.error('session-cap middleware error:', err);
    }
  };
};
