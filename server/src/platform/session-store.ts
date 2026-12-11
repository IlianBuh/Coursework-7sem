import type { NewSession } from './credentials.js';
import type { SqlExecutor } from './database.js';

export async function insertSession(db: SqlExecutor, userId: number, session: NewSession): Promise<void> {
  await db.query(
    'INSERT INTO auth_sessions (id, user_id, created_at, expires_at) VALUES ($1, $2, $3, $4)',
    [session.id, userId, session.createdAt, session.expiresAt],
  );
}
