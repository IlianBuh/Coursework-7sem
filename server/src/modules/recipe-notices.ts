import { setTimeout as delay } from 'node:timers/promises';
import { Router } from 'express';
import type { SqlExecutor } from '../platform/database.js';
import type { RecipeNoticeList } from '../platform/openapi.generated.js';
import { requirePrincipal, type SessionAccess } from '../platform/session.js';

async function listNotices(db: SqlExecutor, userId: number): Promise<RecipeNoticeList> {
  const { rows } = await db.query<RecipeNoticeList>(`
    SELECT
      (SELECT count(*)::integer FROM recipe_notices WHERE user_id = $1 AND read_at IS NULL) AS unread,
      COALESCE((
        SELECT json_agg(json_build_object(
          'id', id, 'recipeId', recipe_id, 'title', recipe_title, 'createdAt', created_at, 'read', read_at IS NOT NULL
        ) ORDER BY id DESC)
        FROM (SELECT * FROM recipe_notices WHERE user_id = $1 ORDER BY id DESC LIMIT 50) recent
      ), '[]'::json) AS items`, [userId]);
  return rows[0]!;
}

export function recipeNoticesRouter(db: SqlExecutor, sessions: SessionAccess): Router {
  const router = Router();
  router.get('/notifications', sessions.required, async (req, res) => {
    res.json(await listNotices(db, requirePrincipal(req).userId));
  });
  router.post('/notifications/read', sessions.required, async (req, res) => {
    await db.query('UPDATE recipe_notices SET read_at = now() WHERE user_id = $1 AND read_at IS NULL',
      [requirePrincipal(req).userId]);
    res.status(204).end();
  });
  router.get('/notifications/events', sessions.required, async (req, res) => {
    const { userId, sessionId } = requirePrincipal(req);
    const controller = new AbortController();
    const stop = () => controller.abort();
    res.once('close', stop);
    try {
      let payload = JSON.stringify(await listNotices(db, userId));
      if (controller.signal.aborted) return;
      res.set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'private, no-store, no-transform',
        'X-Accel-Buffering': 'no' });
      res.write('retry: 2000\nevent: notifications\ndata: ' + payload + '\n\n');

      // Reconnect periodically so the regular session middleware also rechecks the cookie.
      for (let tick = 0; tick < 7; tick++) {
        await delay(4000, undefined, { signal: controller.signal });
        const { rows } = await db.query(
          'SELECT 1 FROM auth_sessions WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL AND expires_at > now()',
          [sessionId, userId],
        );
        if (!rows.length) break;
        const next = JSON.stringify(await listNotices(db, userId));
        if (controller.signal.aborted) return;
        if (payload === next) res.write(': heartbeat\n\n');
        else res.write('event: notifications\ndata: ' + next + '\n\n');
        payload = next;
        if (res.writableLength > 128_000) break;
      }
    } catch (error) {
      if (!controller.signal.aborted && !res.headersSent) throw error;
    } finally {
      res.off('close', stop);
      if (res.headersSent && !res.destroyed) res.end();
    }
  });
  return router;
}
