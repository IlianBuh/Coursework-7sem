import type { CatalogCriteria } from '../../api';

type Sort = NonNullable<CatalogCriteria['sort']>;
type Order = NonNullable<CatalogCriteria['order']>;

export const DEFAULT_CATALOG_SIZE = 12;

export const SORT_OPTIONS: ReadonlyArray<readonly [Sort, string]> = [
  ['created_at', 'По дате'],
  ['title', 'По названию'],
  ['cooking_time', 'По времени'],
];

export const TIME_OPTIONS = [15, 30, 45, 60, 120];

export function orderOptions(sort: Sort): ReadonlyArray<readonly [Order, string]> {
  if (sort === 'title') return [['asc', 'А → Я'], ['desc', 'Я → А']];
  if (sort === 'cooking_time') return [['asc', 'По возрастанию'], ['desc', 'По убыванию']];
  return [['desc', 'Сначала новые'], ['asc', 'Сначала старые']];
}

function positiveInt(value: string | null, max = 2147483647): number | undefined {
  if (!value || !/^\d+$/.test(value)) return undefined;
  const number = Number(value);
  return number > 0 && number <= max ? number : undefined;
}

export function readCriteria(query: string): CatalogCriteria {
  const params = new URLSearchParams(query);
  const sort = SORT_OPTIONS.find(([value]) => value === params.get('sort'))?.[0];
  const order = params.get('order');
  return {
    q: params.get('q')?.trim() || undefined,
    ingredients: params.get('ingredients')?.trim() || undefined,
    category: positiveInt(params.get('category')),
    maxTime: positiveInt(params.get('maxTime'), 1440),
    sort,
    order: order === 'asc' || order === 'desc' ? order : undefined,
    page: positiveInt(params.get('page')),
    limit: positiveInt(params.get('limit')),
  };
}

export function writeCriteria(criteria: CatalogCriteria): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(criteria)) {
    if (value !== undefined && value !== '' && (key !== 'page' || value !== 1)) {
      params.set(key, String(value));
    }
  }
  return params;
}

export function pageSize(criteria: CatalogCriteria): number {
  return Math.min(criteria.limit ?? DEFAULT_CATALOG_SIZE, 50);
}

export function pageNumbers(page: number, last: number): number[] {
  return [...new Set([1, page - 1, page, page + 1, last])]
    .filter((number) => number > 0 && number <= last)
    .sort((left, right) => left - right);
}
