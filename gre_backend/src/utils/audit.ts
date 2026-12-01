/**
 * The admin log: one row per staff action (approve, reject, delete, block,
 * pass changes, imports, settings), from the website or the Strapi panel.
 * Never throws: a failed log write must not undo the action itself.
 */
export async function audit(actor: string, action: string, target?: string | null, details?: Record<string, unknown>) {
  try {
    await strapi.db.query('api::admin-log.admin-log').create({
      data: { actor, action, target: target ?? null, details: details ?? null },
    });
  } catch (err) {
    strapi.log.warn(`[audit] could not record ${action} by ${actor}: ${(err as Error).message}`);
  }
}
