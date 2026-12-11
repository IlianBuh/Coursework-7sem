import type { Clock, NewSession, PasswordHasher, TokenCodec } from '../../platform/credentials.js';
import { newSession } from '../../platform/credentials.js';
import { AppError, authRequired } from '../../platform/errors.js';
import type { User } from '../../platform/openapi.generated.js';
import type { Principal, SessionVerifier } from '../../platform/session.js';

export interface Credentials {
  userId: number;
  passwordHash: string;
  version: number;
}

export interface AuthStore {
  findUserById(userId: number): Promise<User | null>;
  findCredentialsByEmail(email: string): Promise<Credentials | null>;
  registerWithSession(input: { name: string; email: string; passwordHash: string }, session: NewSession): Promise<User | null>;
  createSessionIfCredentialsCurrent(userId: number, version: number, session: NewSession): Promise<User | null>;
  findActiveSession(userId: number, sessionId: string, now: Date): Promise<boolean>;
  revokeSession(principal: Principal, now: Date): Promise<void>;
}

function invalidCredentials(): AppError {
  return new AppError(401, 'INVALID_CREDENTIALS', 'Неверная почта или пароль');
}

// A bcrypt hash of a fixed dummy value keeps unknown accounts on the same verification path.
const dummyHash = '$2b$12$C6UzMDM.H6dfI/f/IKcEe.9Jv7yhXvJmd8AiWdkIaYYdRF6/pXhPu';

export class AuthService implements SessionVerifier {
  constructor(
    private readonly store: AuthStore,
    private readonly hasher: PasswordHasher,
    private readonly tokens: TokenCodec,
    private readonly clock: Clock,
  ) {}

  async register(input: { name: string; email: string; password: string }) {
    const passwordHash = await this.hasher.hash(input.password);
    const session = newSession(this.clock);
    const user = await this.store.registerWithSession({ name: input.name, email: input.email, passwordHash }, session);
    if (!user) throw new AppError(409, 'EMAIL_CONFLICT', 'Пользователь с такой почтой уже зарегистрирован');
    return { user, token: this.tokens.sign({ userId: user.id, sessionId: session.id }, session) };
  }

  async signIn(input: { email: string; password: string }) {
    if (Buffer.byteLength(input.password, 'utf8') > 72) throw invalidCredentials();
    const credentials = await this.store.findCredentialsByEmail(input.email);
    const matches = await this.hasher.verify(input.password, credentials?.passwordHash ?? dummyHash);
    if (!credentials || !matches) throw invalidCredentials();

    const session = newSession(this.clock);
    const user = await this.store.createSessionIfCredentialsCurrent(credentials.userId, credentials.version, session);
    if (!user) throw invalidCredentials();
    return { user, token: this.tokens.sign({ userId: user.id, sessionId: session.id }, session) };
  }

  async verify(token: string): Promise<Principal | null> {
    const now = this.clock.now();
    const principal = this.tokens.verify(token, now);
    if (!principal || !await this.store.findActiveSession(principal.userId, principal.sessionId, now)) return null;
    return principal;
  }

  async currentUser(principal: Principal): Promise<User> {
    const user = await this.store.findUserById(principal.userId);
    if (!user) throw authRequired();
    return user;
  }

  async signOut(principal: Principal): Promise<void> {
    await this.store.revokeSession(principal, this.clock.now());
  }
}
