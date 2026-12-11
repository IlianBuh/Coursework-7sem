import type { Clock, NewSession, PasswordHasher, TokenCodec } from '../../platform/credentials.js';
import { newSession } from '../../platform/credentials.js';
import { authRequired, validationFailed } from '../../platform/errors.js';
import type { User } from '../../platform/openapi.generated.js';
import type { Principal } from '../../platform/session.js';

export interface PasswordState {
  passwordHash: string;
  version: number;
}

export interface ProfileStore {
  updateName(userId: number, name: string): Promise<User | null>;
  getPasswordState(userId: number): Promise<PasswordState | null>;
  rotatePasswordAndSessions(
    principal: Principal,
    version: number,
    passwordHash: string,
    now: Date,
    session: NewSession,
  ): Promise<'rotated' | 'stale' | 'revoked'>;
}

export class ProfileService {
  constructor(
    private readonly store: ProfileStore,
    private readonly hasher: PasswordHasher,
    private readonly tokens: TokenCodec,
    private readonly clock: Clock,
  ) {}

  async updateName(principal: Principal, name: string): Promise<User> {
    const user = await this.store.updateName(principal.userId, name);
    if (!user) throw authRequired();
    return user;
  }

  async changePassword(principal: Principal, oldPassword: string, newPassword: string): Promise<string> {
    const state = await this.store.getPasswordState(principal.userId);
    if (!state) throw authRequired();
    if (!await this.hasher.verify(oldPassword, state.passwordHash)) {
      throw validationFailed([{ path: 'currentPassword', message: 'Неверный текущий пароль' }]);
    }
    if (oldPassword === newPassword) {
      throw validationFailed([{ path: 'newPassword', message: 'Новый пароль должен отличаться от текущего' }]);
    }

    const passwordHash = await this.hasher.hash(newPassword);
    const session = newSession(this.clock);
    const token = this.tokens.sign({ userId: principal.userId, sessionId: session.id }, session);
    const result = await this.store.rotatePasswordAndSessions(principal, state.version, passwordHash, this.clock.now(), session);
    if (result !== 'rotated') throw authRequired();
    return token;
  }
}
