import { Router } from 'express';
import { parseId, parseSearch, type RecipeSearch } from '../../platform/contracts.js';
import type { Database } from '../../platform/database.js';
import { AppError } from '../../platform/errors.js';
import type { Category, RecipeDetail, RecipePage, RecipeSummary } from '../../platform/openapi.generated.js';
import { requirePrincipal, type SessionAccess } from '../../platform/session.js';
import { presentSummary, readRecipe, recipeColumns, recipeJoins, type RecipeRow } from '../recipe-projection.js';

export interface RecipeReadRepository {
  list(criteria: RecipeSearch, viewerId: number | null): Promise<RecipePage>;
  get(id: number, viewerId: number | null): Promise<RecipeDetail | null>;
  listMine(userId: number): Promise<RecipeSummary[]>;
  listCategories(): Promise<Category[]>;
}

export class CatalogService {
  constructor(private readonly recipes: RecipeReadRepository) {}

  list(criteria: RecipeSearch, viewerId: number | null) {
    return this.recipes.list(criteria, viewerId);
  }

  async get(id: number, viewerId: number | null) {
    const recipe = await this.recipes.get(id, viewerId);
    if (!recipe) throw new AppError(404, 'NOT_FOUND', 'Рецепт не найден');
    return recipe;
  }

  listMine(userId: number) {
    return this.recipes.listMine(userId);
  }

  listCategories() {
    return this.recipes.listCategories();
  }
}

type PageRow = (RecipeRow & { total: number }) | { id: null; total: number };
const columns = { created_at: 'created_at', title: 'title', cooking_time: 'cooking_time' } as const;

export class PostgresRecipeReader implements RecipeReadRepository {
  constructor(private readonly db: Database) {}

  async list(criteria: RecipeSearch, viewerId: number | null): Promise<RecipePage> {
    const values: unknown[] = [viewerId];
    const pick = (value: unknown) => '$' + values.push(value);
    const conditions: string[] = [];
    if (criteria.q) {
      const like = pick('%' + criteria.q.replace(/[!%_]/g, '!$&') + '%');
      conditions.push(`(r.title ILIKE ${like} ESCAPE '!' OR EXISTS (
        SELECT 1 FROM recipe_ingredients ri JOIN ingredients i ON i.id = ri.ingredient_id
        WHERE ri.recipe_id = r.id AND i.name ILIKE ${like} ESCAPE '!'
      ))`);
    }
    if (criteria.ingredients.length) {
      const names = pick(criteria.ingredients);
      conditions.push(`NOT EXISTS (
        SELECT 1 FROM unnest(${names}::text[]) desired(name)
        WHERE NOT EXISTS (
          SELECT 1 FROM recipe_ingredients ri JOIN ingredients i ON i.id = ri.ingredient_id
          WHERE ri.recipe_id = r.id AND i.name = desired.name
        )
      )`);
    }
    if (criteria.category !== undefined) conditions.push(`r.category_id = ${pick(criteria.category)}`);
    if (criteria.maxTime !== undefined) conditions.push(`r.cooking_time <= ${pick(criteria.maxTime)}`);
    const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
    const sort = columns[criteria.sort];
    const order = criteria.order === 'asc' ? 'ASC' : 'DESC';
    const limit = pick(criteria.limit);
    const offset = pick((BigInt(criteria.page - 1) * BigInt(criteria.limit)).toString());
    const { rows } = await this.db.query<PageRow>(`
      WITH matched AS (
        SELECT r.id, r.title, r.created_at, r.cooking_time FROM recipes r ${where}
      ), numbered AS (
        SELECT id FROM matched ORDER BY ${sort} ${order}, id DESC LIMIT ${limit} OFFSET ${offset}::bigint
      )
      SELECT display.*, tally.total
      FROM (SELECT count(*)::integer AS total FROM matched) tally
      LEFT JOIN (
        SELECT ${recipeColumns} FROM numbered n JOIN recipes r ON r.id = n.id ${recipeJoins}
      ) display ON TRUE
      ORDER BY display.${sort} ${order}, display.id DESC`, values);
    const items = rows.filter((row): row is RecipeRow & { total: number } => row.id !== null)
      .map(row => presentSummary(row, viewerId));
    return { items, total: rows[0]?.total ?? 0, page: criteria.page };
  }

  get(id: number, viewerId: number | null) {
    return readRecipe(this.db, id, viewerId);
  }

  async listMine(userId: number) {
    const { rows } = await this.db.query<RecipeRow>(`
      SELECT ${recipeColumns} FROM recipes r ${recipeJoins}
      WHERE r.user_id = $1 ORDER BY r.created_at DESC, r.id DESC`, [userId]);
    return rows.map(row => presentSummary(row, userId));
  }

  async listCategories() {
    const { rows } = await this.db.query<Category>('SELECT id, name FROM categories ORDER BY id');
    return rows;
  }
}

export function catalogRouter(db: Database, sessions: SessionAccess): Router {
  const router = Router();
  const service = new CatalogService(new PostgresRecipeReader(db));
  router.get('/categories', async (_, res) => {
    res.json({ items: await service.listCategories() });
  });
  router.get('/recipes/mine', sessions.required, async (req, res) => {
    res.json({ items: await service.listMine(requirePrincipal(req).userId) });
  });
  router.get('/recipes', sessions.optional, async (req, res) => {
    res.json(await service.list(parseSearch(req.query), req.session?.userId ?? null));
  });
  router.get('/recipes/:id', sessions.optional, async (req, res) => {
    res.json({ recipe: await service.get(parseId(req.params.id, 'id'), req.session?.userId ?? null) });
  });
  return router;
}
