import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import type { RecipeSummary } from '../api';

type RecipeImageProps = { imageUrl?: string | null; alt?: string; loading?: 'lazy' | 'eager' };

export function RecipeImage({ imageUrl, alt = '', loading = 'eager' }: RecipeImageProps) {
  const [failedUrl, setFailedUrl] = useState<string>();
  if (!imageUrl || failedUrl === imageUrl) {
    return <span className="vk-fallback" aria-hidden="true">В</span>;
  }
  return (
    <img className="vk-photo" src={imageUrl} alt={alt} loading={loading}
      onError={() => setFailedUrl(imageUrl)} referrerPolicy="no-referrer" />
  );
}

export function recipeMeta(recipe: Pick<RecipeSummary, 'cookingTime' | 'servings'>) {
  return `${recipe.cookingTime} мин. · Порции: ${recipe.servings}`;
}

export function RecipeCard({ recipe, favorite, actions }: {
  recipe: RecipeSummary;
  favorite?: ReactNode;
  actions?: ReactNode;
}) {
  const href = `/recipes/${recipe.id}`;
  const location = useLocation();
  const state = location.pathname === '/' ? { fromCatalog: location.pathname + location.search } : undefined;
  return (
    <article className="vk-tile">
      <div className="vk-tile-media">
        <Link className="vk-photo-link" to={href} state={state} aria-hidden="true" tabIndex={-1}>
          <RecipeImage imageUrl={recipe.imageUrl} loading="lazy" />
        </Link>
        {favorite}
      </div>
      <div className="vk-tile-copy">
        <p className="vk-category">{recipe.category.name}</p>
        <h3><Link to={href} state={state}>{recipe.title}</Link></h3>
        <p className="vk-meta">{recipeMeta(recipe)}<br />{recipe.author.name}</p>
        {actions}
      </div>
    </article>
  );
}
