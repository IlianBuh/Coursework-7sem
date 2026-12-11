import { AppError } from './errors.js';
import type { CatalogCriteria, FieldError, RecipeInput } from './openapi.generated.js';

const intMax = 2147483647;
const sortFields = ['created_at', 'title', 'cooking_time'] as const;
const sortOrders = ['asc', 'desc'] as const;

export function invalidRequest(fields: FieldError[]): never {
  throw new AppError(400, 'INVALID_REQUEST', 'Неверный формат запроса', fields);
}

export function validationFailed(fields: FieldError[]): never {
  throw new AppError(422, 'VALIDATION_FAILED', 'Проверьте введённые данные', fields);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const isString = (value: unknown) => typeof value === 'string';
const isInteger = (value: unknown) => typeof value === 'number' && Number.isInteger(value);

function integerFormat(raw: unknown, path: string, issues: FieldError[]): number | undefined {
  if (typeof raw === 'string' && /^-?\d+$/.test(raw)) return Number(raw);
  issues.push({ path, message: 'Укажите целое число' });
}

function range(value: number, min: number, max: number, path: string, issues: FieldError[]) {
  if (value < min || value > max) issues.push({ path, message: `Укажите число от ${min} до ${max}` });
}

export function parseId(raw: unknown, path: string): number {
  const issues: FieldError[] = [];
  const value = integerFormat(raw, path, issues);
  if (value === undefined) invalidRequest(issues);
  range(value, 1, intMax, path, issues);
  if (issues.length) validationFailed(issues);
  return value;
}

export function normalizeIngredient(name: string): string {
  return name.trim().replace(/\s+/gu, ' ').toLowerCase();
}

export interface RecipeSearch {
  q: string;
  ingredients: string[];
  category?: number;
  maxTime?: number;
  sort: NonNullable<CatalogCriteria['sort']>;
  order: NonNullable<CatalogCriteria['order']>;
  page: number;
  limit: number;
}

export function parseSearch(query: Record<string, unknown>): RecipeSearch {
  const syntax: FieldError[] = [];
  const validation: FieldError[] = [];
  const text = (key: string) => {
    const raw = query[key];
    if (raw === undefined) return '';
    if (typeof raw === 'string') return raw.trim();
    syntax.push({ path: key, message: 'Укажите строку' });
    return '';
  };
  const number = (key: string, max = intMax) => {
    if (query[key] === undefined) return undefined;
    const value = integerFormat(query[key], key, syntax);
    if (value !== undefined) range(value, 1, max, key, validation);
    return value;
  };
  const enumeration = <T extends string>(key: string, values: readonly T[], fallback: T) => {
    if (query[key] === undefined) return fallback;
    const value = values.find(option => option === query[key]);
    if (value === undefined) syntax.push({ path: key, message: 'Выберите допустимое значение' });
    return value ?? fallback;
  };
  const q = text('q');
  const ingredients = [...new Set(text('ingredients').split(',').map(normalizeIngredient).filter(Boolean))];
  const category = number('category');
  const maxTime = number('maxTime', 1440);
  const sort = enumeration('sort', sortFields, 'created_at');
  const order = enumeration('order', sortOrders, 'desc');
  const page = number('page') ?? 1;
  const limit = Math.min(number('limit') ?? 12, 50);
  if (syntax.length) invalidRequest(syntax);
  if (validation.length) validationFailed(validation);
  return { q, ingredients, ...(category === undefined ? {} : { category }), ...(maxTime === undefined ? {} : { maxTime }), sort, order, page, limit };
}

function shape(value: Record<string, unknown>, fields: Record<string, (item: unknown) => boolean>, issues: FieldError[], prefix = '') {
  for (const [key, valid] of Object.entries(fields)) {
    if (!valid(value[key])) issues.push({ path: prefix + key, message: 'Укажите значение ожидаемого типа' });
  }
  for (const key of Object.keys(value)) {
    if (!Object.hasOwn(fields, key)) issues.push({ path: prefix + key, message: 'Неизвестное поле' });
  }
}

export function parseRecipeInput(value: unknown): RecipeInput {
  if (!isRecord(value)) invalidRequest([{ path: 'body', message: 'Ожидается объект JSON' }]);
  const syntax: FieldError[] = [];
  const optionalString = (field: unknown) => field === undefined || isString(field);
  shape(value, {
    title: isString, categoryId: isInteger, description: optionalString,
    removePhoto: field => field === undefined || typeof field === 'boolean',
    cookingTime: isInteger, servings: isInteger, ingredients: Array.isArray, steps: Array.isArray,
  }, syntax);
  if (Array.isArray(value.ingredients)) value.ingredients.forEach((item, index) => {
    const path = `ingredients[${index}]`;
    if (isRecord(item)) shape(item, { name: isString, quantity: isString }, syntax, path + '.');
    else syntax.push({ path, message: 'Ожидается объект ингредиента' });
  });
  if (Array.isArray(value.steps)) value.steps.forEach((item, index) => {
    const path = `steps[${index}]`;
    if (isRecord(item)) shape(item, { instruction: isString }, syntax, path + '.');
    else syntax.push({ path, message: 'Ожидается объект шага' });
  });
  if (syntax.length) invalidRequest(syntax);

  const input = value as RecipeInput;
  const issues: FieldError[] = [];
  const size = (text: string, min: number, max: number, path: string) => {
    const length = Array.from(text).length;
    if (text.includes('\0')) issues.push({ path, message: 'Строка содержит недопустимый символ' });
    if (length < min || length > max) issues.push({ path, message: `Укажите текст длиной от ${min} до ${max} символов` });
  };
  const title = input.title.trim();
  const description = input.description?.trim();
  size(title, 3, 120, 'title');
  if (description) size(description, 0, 1000, 'description');
  range(input.categoryId, 1, intMax, 'categoryId', issues);
  range(input.cookingTime, 1, 1440, 'cookingTime', issues);
  range(input.servings, 1, 50, 'servings', issues);
  range(input.ingredients.length, 1, 50, 'ingredients', issues);
  range(input.steps.length, 1, 30, 'steps', issues);
  const seen = new Set<string>();
  const ingredients = input.ingredients.map((item, index) => {
    const name = normalizeIngredient(item.name);
    const quantity = item.quantity.trim();
    const field = `ingredients[${index}].name`;
    size(name, 2, 100, field);
    size(quantity, 1, 50, `ingredients[${index}].quantity`);
    if (seen.has(name)) issues.push({ path: field, message: 'Ингредиент уже указан' });
    seen.add(name);
    return { name, quantity };
  });
  const steps = input.steps.map((item, index) => {
    const instruction = item.instruction.trim();
    size(instruction, 3, 1000, `steps[${index}].instruction`);
    return { instruction };
  });
  if (issues.length) validationFailed(issues);
  return { title, categoryId: input.categoryId, cookingTime: input.cookingTime, servings: input.servings,
    ...(description ? { description } : {}), ...(input.removePhoto ? { removePhoto: true } : {}), ingredients, steps };
}
