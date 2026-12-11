import type { Request, RequestHandler, Response } from 'express';
import { authRequired } from './errors.js';

export const sessionCookieName = 'vkusnyashka_session';
export const sessionSeconds = 7 * 24 * 60 * 60;

export interface Principal {
  userId: number;
  sessionId: string;
}

export interface SessionVerifier {
  verify(token: string): Promise<Principal | null>;
}

export interface SessionAccess {
  required: RequestHandler;
  optional: RequestHandler;
}

declare global {
  namespace Express {
    interface Request {
      session?: Principal;
    }
  }
}

export function requirePrincipal(req: Request): Principal {
  if (!req.session) throw authRequired();
  return req.session;
}

function cookieValue(header: string | undefined): string | undefined {
  for (const pair of header?.split(';') ?? []) {
    const equals = pair.indexOf('=');
    if (equals < 0 || pair.slice(0, equals).trim() !== sessionCookieName) continue;
    const value = pair.slice(equals + 1).trim();
    return value || undefined;
  }
  return undefined;
}

export function createSessionAccess(verifier: SessionVerifier): SessionAccess {
  function middleware(required: boolean): RequestHandler {
    return async (req, res, next) => {
      res.vary('Cookie');
      const token = cookieValue(req.headers.cookie);
      const principal = token ? await verifier.verify(token) : null;
      if (required || principal) res.set('Cache-Control', 'private, no-store');
      if (!principal && required) throw authRequired();
      if (principal) req.session = principal;
      next();
    };
  }
  return { required: middleware(true), optional: middleware(false) };
}

export class SessionCookies {
  private readonly options;

  constructor(secure: boolean) {
    this.options = { httpOnly: true, sameSite: 'lax' as const, path: '/', secure };
  }

  write(res: Response, token: string): void {
    res.set('Cache-Control', 'private, no-store');
    res.cookie(sessionCookieName, token, { ...this.options, maxAge: sessionSeconds * 1000 });
  }

  clear(res: Response): void {
    res.set('Cache-Control', 'private, no-store');
    res.clearCookie(sessionCookieName, this.options);
  }
}
