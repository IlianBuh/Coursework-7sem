import { Router } from 'express';
import { registrationInput, signInInput } from '../../platform/account-input.js';
import { jsonBody } from '../../platform/http.js';
import { requirePrincipal, type SessionAccess, type SessionCookies } from '../../platform/session.js';
import type { AuthService } from './service.js';

export function authRouter(service: AuthService, sessions: SessionAccess, cookies: SessionCookies): Router {
  const router = Router();

  router.post('/auth/register', jsonBody, async (req, res) => {
    const { user, token } = await service.register(registrationInput(req.body));
    cookies.write(res, token);
    res.status(201).json({ user });
  });

  router.post('/auth/login', jsonBody, async (req, res) => {
    const { user, token } = await service.signIn(signInInput(req.body));
    cookies.write(res, token);
    res.json({ user });
  });

  router.post('/auth/logout', sessions.required, async (req, res) => {
    await service.signOut(requirePrincipal(req));
    cookies.clear(res);
    res.json({ ok: true });
  });

  router.get('/auth/me', sessions.required, async (req, res) => {
    const user = await service.currentUser(requirePrincipal(req));
    res.json({ user });
  });

  return router;
}
