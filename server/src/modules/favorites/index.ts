import { Router } from 'express';
import { parseId } from '../../platform/contracts.js';
import type { Database } from '../../platform/database.js';
import { AppError } from '../../platform/errors.js';
import type { RecipeSummary } from '../../platform/openapi.generated.js';
import { requirePrincipal, type SessionAccess } from '../../platform/session.js';
import { presentSummary, recipeColumns, recipeJoins, type RecipeRow } from '../recipe-projection.js';

export interface FavoriteRepository {
  list(userId: number): Promise<RecipeSummary[]>;
  save(userId: number, recipeId: number): Promise<boolean>;
  remove(userId: number, recipeId: number): Promise<void>;
}

export class FavoriteService {
  constructor(private readonly favorites: FavoriteRepository) {}

  list(userId: number) {
    return this.favorites.list(userId);
  }

  async save(userId: number, recipeId: number) {
    if (!await this.favorites.save(userId, recipeId)) throw new AppError(404, 'NOT_FOUND', 'Рецепт не найден');
  }

  remove(userId: number, recipeId: number) {
    return this.favorites.remove(userId, recipeId);
  }
}

export class PostgresFavorites implements FavoriteRepository {
  constructor(private readonly db: Database) {}

  async list(userId: number) {
    const { rows } = await this.db.query<RecipeRow>(`
      SELECT ${recipeColumns} FROM favorites f JOIN recipes r ON r.id = f.recipe_id ${recipeJoins}
      WHERE f.user_id = $1 ORDER BY f.created_at DESC, f.recipe_id DESC`, [userId]);
    return rows.map(row => presentSummary(row, userId));
  }

  save(userId: number, recipeId: number) {
    return this.db.transaction(async db => {
      const recipe = await db.query('SELECT id FROM recipes WHERE id = $1 FOR KEY SHARE', [recipeId]);
      if (recipe.rows.length === 0) return false;
      await db.query(`
        INSERT INTO favorites (user_id, recipe_id) VALUES ($1, $2)
        ON CONFLICT (user_id, recipe_id) DO NOTHING`, [userId, recipeId]);
      return true;
    });
  }

  async remove(userId: number, recipeId: number) {
    await this.db.query('DELETE FROM favorites WHERE user_id = $1 AND recipe_id = $2', [userId, recipeId]);
  }
}

export function favoritesRouter(db: Database, sessions: SessionAccess): Router {
  const router = Router();
  const service = new FavoriteService(new PostgresFavorites(db));
  router.get('/favorites', sessions.required, async (req, res) => {
    res.json({ items: await service.list(requirePrincipal(req).userId) });
  });
  router.put('/favorites/:recipeId', sessions.required, async (req, res) => {
    await service.save(requirePrincipal(req).userId, parseId(req.params.recipeId, 'recipeId'));
    res.json({ ok: true });
  });
  router.delete('/favorites/:recipeId', sessions.required, async (req, res) => {
    await service.remove(requirePrincipal(req).userId, parseId(req.params.recipeId, 'recipeId'));
    res.status(204).end();
  });
  return router;
}
