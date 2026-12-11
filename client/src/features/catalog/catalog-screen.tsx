import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { CatalogCriteria, CatalogGateway, Category, RecipePage, RecipeSummary } from '../../api';
import { orderOptions, pageNumbers, pageSize, readCriteria, SORT_OPTIONS, TIME_OPTIONS, writeCriteria } from './criteria';

type Result =
  | { request: object; kind: 'loaded'; page: RecipePage }
  | { request: object; kind: 'error' };

type CategoryResult =
  | { kind: 'loaded'; items: Category[] }
  | { kind: 'error' };

function recipeCount(total: number): string {
  const tens = total % 100;
  const units = total % 10;
  if (tens >= 11 && tens <= 14) return `${total} рецептов`;
  if (units === 1) return `${total} рецепт`;
  return `${total} ${units >= 2 && units <= 4 ? 'рецепта' : 'рецептов'}`;
}

function filtersFrom(criteria: CatalogCriteria) {
  return {
    ingredients: criteria.ingredients ?? '',
    category: criteria.category?.toString() ?? '',
    maxTime: criteria.maxTime?.toString() ?? '',
  };
}

type CatalogScreenProps = {
  gateway: CatalogGateway;
  sessionKey: number | null;
  renderCard(recipe: RecipeSummary, reload: () => void): ReactNode;
};

export function CatalogScreen({ gateway, sessionKey, renderCard }: CatalogScreenProps) {
  const [params, setParams] = useSearchParams();
  const query = params.toString();
  const criteria = useMemo(() => readCriteria(query), [query]);
  const [search, setSearch] = useState(criteria.q ?? '');
  const [filters, setFilters] = useState(() => filtersFrom(criteria));
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [reloadCounter, setReloadCounter] = useState(0);
  const [categoryReload, setCategoryReload] = useState(0);
  const [result, setResult] = useState<Result>();
  const [categories, setCategories] = useState<CategoryResult>();
  const heading = useRef<HTMLHeadingElement>(null);

  const request = useMemo(
    () => ({ criteria, gateway, reloadCounter, sessionKey }),
    [criteria, gateway, reloadCounter, sessionKey],
  );
  const current = result?.request === request ? result : undefined;
  const page = criteria.page ?? 1;
  const total = current?.kind === 'loaded' ? current.page.total : 0;
  const last = Math.max(1, Math.ceil(total / pageSize(criteria)));
  const outsideResults = current?.kind === 'loaded' && page > last;
  const sort = criteria.sort ?? 'created_at';
  const reload = () => setReloadCounter((value) => value + 1);

  useEffect(() => {
    setSearch(criteria.q ?? '');
    setFilters(filtersFrom(criteria));
  }, [criteria]);

  useEffect(() => {
    const cancel = new AbortController();
    void request.gateway.listRecipes(request.criteria, cancel.signal).then(
      (data) => {
        if (!cancel.signal.aborted) setResult({ request, kind: 'loaded', page: data });
      },
      () => {
        if (!cancel.signal.aborted) setResult({ request, kind: 'error' });
      },
    );
    return () => cancel.abort();
  }, [request]);

  useEffect(() => {
    const cancel = new AbortController();
    void gateway.listCategories(cancel.signal).then(
      (items) => {
        if (!cancel.signal.aborted) setCategories({ kind: 'loaded', items });
      },
      () => {
        if (!cancel.signal.aborted) setCategories({ kind: 'error' });
      },
    );
    return () => cancel.abort();
  }, [gateway, categoryReload]);

  useEffect(() => {
    if (outsideResults) setParams(writeCriteria({ ...criteria, page: last }), { replace: true });
  }, [criteria, last, outsideResults, setParams]);

  function applySearch(event: FormEvent) {
    event.preventDefault();
    setParams(writeCriteria({ ...criteria, q: search.trim(), page: 1 }));
  }

  function applyFilters(event: FormEvent) {
    event.preventDefault();
    setParams(writeCriteria({
      ...criteria,
      ingredients: filters.ingredients.trim(),
      category: filters.category ? Number(filters.category) : undefined,
      maxTime: filters.maxTime ? Number(filters.maxTime) : undefined,
      page: 1,
    }));
  }

  function reset() {
    setSearch('');
    setFilters(filtersFrom({}));
    setParams(writeCriteria({ limit: criteria.limit }));
    if (categories?.kind === 'error') setCategoryReload((value) => value + 1);
  }

  function goToPage(next: number) {
    setParams(writeCriteria({ ...criteria, page: next }));
    heading.current?.scrollIntoView?.({ block: 'start' });
  }

  const categoryItems = categories?.kind === 'loaded' ? categories.items : [];
  const currentCategory = Number(filters.category);
  const currentTime = Number(filters.maxTime);

  return (
    <main className="vk-wrap">
      <section className="vk-hero">
        <div className="vk-hero-copy">
          <h1>Каталог рецептов</h1>
          <p>Ищите блюда по названию или по продуктам, которые есть дома.</p>
          <form className="vk-search" role="search" onSubmit={applySearch}>
            <label className="vk-label">
              Поиск
              <input className="vk-field" name="q" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Например, сырники" />
            </label>
            <button type="submit" className="vk-button vk-primary">Найти</button>
          </form>
        </div>
        <div className="vk-hero-image"><img className="vk-photo" src="/demo/soup.webp" alt="" /></div>
      </section>

      <div className="vk-catalog">
        <button type="button" className="vk-button vk-mobile-control" aria-expanded={filtersOpen} aria-controls="vk-filters" onClick={() => setFiltersOpen((open) => !open)}>
          Фильтры
        </button>
        <form className="vk-filters" id="vk-filters" data-open={filtersOpen} onSubmit={applyFilters}>
          <h2>Фильтры</h2>
          <label className="vk-label">
            Ингредиенты
            <input className="vk-field" name="ingredients" value={filters.ingredients} onChange={(event) => setFilters({ ...filters, ingredients: event.target.value })} placeholder="Яйцо, молоко" aria-describedby="vk-ingredients-hint" />
          </label>
          <p className="vk-caption" id="vk-ingredients-hint">Перечислите через запятую</p>
          <label className="vk-label">
            Категория
            <select className="vk-field" name="category" value={filters.category} onChange={(event) => setFilters({ ...filters, category: event.target.value })}>
              <option value="">Все категории</option>
              {currentCategory > 0 && !categoryItems.some(({ id }) => id === currentCategory) && (
                <option value={filters.category}>Категория {currentCategory}</option>
              )}
              {categoryItems.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
            </select>
          </label>
          {categories?.kind === 'error' && (
            <button type="button" className="vk-link" onClick={() => setCategoryReload((value) => value + 1)}>Повторить загрузку категорий</button>
          )}
          <label className="vk-label">
            Время приготовления
            <select className="vk-field" name="maxTime" value={filters.maxTime} onChange={(event) => setFilters({ ...filters, maxTime: event.target.value })}>
              <option value="">Любое</option>
              {currentTime > 0 && !TIME_OPTIONS.includes(currentTime) && <option value={currentTime}>До {currentTime} минут</option>}
              {TIME_OPTIONS.map((time) => <option key={time} value={time}>До {time} минут</option>)}
            </select>
          </label>
          <button type="submit" className="vk-button vk-primary">Применить</button>
          <button type="button" className="vk-link" onClick={reset}>Сбросить</button>
        </form>

        <section aria-labelledby="vk-results-heading">
          <div className="vk-results-line">
            <h2 id="vk-results-heading" ref={heading} aria-live="polite">
              {current?.kind === 'loaded' && !outsideResults ? recipeCount(total) : 'Рецепты'}
            </h2>
            <div className="vk-sort">
              <label className="vk-label">
                Сортировка
                <select
                  className="vk-field" aria-label="Сортировка" name="sort" value={sort}
                  onChange={(event) => {
                    const next = SORT_OPTIONS.find(([value]) => value === event.target.value)?.[0];
                    if (next) setParams(writeCriteria({ ...criteria, sort: next, order: orderOptions(next)[0][0], page: 1 }));
                  }}
                >
                  {SORT_OPTIONS.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
                </select>
              </label>
              <label className="vk-label">
                Порядок
                <select
                  className="vk-field" aria-label="Порядок" name="order" value={criteria.order ?? 'desc'}
                  onChange={(event) => {
                    const next = event.target.value;
                    if (next === 'asc' || next === 'desc') setParams(writeCriteria({ ...criteria, order: next, page: 1 }));
                  }}
                >
                  {orderOptions(sort).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
                </select>
              </label>
            </div>
          </div>
          {(!current || outsideResults) && (
            <div className="vk-grid" aria-busy="true" aria-label="Загружаем рецепты">
              {[1, 2, 3].map((item) => <div key={item} className="vk-skeleton" aria-hidden="true" />)}
            </div>
          )}
          {current?.kind === 'error' && (
            <div className="vk-panel vk-message" role="alert">
              <h3>Каталог не загрузился</h3>
              <p>Не удалось получить рецепты. Попробуйте ещё раз.</p>
              <button type="button" className="vk-button vk-primary" onClick={reload}>Повторить</button>
            </div>
          )}
          {current?.kind === 'loaded' && !outsideResults && (
            <>
              {current.page.items.length > 0 ? (
                <div className="vk-grid">
                  {current.page.items.map((recipe) => <Fragment key={recipe.id}>{renderCard(recipe, reload)}</Fragment>)}
                </div>
              ) : (
                <div className="vk-panel vk-message">
                  <h3>Ничего не найдено</h3>
                  <p>Измените поисковый запрос или уберите часть фильтров.</p>
                  <button type="button" className="vk-button" onClick={reset}>Сбросить фильтры</button>
                </div>
              )}
              {last > 1 && <Pagination page={page} last={last} onPage={goToPage} />}
            </>
          )}
        </section>
      </div>
    </main>
  );
}

function Pagination({ page, last, onPage }: { page: number; last: number; onPage(page: number): void }) {
  const pages = pageNumbers(page, last);
  return (
    <nav className="vk-pager" aria-label="Страницы каталога">
      {page > 1 && <button type="button" className="vk-button" onClick={() => onPage(page - 1)}>Назад</button>}
      {pages.map((number, index) => (
        <Fragment key={number}>
          {index > 0 && number - pages[index - 1] > 1 && <span aria-hidden="true">…</span>}
          <button type="button" className="vk-button" aria-current={page === number ? 'page' : undefined} onClick={() => onPage(number)}>
            {number}
          </button>
        </Fragment>
      ))}
      {page < last && <button type="button" className="vk-button" onClick={() => onPage(page + 1)}>Далее →</button>}
    </nav>
  );
}

