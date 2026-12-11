import type { NewSession } from '../../platform/credentials.js';
import type { Database } from '../../platform/database.js';
import type { User } from '../../platform/openapi.generated.js';
import type { Principal } from '../../platform/session.js';
import { insertSession } from '../../platform/session-store.js';
import type { PasswordState, ProfileStore } from './service.js';

export class PgProfileStore implements ProfileStore {
  constructor(private readonly db: Database) {}

  async updateName(userId: number, name: string): Promise<User | null> {
    const { rows } = await this.db.query<User>(
      'UPDATE users SET name = $2 WHERE id = $1 RETURNING id, name, email',
      [userId, name],
    );
    return rows[0] ?? null;
  }

  async getPasswordState(userId: number): Promise<PasswordState | null> {
    const { rows } = await this.db.query<PasswordState>(
      'SELECT password_hash AS "passwordHash", credential_version AS version FROM users WHERE id = $1',
      [userId],
    );
    return rows[0] ?? null;
  }

  rotatePasswordAndSessions(
    principal: Principal,
    version: number,
    passwordHash: string,
    now: Date,
    session: NewSession,
  ): Promise<'rotated' | 'stale' | 'revoked'> {
    return this.db.transaction(async db => {
      const user = await db.query<{ version: number }>(
        'SELECT credential_version AS version FROM users WHERE id = $1 FOR UPDATE',
        [principal.userId],
      );
      if (!user.rows[0]) return 'revoked';
      const current = await db.query(
        `SELECT 1 FROM auth_sessions
         WHERE user_id = $1 AND id = $2 AND revoked_at IS NULL AND expires_at > $3
         FOR UPDATE`,
        [principal.userId, principal.sessionId, now],
      );
      if (!current.rows.length) return 'revoked';
      if (user.rows[0].version !== version) return 'stale';

      await db.query(
        'UPDATE users SET password_hash = $2, credential_version = credential_version + 1 WHERE id = $1',
        [principal.userId, passwordHash],
      );
      await db.query(
        'UPDATE auth_sessions SET revoked_at = $2 WHERE user_id = $1 AND revoked_at IS NULL',
        [principal.userId, now],
      );
      await insertSession(db, principal.userId, session);
      return 'rotated';
    });
  }
}
