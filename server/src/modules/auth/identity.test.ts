import { describe, expect, it, vi } from 'vitest';
import { changePasswordInput, registrationInput } from '../../platform/account-input.js';
import { JwtTokenCodec, newSession, type Clock, type NewSession, type PasswordHasher } from '../../platform/credentials.js';
import type { User } from '../../platform/openapi.generated.js';
import { sessionSeconds, type Principal } from '../../platform/session.js';
import { ProfileService, type ProfileStore } from '../profile/service.js';
import { AuthService, type AuthStore } from './service.js';

class TestClock implements Clock {
  timestamp = new Date('2026-01-02T03:04:05.000Z');

  now(): Date {
    return this.timestamp;
  }
}

class AccountStore implements AuthStore, ProfileStore {
  user: User = { id: 1, name: 'Маша', email: 'masha@example.test' };
  credentials = { userId: 1, passwordHash: 'hash:current password', version: 1 };
  readonly sessions = new Map<string, { session: NewSession; revoked: boolean }>();
  changeOnLogin = false;
  rejectRotation = false;

  async findUserById(id: number) {
    return id === this.user.id ? this.user : null;
  }

  async findCredentialsByEmail(email: string) {
    return email === this.user.email ? { ...this.credentials } : null;
  }

  async registerWithSession(input: { name: string; email: string; passwordHash: string }, session: NewSession) {
    if (input.email === this.user.email) return null;
    this.user = { id: 1, name: input.name, email: input.email };
    this.credentials.passwordHash = input.passwordHash;
    this.sessions.set(session.id, { session, revoked: false });
    return this.user;
  }

  async createSessionIfCredentialsCurrent(userId: number, version: number, session: NewSession) {
    if (this.changeOnLogin) this.credentials.version++;
    if (userId !== this.user.id || version !== this.credentials.version) return null;
    this.sessions.set(session.id, { session, revoked: false });
    return this.user;
  }

  async findActiveSession(userId: number, id: string, now: Date) {
    const entry = this.sessions.get(id);
    return userId === this.user.id && !!entry && !entry.revoked && entry.session.expiresAt > now;
  }

  async revokeSession(principal: Principal) {
    const entry = this.sessions.get(principal.sessionId);
    if (entry && principal.userId === this.user.id) entry.revoked = true;
  }

  async updateName(userId: number, name: string) {
    if (userId !== this.user.id) return null;
    this.user = { ...this.user, name };
    return this.user;
  }

  async getPasswordState(userId: number) {
    return userId === this.user.id ? { ...this.credentials } : null;
  }

  async rotatePasswordAndSessions(principal: Principal, version: number, hash: string, now: Date, session: NewSession) {
    if (this.rejectRotation || !await this.findActiveSession(principal.userId, principal.sessionId, now)) return 'revoked';
    if (version !== this.credentials.version) return 'stale';
    this.credentials = { ...this.credentials, passwordHash: hash, version: version + 1 };
    for (const entry of this.sessions.values()) entry.revoked = true;
    this.sessions.set(session.id, { session, revoked: false });
    return 'rotated';
  }
}

function fixture() {
  const clock = new TestClock();
  const tokens = new JwtTokenCodec('identity-tests-test-secret-do-not-use');
  const store = new AccountStore();
  const hasher: PasswordHasher = {
    hash: vi.fn(async password => `hash:${password}`),
    verify: vi.fn(async (password, hash) => hash === `hash:${password}`),
  };
  const auth = new AuthService(store, hasher, tokens, clock);
  const profile = new ProfileService(store, hasher, tokens, clock);
  const signIn = () => auth.signIn({ email: store.user.email, password: 'current password' });
  return { auth, profile, store, clock, hasher, signIn, tokens };
}

describe('проверка входных данных аккаунта', () => {
  it('обрезает края имени и почты, сохраняя пароль', () => {
    expect(registrationInput({ name: ' Маша ', email: ' USER@example.test ', password: ' password ' }))
      .toEqual({ name: 'Маша', email: 'user@example.test', password: ' password ' });
  });

  it('различает ошибку структуры и ограничений', () => {
    expect(() => registrationInput({ name: 7, email: 'masha@example.test', password: 'secret12' }))
      .toThrow(expect.objectContaining({ status: 400, fields: [expect.objectContaining({ path: 'name' })] }));
    expect(() => registrationInput({ name: 'Я', email: 'bad email', password: '😀'.repeat(19) }))
      .toThrow(expect.objectContaining({
        status: 422, fields: expect.arrayContaining([expect.objectContaining({ path: 'password' })]),
      }));
    expect(() => changePasswordInput({ currentPassword: 'a', newPassword: 'tiny' }))
      .toThrow(expect.objectContaining({ status: 422, fields: [expect.objectContaining({ path: 'newPassword' })] }));
  });
});

describe('регистрация, вход и отдельные сессии', () => {
  it('возвращает только открытые поля, проверяет JWT и обрабатывает занятую почту', async () => {
    const { auth, store } = fixture();
    const payload = { name: 'Саша', email: 'sasha@example.test', password: 'long password' };
    const result = await auth.register(payload);
    expect(result.user).toEqual({ id: 1, name: payload.name, email: payload.email });
    expect(store.credentials.passwordHash).toBe('hash:long password');
    expect(await auth.verify(result.token)).toMatchObject({ userId: 1 });
    await expect(auth.register(payload)).rejects.toMatchObject({ status: 409, code: 'EMAIL_CONFLICT' });
  });

  it('не различает отсутствующий аккаунт и неверный пароль', async () => {
    const { auth, hasher, store } = fixture();
    const failure = { status: 401, code: 'INVALID_CREDENTIALS', message: 'Неверная почта или пароль' };
    await expect(auth.signIn({ email: 'absent@example.test', password: 'password123' })).rejects.toMatchObject(failure);
    await expect(auth.signIn({ email: store.user.email, password: 'password123' })).rejects.toMatchObject(failure);
    expect(hasher.verify).toHaveBeenCalledTimes(2);
    await expect(auth.signIn({ email: store.user.email, password: 'ы'.repeat(37) })).rejects.toMatchObject(failure);
    expect(hasher.verify).toHaveBeenCalledTimes(2);
  });

  it('теряет действительность после семи суток и отклоняет чужую подпись', async () => {
    const { auth, signIn, clock } = fixture();
    const { token } = await signIn();
    const altered = new JwtTokenCodec('a-separate-signing-secret-for-tests');
    const session = newSession(clock);
    expect(await auth.verify(altered.sign({ userId: 1, sessionId: session.id }, session))).toBeNull();
    clock.timestamp = new Date(clock.timestamp.getTime() + sessionSeconds * 1000);
    expect(await auth.verify(token)).toBeNull();
  });

  it('выход отзывает только переданную сессию', async () => {
    const { auth, signIn } = fixture();
    const first = await signIn();
    const second = await signIn();
    const principal = await auth.verify(first.token);
    expect(principal).not.toBeNull();
    await auth.signOut(principal!);
    expect(await auth.verify(first.token)).toBeNull();
    expect(await auth.verify(second.token)).toMatchObject({ userId: 1 });
  });

  it('вход по снимку со старой версией пароля не создаёт сессию', async () => {
    const { store, signIn } = fixture();
    store.changeOnLogin = true;
    await expect(signIn()).rejects.toMatchObject({ status: 401 });
    expect(store.sessions.size).toBe(0);
  });
});

describe('профиль и ротация сессий', () => {
  it('обновляет имя текущего пользователя', async () => {
    const { profile, auth, signIn } = fixture();
    const { token } = await signIn();
    const principal = (await auth.verify(token))!;
    expect(await profile.updateName(principal, 'Мария')).toEqual({ id: 1, name: 'Мария', email: 'masha@example.test' });
  });

  it('отклоняет старый пароль при несовпадении и повтор того же пароля', async () => {
    const { auth, profile, signIn, store } = fixture();
    const { token } = await signIn();
    const principal = (await auth.verify(token))!;
    await expect(profile.changePassword(principal, 'wrong password', 'replacement')).rejects.toMatchObject({
      status: 422, fields: [expect.objectContaining({ path: 'currentPassword' })],
    });
    await expect(profile.changePassword(principal, 'current password', 'current password')).rejects.toMatchObject({
      status: 422, fields: [expect.objectContaining({ path: 'newPassword' })],
    });
    expect(store.credentials.version).toBe(1);
    expect(await auth.verify(token)).not.toBeNull();
  });

  it('отзывает прежние JWT и выдаёт новый в вызвавший браузер', async () => {
    const { auth, profile, signIn, store } = fixture();
    const first = await signIn();
    const second = await signIn();
    const principal = (await auth.verify(first.token))!;
    const token = await profile.changePassword(principal, 'current password', 'new password');
    expect(await auth.verify(first.token)).toBeNull();
    expect(await auth.verify(second.token)).toBeNull();
    expect(await auth.verify(token)).toMatchObject({ userId: 1 });
    expect(store.credentials.version).toBe(2);
    await expect(signIn()).rejects.toMatchObject({ status: 401 });
    expect((await auth.signIn({ email: store.user.email, password: 'new password' })).user.id).toBe(1);
  });

  it('при отзыве вызывающей сессии не меняет пароль', async () => {
    const { auth, profile, signIn, store } = fixture();
    const { token } = await signIn();
    const principal = (await auth.verify(token))!;
    store.rejectRotation = true;
    await expect(profile.changePassword(principal, 'current password', 'new password')).rejects.toMatchObject({ status: 401 });
    expect(store.credentials.version).toBe(1);
  });
});
