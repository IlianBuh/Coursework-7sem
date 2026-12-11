import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { Principal } from './session.js';
import { sessionSeconds } from './session.js';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bcryptCost = 12;

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(password: string, hash: string): Promise<boolean>;
}

export interface Clock {
  now(): Date;
}

export interface NewSession {
  id: string;
  createdAt: Date;
  expiresAt: Date;
}

export interface TokenCodec {
  sign(principal: Principal, session: NewSession): string;
  verify(token: string, now: Date): Principal | null;
}

export class BcryptPasswordHasher implements PasswordHasher {
  hash(password: string): Promise<string> {
    return bcrypt.hash(password, bcryptCost);
  }

  verify(password: string, hash: string): Promise<boolean> {
    return bcrypt.compare(password, hash);
  }
}

export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}

export function newSession(clock: Clock): NewSession {
  const createdAt = new Date(Math.floor(clock.now().getTime() / 1000) * 1000);
  return {
    id: randomUUID(),
    createdAt,
    expiresAt: new Date(createdAt.getTime() + sessionSeconds * 1000),
  };
}

export class JwtTokenCodec implements TokenCodec {
  constructor(private readonly secret: string) {}

  sign(principal: Principal, session: NewSession): string {
    return jwt.sign({
      sub: String(principal.userId),
      jti: principal.sessionId,
      iat: session.createdAt.getTime() / 1000,
      exp: session.expiresAt.getTime() / 1000,
    }, this.secret, { algorithm: 'HS256' });
  }

  verify(token: string, now: Date): Principal | null {
    try {
      const payload = jwt.verify(token, this.secret, {
        algorithms: ['HS256'],
        clockTimestamp: Math.floor(now.getTime() / 1000),
      });
      if (
        typeof payload === 'string' || typeof payload.sub !== 'string' ||
        !/^[1-9]\d*$/.test(payload.sub) || typeof payload.jti !== 'string' ||
        !uuid.test(payload.jti) || !Number.isInteger(payload.iat) || !Number.isInteger(payload.exp) ||
        payload.exp! - payload.iat! !== sessionSeconds
      ) return null;
      const userId = Number(payload.sub);
      if (!Number.isInteger(userId) || userId > 2147483647) return null;
      return { userId, sessionId: payload.jti };
    } catch (error) {
      if (error instanceof jwt.JsonWebTokenError) return null;
      throw error;
    }
  }
}
