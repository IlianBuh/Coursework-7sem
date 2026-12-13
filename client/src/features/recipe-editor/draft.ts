import type { RecipeDetail, RecipeInput } from '../../api';
import { countCharacters } from '../../ui/forms';
import type { FormErrors } from '../../ui/forms';

type IngredientRow = { key: number; name: string; quantity: string };
type StepRow = { key: number; instruction: string };

export type Draft = {
  title: string;
  categoryId: string;
  cookingTime: string;
  servings: string;
  description: string;
  ingredients: IngredientRow[];
  steps: StepRow[];
};

export function makeDraft(recipe?: RecipeDetail | RecipeInput): Draft {
  return {
    title: recipe?.title ?? '',
    categoryId: recipe ? String('categoryId' in recipe ? recipe.categoryId : recipe.category.id) : '',
    cookingTime: recipe ? String(recipe.cookingTime) : '',
    servings: recipe ? String(recipe.servings) : '2',
    description: recipe?.description ?? '',
    ingredients: recipe?.ingredients.map((row, key) => ({ ...row, key })) ?? [{ key: 0, name: '', quantity: '' }],
    steps: recipe?.steps.map((row, key) => ({ ...row, key })) ?? [{ key: 0, instruction: '' }],
  };
}

function isIntegerInRange(value: string, maximum: number) {
  return /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= maximum;
}

function isInRange(value: string, minimum: number, maximum: number) {
  const length = countCharacters(value);
  return length >= minimum && length <= maximum;
}

export function validateDraft(draft: Draft): { errors: FormErrors; input: RecipeInput } {
  const errors: FormErrors = {};
  const title = draft.title.trim();
  const description = draft.description.trim();
  const names = new Set<string>();

  if (!isInRange(title, 3, 120)) errors.title = 'Введите название от 3 до 120 символов.';
  if (!isIntegerInRange(draft.categoryId, 2147483647)) errors.categoryId = 'Выберите категорию.';
  if (!isIntegerInRange(draft.cookingTime, 1440)) errors.cookingTime = 'Введите целое число от 1 до 1440.';
  if (!isIntegerInRange(draft.servings, 50)) errors.servings = 'Введите целое число от 1 до 50.';
  if (!isInRange(description, 0, 1000)) errors.description = 'Описание должно быть не длиннее 1000 символов.';
  if (draft.ingredients.length < 1 || draft.ingredients.length > 50) {
    errors.ingredients = 'Добавьте от 1 до 50 ингредиентов.';
  }
  if (draft.steps.length < 1 || draft.steps.length > 30) errors.steps = 'Добавьте от 1 до 30 шагов.';

  const ingredients = draft.ingredients.map((row, index) => {
    const name = row.name.trim().replace(/\s+/gu, ' ');
    const quantity = row.quantity.trim();
    const normalized = name.toLowerCase();
    const nameField = `ingredients[${index}].name`;
    if (!isInRange(name, 2, 100)) errors[nameField] = 'Введите название от 2 до 100 символов.';
    else if (names.has(normalized)) errors[nameField] = 'Этот ингредиент уже указан.';
    names.add(normalized);
    if (!isInRange(quantity, 1, 50)) errors[`ingredients[${index}].quantity`] = 'Введите количество до 50 символов.';
    return { name, quantity };
  });

  const steps = draft.steps.map((row, index) => {
    const instruction = row.instruction.trim();
    if (!isInRange(instruction, 3, 1000)) errors[`steps[${index}].instruction`] = 'Опишите шаг от 3 до 1000 символов.';
    return { instruction };
  });

  return {
    errors,
    input: {
      title,
      categoryId: Number(draft.categoryId),
      cookingTime: Number(draft.cookingTime),
      servings: Number(draft.servings),
      ...(description ? { description } : {}),
      ingredients,
      steps,
    },
  };
}
