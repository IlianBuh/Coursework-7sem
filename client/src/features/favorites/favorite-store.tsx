import { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ApiError } from '../../api';
import type { FavoriteGateway, RecipeSummary } from '../../api';

type FavoriteState = { selected?: boolean; pending: boolean };
type FavoriteRecipe = Pick<RecipeSummary, 'id' | 'title' | 'isFavorite'>;

type FavoriteControls = {
  get(recipe: FavoriteRecipe): { selected: boolean; pending: boolean };
  toggle(recipe: FavoriteRecipe, onChange?: (selected: boolean) => void): Promise<void>;
  sessionLoading: boolean;
};

const FavoritesContext = createContext<FavoriteControls | null>(null);

type FavoriteStoreProps = {
  children: ReactNode;
  gateway: FavoriteGateway;
  signedIn: boolean;
  sessionLoading?: boolean;
  requestLogin(): void;
  sessionExpired(): void;
  notify(message: string, kind: 'success' | 'error'): void;
};

export function FavoriteStore({
  children, gateway, signedIn, sessionLoading = false, requestLogin, sessionExpired, notify,
}: FavoriteStoreProps) {
  const entries = useRef<ReadonlyMap<number, FavoriteState>>(new Map());
  const [values, setValues] = useState(entries.current);
  const active = useRef(true);

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  function get(recipe: FavoriteRecipe) {
    const item = values.get(recipe.id);
    return {
      selected: signedIn && (item?.selected ?? Boolean(recipe.isFavorite)),
      pending: item?.pending ?? false,
    };
  }

  function setFavorite(id: number, entry: FavoriteState) {
    entries.current = new Map(entries.current).set(id, entry);
    setValues(entries.current);
  }

  async function toggle(recipe: FavoriteRecipe, onChange?: (selected: boolean) => void) {
    const current = entries.current.get(recipe.id);
    if (sessionLoading || current?.pending) return;
    if (!signedIn) {
      requestLogin();
      return;
    }

    const selected = current?.selected ?? Boolean(recipe.isFavorite);
    setFavorite(recipe.id, { selected, pending: true });
    try {
      if (selected) await gateway.remove(recipe.id);
      else await gateway.save(recipe.id);
    } catch (error) {
      if (!active.current) return;
      setFavorite(recipe.id, { selected, pending: false });
      if (error instanceof ApiError && error.status === 401) {
        sessionExpired();
        requestLogin();
      } else {
        notify('Не удалось изменить избранное. Попробуйте ещё раз.', 'error');
      }
      return;
    }

    if (!active.current) return;
    setFavorite(recipe.id, { selected: !selected, pending: false });
    notify(selected ? 'Рецепт удалён из избранного' : 'Рецепт добавлен в избранное', 'success');
    onChange?.(!selected);
  }

  return (
    <FavoritesContext.Provider value={{ get, toggle, sessionLoading }}>
      {children}
    </FavoritesContext.Provider>
  );
}

type FavoriteButtonProps = {
  recipe: FavoriteRecipe;
  variant?: 'icon' | 'button';
  onChange?(selected: boolean): void;
};

export function FavoriteButton({ recipe, variant = 'icon', onChange }: FavoriteButtonProps) {
  const controls = useContext(FavoritesContext);
  if (!controls) throw new Error('FavoriteButton requires FavoritesProvider');

  const { selected, pending } = controls.get(recipe);
  const button = variant === 'button';
  const label = selected ? 'Убрать из избранного' : 'В избранное';
  return (
    <button
      type="button"
      className={button ? 'vk-button' : 'vk-heart'}
      aria-pressed={selected}
      aria-busy={pending || undefined}
      aria-label={button ? label : `${label}: ${recipe.title}`}
      disabled={pending || controls.sessionLoading}
      onClick={() => void controls.toggle(recipe, onChange)}
    >
      <span aria-hidden="true">{selected ? '♥' : '♡'}</span>
      {button && label}
    </button>
  );
}
