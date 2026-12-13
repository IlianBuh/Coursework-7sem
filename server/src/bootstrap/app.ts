import express, { Router, type Express } from 'express';
import { extname, join } from 'node:path';
import { authRouter } from '../modules/auth/index.js';
import { PgAuthStore } from '../modules/auth/pg-store.js';
import { AuthService } from '../modules/auth/service.js';
import { catalogRouter } from '../modules/catalog/index.js';
import { favoritesRouter } from '../modules/favorites/index.js';
import { productsRouter } from '../modules/products.js';
import { profileRouter } from '../modules/profile/index.js';
import { PgProfileStore } from '../modules/profile/pg-store.js';
import { ProfileService } from '../modules/profile/service.js';
import { recipeNoticesRouter } from '../modules/recipe-notices.js';
import { recipeGenerationRouter } from '../modules/recipe-generation.js';
import { recipesRouter } from '../modules/recipes/index.js';
import { BcryptPasswordHasher, JwtTokenCodec, SystemClock } from '../platform/credentials.js';
import type { Database } from '../platform/database.js';
import { AppError, errorHandler, notFound } from '../platform/errors.js';
import { createSessionAccess, SessionCookies } from '../platform/session.js';

export interface AppOptions {
  db: Database;
  jwtSecret: string;
  cookieSecure: boolean;
  clientDist?: string;
  productTransport?: typeof fetch;
  groqApiKey?: string;
  openRouterApiKey?: string;
  cohereApiKey?: string;
  generationTransport?: typeof fetch;
}

export function createApp({
  db, jwtSecret, cookieSecure, clientDist, productTransport, groqApiKey, openRouterApiKey, cohereApiKey, generationTransport,
}: AppOptions): Express {
  const app = express();
  app.disable('x-powered-by');
  const hasher = new BcryptPasswordHasher();
  const tokens = new JwtTokenCodec(jwtSecret);
  const clock = new SystemClock();
  const auth = new AuthService(new PgAuthStore(db), hasher, tokens, clock);
  const profile = new ProfileService(new PgProfileStore(db), hasher, tokens, clock);
  const sessions = createSessionAccess(auth);
  const cookies = new SessionCookies(cookieSecure);

  const api = Router();
  api.get('/health', async (_req, res) => {
    try {
      await db.query('SELECT 1');
      res.json({ ok: true });
    } catch {
      throw new AppError(503, 'NOT_READY', 'База данных недоступна');
    }
  });
  api.use(authRouter(auth, sessions, cookies));
  api.use(profileRouter(profile, sessions, cookies));
  api.use(catalogRouter(db, sessions));
  api.use(recipeGenerationRouter(db, sessions, { groqApiKey, openRouterApiKey, cohereApiKey }, generationTransport));
  api.use(recipesRouter(db, sessions));
  api.use(favoritesRouter(db, sessions));
  api.use(productsRouter(sessions, productTransport));
  api.use(recipeNoticesRouter(db, sessions));
  app.use('/api/v1', api);
  app.use('/api', () => { throw notFound(); });

  if (clientDist) {
    app.use(express.static(clientDist, { index: false }));
    app.get('/{*path}', (req, res, next) => {
      if (extname(req.path) || !req.accepts('html')) {
        next();
        return;
      }
      res.sendFile(join(clientDist, 'index.html'), error => {
        if (error) next(new AppError(500, 'INTERNAL_ERROR', 'Сборка интерфейса недоступна'));
      });
    });
  }

  app.use(() => { throw notFound(); });
  app.use(errorHandler);
  return app;
}
