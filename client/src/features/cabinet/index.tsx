import { useEffect, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { ApiError, api } from '../../api';
import type { CabinetGateway, RecipeSummary } from '../../api';
import { RecipeCard } from '../../ui/recipe-card';
import { FavoriteButton } from '../favorites';
import { RecipeActions } from '../recipe-editor';
import { useSession } from '../session';
import { Profile } from './profile';

const labels = {
  my: 'Мои рецепты',
  favorites: 'Избранное',
  profile: 'Профиль',
};

type Section = keyof typeof labels;
type ListStatus =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'ready'; recipes: RecipeSummary[] };

function Recipes({ section, userId, gateway }: { section: 'my' | 'favorites'; userId: number; gateway: CabinetGateway }) {
  const { expire } = useSession();
  const [list, setList] = useState<ListStatus>({ kind: 'loading' });
  const [retry, setRetry] = useState(0);
  const own = section === 'my';

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    setList({ kind: 'loading' });
    const request = own ? gateway.listMine(signal) : gateway.listFavorites(signal);
    void request.then(recipes => {
      if (!signal.aborted) setList({ kind: 'ready', recipes });
    }).catch((error: unknown) => {
      if (signal.aborted) return;
      if (error instanceof ApiError && error.status === 401) expire();
      else setList({ kind: 'error' });
    });
    return () => controller.abort();
  }, [expire, gateway, own, retry, userId]);

  function removeRecipe(id: number) {
    setList(current => current.kind === 'ready'
      ? { kind: 'ready', recipes: current.recipes.filter(recipe => recipe.id !== id) } : current);
  }

  return (
    <>
      <div className="vk-results-line">
        <h2>{labels[section]}</h2>
        {own && <Link className="vk-button vk-primary" to="/recipes/new">+ Новый рецепт</Link>}
      </div>
      {list.kind === 'loading' && <p role="status">Загружаем рецепты…</p>}
      {list.kind === 'error' && <section className="vk-panel vk-message" role="alert">
        <p>Не удалось загрузить рецепты.</p>
        <button type="button" className="vk-button" onClick={() => setRetry(value => value + 1)}>Повторить</button>
      </section>}
      {list.kind === 'ready' && (list.recipes.length
        ? <div className="vk-grid">
          {list.recipes.map(recipe => <RecipeCard key={recipe.id} recipe={recipe}
            favorite={<FavoriteButton recipe={recipe} onChange={saved => { if (!own && !saved) removeRecipe(recipe.id); }} />}
            actions={<RecipeActions recipe={recipe} onDeleted={() => removeRecipe(recipe.id)} />} />)}
        </div>
        : <section className="vk-panel vk-message">
          <h3>{own ? 'У вас пока нет рецептов' : 'В избранном пока пусто'}</h3>
          <p>{own ? 'Добавьте рецепт, и он появится в каталоге.' : 'Сохраняйте понравившиеся блюда из каталога.'}</p>
          {!own && <Link className="vk-button" to="/">Открыть каталог</Link>}
        </section>)}
    </>
  );
}

export function CabinetPage({ section, gateway = api }: { section: Section; gateway?: CabinetGateway }) {
  const { user } = useSession();
  if (!user) return null;

  return (
    <main className="vk-wrap">
      <div className="vk-page-head"><h1>Личный кабинет</h1></div>
      <nav className="vk-cabinet-tabs" aria-label="Разделы личного кабинета">
        {Object.entries(labels).map(([key, label]) => <NavLink key={key} to={`/cabinet/${key}`} end>{label}</NavLink>)}
      </nav>
      {section === 'profile'
        ? <Profile user={user} gateway={gateway} />
        : <Recipes key={`${user.id}-${section}`} userId={user.id} section={section} gateway={gateway} />}
    </main>
  );
}
