import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ApiError } from '../../api';
import type { RecipeDetail, RecipeDetailGateway } from '../../api';
import { RecipeImage, recipeMeta } from '../../ui/recipe-card';

type Result =
  | { request: object; kind: 'loaded'; recipe: RecipeDetail }
  | { request: object; kind: 'not-found' | 'error' };

type RecipeDetailScreenProps = {
  id: number | null;
  sessionKey: number | null;
  gateway: RecipeDetailGateway;
  catalogPath?: string;
  favorite?(recipe: RecipeDetail): ReactNode;
  ownerActions?(recipe: RecipeDetail): ReactNode;
};

export function RecipeDetailScreen({ id, gateway, sessionKey, catalogPath = '/', favorite, ownerActions }: RecipeDetailScreenProps) {
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<Result>();
  const request = useMemo(() => ({ id, gateway, retry, sessionKey }), [id, gateway, retry, sessionKey]);
  const current = result?.request === request ? result : undefined;

  useEffect(() => {
    if (request.id === null) return;
    const cancel = new AbortController();
    void request.gateway.getRecipe(request.id, cancel.signal).then(
      (recipe) => {
        if (!cancel.signal.aborted) setResult({ request, kind: 'loaded', recipe });
      },
      (error: unknown) => {
        if (!cancel.signal.aborted) {
          setResult({ request, kind: error instanceof ApiError && error.status === 404 ? 'not-found' : 'error' });
        }
      },
    );
    return () => cancel.abort();
  }, [request]);

  if (id === null || current?.kind === 'not-found') {
    return (
      <main className="vk-wrap">
        <div className="vk-page-head"><h1>Рецепт не найден</h1></div>
        <Link to={catalogPath} className="vk-button">Вернуться в каталог</Link>
      </main>
    );
  }

  return (
    <main className="vk-wrap">
      <div className="vk-breadcrumb"><Link to={catalogPath} className="vk-link">← К каталогу</Link></div>
      {!current && (
        <div className="vk-panel vk-message" aria-busy="true">
          <h1>Загружаем рецепт</h1>
        </div>
      )}
      {current?.kind === 'error' && (
        <div className="vk-panel vk-message" role="alert">
          <h1>Рецепт не загрузился</h1>
          <p>Не удалось получить рецепт. Попробуйте ещё раз.</p>
          <button type="button" className="vk-button vk-primary" onClick={() => setRetry((value) => value + 1)}>Повторить</button>
        </div>
      )}
      {current?.kind === 'loaded' && (
        <RecipeDetails recipe={current.recipe} favorite={favorite} ownerActions={ownerActions} />
      )}
    </main>
  );
}

function RecipeDetails({ recipe, favorite, ownerActions }: Pick<RecipeDetailScreenProps, 'favorite' | 'ownerActions'> & { recipe: RecipeDetail }) {
  return (
    <>
      <section className="vk-detail-head" aria-labelledby="vk-recipe-title">
        <div className="vk-detail-copy">
          <p className="vk-category">{recipe.category.name}</p>
          <h1 id="vk-recipe-title">{recipe.title}</h1>
          <p className="vk-meta">{recipeMeta(recipe)} · {recipe.author.name}</p>
          {recipe.description && <p>{recipe.description}</p>}
          {favorite && <div className="vk-actions">{favorite(recipe)}</div>}
          {recipe.isOwner && ownerActions?.(recipe)}
        </div>
        <div className="vk-detail-image">
          <RecipeImage imageUrl={recipe.imageUrl} alt={recipe.title} loading="eager" />
        </div>
      </section>
      <div className="vk-detail-body">
        <section className="vk-panel" aria-labelledby="vk-recipe-ingredients">
          <h2 id="vk-recipe-ingredients">Ингредиенты</h2>
          <ul className="vk-ingredients">
            {recipe.ingredients.map(({ name, quantity }) => <li key={name}><span>{name}</span><span>{quantity}</span></li>)}
          </ul>
        </section>
        <section className="vk-panel" aria-labelledby="vk-recipe-steps">
          <h2 id="vk-recipe-steps">Приготовление</h2>
          <ol className="vk-steps" role="list">
            {recipe.steps.map(({ instruction }, index) => (
              <li key={index}><span className="vk-step-number" aria-hidden="true">{index + 1}</span><p>{instruction}</p></li>
            ))}
          </ol>
        </section>
      </div>
    </>
  );
}

