import type { SqlExecutor } from '../platform/database.js';
import type { Ingredient, RecipeDetail, RecipeSummary, Step } from '../platform/openapi.generated.js';

export interface RecipeRow {
  id: number;
  title: string;
  category_id: number;
  category_name: string;
  user_id: number;
  author_name: string;
  cooking_time: number;
  servings: number;
  image_url: string | null;
  created_at: Date;
  favorite: boolean;
}

interface DetailRow extends RecipeRow {
  description: string | null;
  updated_at: Date;
  ingredients: Ingredient[];
  steps: Step[];
}

// All callers bind the current viewer, or null, as the first SQL parameter.
export const recipeColumns = `r.id, r.title, c.id AS category_id, c.name AS category_name,
  r.user_id, u.name AS author_name, r.cooking_time, r.servings,
  CASE WHEN EXISTS (SELECT 1 FROM recipe_photos photo WHERE photo.recipe_id = r.id)
    THEN '/api/v1/recipes/' || r.id || '/photo' ELSE r.image_url END AS image_url,
  r.created_at,
  EXISTS (SELECT 1 FROM favorites member WHERE member.recipe_id = r.id AND member.user_id = $1::integer) AS favorite`;
export const recipeJoins = 'JOIN categories c ON c.id = r.category_id JOIN users u ON u.id = r.user_id';

export function presentSummary(row: RecipeRow, viewerId: number | null): RecipeSummary {
  return {
    id: row.id, title: row.title, category: { id: row.category_id, name: row.category_name },
    author: { id: row.user_id, name: row.author_name }, cookingTime: row.cooking_time,
    servings: row.servings, imageUrl: row.image_url, createdAt: row.created_at.toISOString(),
    ...(viewerId === null ? {} : { isOwner: viewerId === row.user_id, isFavorite: row.favorite }),
  };
}

export async function readRecipe(db: SqlExecutor, id: number, viewerId: number | null): Promise<RecipeDetail | null> {
  const { rows } = await db.query<DetailRow>(`
    SELECT ${recipeColumns}, r.description, r.updated_at,
      COALESCE((
        SELECT jsonb_agg(jsonb_build_object('name', i.name, 'quantity', ri.quantity) ORDER BY ri.position)
        FROM recipe_ingredients ri JOIN ingredients i ON i.id = ri.ingredient_id WHERE ri.recipe_id = r.id
      ), '[]'::jsonb) AS ingredients,
      COALESCE((
        SELECT jsonb_agg(jsonb_build_object('instruction', rs.instruction) ORDER BY rs.position)
        FROM recipe_steps rs WHERE rs.recipe_id = r.id
      ), '[]'::jsonb) AS steps
    FROM recipes r ${recipeJoins} WHERE r.id = $2`, [viewerId, id]);
  const row = rows[0];
  if (!row) return null;
  return { ...presentSummary(row, viewerId), description: row.description, updatedAt: row.updated_at.toISOString(),
    ingredients: row.ingredients, steps: row.steps };
}
