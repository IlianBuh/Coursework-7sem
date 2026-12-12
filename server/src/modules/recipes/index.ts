import { Router } from 'express';
import { parseId, validationFailed } from '../../platform/contracts.js';
import type { Database, SqlExecutor } from '../../platform/database.js';
import { AppError } from '../../platform/errors.js';
import type { RecipeDetail, RecipeInput } from '../../platform/openapi.generated.js';
import { requirePrincipal, type SessionAccess } from '../../platform/session.js';
import { readRecipe } from '../recipe-projection.js';
import { parseRecipeRequest, recipeBody, type RecipePhoto } from './photo.js';

export interface RecipeWriteRepository {
  categoryExists(id: number): Promise<boolean>;
  lockOwner(id: number): Promise<number | null>;
  create(userId: number, input: RecipeInput, photo?: RecipePhoto): Promise<RecipeDetail>;
  replace(id: number, userId: number, input: RecipeInput, photo?: RecipePhoto): Promise<RecipeDetail>;
  delete(id: number): Promise<void>;
}

export interface RecipeWriteTransaction {
  run<T>(work: (repo: RecipeWriteRepository) => Promise<T>): Promise<T>;
}

export class RecipeWriter {
  constructor(private readonly tx: RecipeWriteTransaction) {}

  create(userId: number, input: RecipeInput, photo?: RecipePhoto) {
    return this.tx.run(async repo => {
      await this.checkCategory(repo, input.categoryId);
      return repo.create(userId, input, photo);
    });
  }

  replace(id: number, userId: number, input: RecipeInput, photo?: RecipePhoto) {
    return this.tx.run(async repo => {
      const owner = await repo.lockOwner(id);
      if (owner === null) throw new AppError(404, 'NOT_FOUND', 'Рецепт не найден');
      this.checkOwner(owner, userId);
      await this.checkCategory(repo, input.categoryId);
      return repo.replace(id, userId, input, photo);
    });
  }

  delete(id: number, userId: number) {
    return this.tx.run(async repo => {
      const owner = await repo.lockOwner(id);
      if (owner === null) return;
      this.checkOwner(owner, userId);
      await repo.delete(id);
    });
  }

  private checkOwner(owner: number, userId: number) {
    if (owner !== userId) throw new AppError(403, 'FORBIDDEN', 'Изменять или удалять рецепт может только автор');
  }

  private async checkCategory(repo: RecipeWriteRepository, id: number) {
    if (!await repo.categoryExists(id)) validationFailed([{ path: 'categoryId', message: 'Категория не найдена' }]);
  }
}

export class PostgresRecipeWriter implements RecipeWriteRepository {
  constructor(private readonly db: SqlExecutor) {}

  async categoryExists(id: number) {
    const { rows } = await this.db.query('SELECT id FROM categories WHERE id = $1', [id]);
    return rows.length > 0;
  }

  async lockOwner(id: number) {
    const { rows } = await this.db.query<{ user_id: number }>('SELECT user_id FROM recipes WHERE id = $1 FOR UPDATE', [id]);
    return rows[0]?.user_id ?? null;
  }

  async create(userId: number, input: RecipeInput, photo?: RecipePhoto) {
    const { rows } = await this.db.query<{ id: number }>(`
      INSERT INTO recipes (user_id, category_id, title, description, cooking_time, servings)
      VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`, this.recipeValues(userId, input));
    const id = rows[0]!.id;
    await this.addParts(id, input);
    if (photo) await this.savePhoto(id, photo);
    return this.loadSaved(id, userId);
  }

  async replace(id: number, userId: number, input: RecipeInput, photo?: RecipePhoto) {
    await this.db.query(`
      UPDATE recipes SET category_id = $2, title = $3, description = $4, cooking_time = $5,
      servings = $6, image_url = CASE WHEN $7 THEN NULL ELSE image_url END,
      updated_at = clock_timestamp() WHERE id = $1`, [...this.recipeValues(id, input), Boolean(photo || input.removePhoto)]);
    await this.db.query('DELETE FROM recipe_ingredients WHERE recipe_id = $1', [id]);
    await this.db.query('DELETE FROM recipe_steps WHERE recipe_id = $1', [id]);
    await this.addParts(id, input);
    if (photo) await this.savePhoto(id, photo);
    else if (input.removePhoto) await this.db.query('DELETE FROM recipe_photos WHERE recipe_id = $1', [id]);
    await this.db.query(`
      INSERT INTO recipe_notices (user_id, recipe_id, recipe_title)
      SELECT user_id, $1, $2 FROM favorites WHERE recipe_id = $1 AND user_id <> $3
    `, [id, input.title, userId]);
    return this.loadSaved(id, userId);
  }

  async delete(id: number) {
    await this.db.query('DELETE FROM recipes WHERE id = $1', [id]);
  }

  private recipeValues(id: number, input: RecipeInput) {
    return [id, input.categoryId, input.title, input.description ?? null, input.cookingTime, input.servings];
  }

  private async savePhoto(id: number, photo: RecipePhoto) {
    await this.db.query(`
      INSERT INTO recipe_photos (recipe_id, content_type, data) VALUES ($1, $2, $3)
      ON CONFLICT (recipe_id) DO UPDATE SET content_type = EXCLUDED.content_type, data = EXCLUDED.data`,
    [id, photo.contentType, photo.data]);
  }

  private async addParts(id: number, input: RecipeInput) {
    const names = input.ingredients.map(item => item.name);
    const quantities = input.ingredients.map(item => item.quantity);
    await this.db.query(`
      INSERT INTO ingredients (name) SELECT name FROM unnest($1::text[]) requested(name)
      ORDER BY name ON CONFLICT (name) DO NOTHING`, [names]);
    await this.db.query(`
      INSERT INTO recipe_ingredients (recipe_id, ingredient_id, quantity, position)
      SELECT $1, i.id, requested.quantity, requested.position
      FROM unnest($2::text[], $3::text[]) WITH ORDINALITY AS requested(name, quantity, position)
      JOIN ingredients i ON i.name = requested.name`, [id, names, quantities]);
    await this.db.query(`
      INSERT INTO recipe_steps (recipe_id, instruction, position)
      SELECT $1, instruction, position
      FROM unnest($2::text[]) WITH ORDINALITY AS requested(instruction, position)`,
    [id, input.steps.map(step => step.instruction)]);
  }

  private async loadSaved(id: number, userId: number) {
    const result = await readRecipe(this.db, id, userId);
    if (!result) throw new Error('Сохранённый рецепт не найден в транзакции');
    return result;
  }
}

export function recipesRouter(db: Database, sessions: SessionAccess): Router {
  const router = Router();
  const service = new RecipeWriter({ run: work => db.transaction(tx => work(new PostgresRecipeWriter(tx))) });
  router.get('/recipes/:id/photo', async (req, res) => {
    const id = parseId(req.params.id, 'id');
    const { rows } = await db.query<{ content_type: string; data: Buffer }>(
      'SELECT content_type, data FROM recipe_photos WHERE recipe_id = $1', [id],
    );
    const photo = rows[0];
    if (!photo) throw new AppError(404, 'NOT_FOUND', 'Фото не найдено');
    res.set({ 'Content-Type': photo.content_type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' })
      .send(photo.data);
  });
  router.post('/recipes', sessions.required, recipeBody, async (req, res) => {
    const { input, photo } = await parseRecipeRequest(req);
    const recipe = await service.create(requirePrincipal(req).userId, input, photo);
    res.location('/api/v1/recipes/' + recipe.id).status(201).json({ recipe });
  });
  router.put('/recipes/:id', sessions.required, recipeBody, async (req, res) => {
    const id = parseId(req.params.id, 'id');
    const { input, photo } = await parseRecipeRequest(req);
    const recipe = await service.replace(id, requirePrincipal(req).userId, input, photo);
    res.json({ recipe });
  });
  router.delete('/recipes/:id', sessions.required, async (req, res) => {
    await service.delete(parseId(req.params.id, 'id'), requirePrincipal(req).userId);
    res.status(204).end();
  });
  return router;
}
