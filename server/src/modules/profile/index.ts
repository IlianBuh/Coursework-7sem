import { Router } from 'express';
import { changePasswordInput, profileInput } from '../../platform/account-input.js';
import { jsonBody } from '../../platform/http.js';
import { requirePrincipal, type SessionAccess, type SessionCookies } from '../../platform/session.js';
import type { ProfileService } from './service.js';

export function profileRouter(service: ProfileService, sessions: SessionAccess, cookies: SessionCookies): Router {
  const router = Router();

  router.patch('/profile', sessions.required, jsonBody, async (req, res) => {
    const { name } = profileInput(req.body);
    const user = await service.updateName(requirePrincipal(req), name);
    res.json({ user });
  });

  router.post('/profile/password', sessions.required, jsonBody, async (req, res) => {
    const { currentPassword, newPassword } = changePasswordInput(req.body);
    const token = await service.changePassword(requirePrincipal(req), currentPassword, newPassword);
    cookies.write(res, token);
    res.json({ ok: true });
  });

  return router;
}
