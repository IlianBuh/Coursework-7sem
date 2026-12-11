import type { NewSession } from '../../platform/credentials.js';
import type { Database } from '../../platform/database.js';
import type { User } from '../../platform/openapi.generated.js';
import type { Principal } from '../../platform/session.js';
import { insertSession } from '../../platform/session-store.js';
import type { AuthStore, Credentials } from './service.js';

export class PgAuthStore implements AuthStore {
  constructor(private readonly db: Database) {}

  async findUserById(userId: number): Promise<User | null> {
    const { rows } = await this.db.query<User>('SELECT id, name, email FROM users WHERE id = $1', [userId]);
    return rows[0] ?? null;
  }

  async findCredentialsByEmail(email: string): Promise<Credentials | null> {
    const { rows } = await this.db.query<Credentials>(
      'SELECT id AS "userId", password_hash AS "passwordHash", credential_version AS version FROM users WHERE email = $1',
      [email],
    );
    return rows[0] ?? null;
  }

  registerWithSession(input: { name: string; email: string; passwordHash: string }, session: NewSession): Promise<User | null> {
    return this.db.transaction(async db => {
      const { rows } = await db.query<User>(
        `INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3)
         ON CONFLICT (email) DO NOTHING RETURNING id, name, email`,
        [input.name, input.email, input.passwordHash],
      );
      const user = rows[0];
      if (!user) return null;
      await insertSession(db, user.id, session);
      return user;
    });
  }

  createSessionIfCredentialsCurrent(userId: number, version: number, session: NewSession): Promise<User | null> {
    return this.db.transaction(async db => {
      const { rows } = await db.query<User>(
        'SELECT id, name, email FROM users WHERE id = $1 AND credential_version = $2 FOR UPDATE',
        [userId, version],
      );
      const user = rows[0];
      if (!user) return null;
      await insertSession(db, user.id, session);
      return user;
    });
  }

  async findActiveSession(userId: number, sessionId: string, now: Date): Promise<boolean> {
    const { rows } = await this.db.query(
      'SELECT 1 FROM auth_sessions WHERE user_id = $1 AND id = $2 AND revoked_at IS NULL AND expires_at > $3',
      [userId, sessionId, now],
    );
    return rows.length === 1;
  }

  async revokeSession(principal: Principal, now: Date): Promise<void> {
    await this.db.query(
      'UPDATE auth_sessions SET revoked_at = $3 WHERE user_id = $1 AND id = $2 AND revoked_at IS NULL',
      [principal.userId, principal.sessionId, now],
    );
  }
}
