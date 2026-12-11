import { api } from '../../api';
import type { CatalogGateway } from '../../api';
import { RecipeCard } from '../../ui/recipe-card';
import { FavoriteButton } from '../favorites';
import { RecipeActions } from '../recipe-editor';
import { useSession } from '../session';
import { CatalogScreen } from './catalog-screen';

export function CatalogPage({ gateway = api }: { gateway?: CatalogGateway }) {
  const { user } = useSession();
  return (
    <CatalogScreen
      gateway={gateway}
      sessionKey={user?.id ?? null}
      renderCard={(recipe, reload) => (
        <RecipeCard
          recipe={recipe}
          favorite={<FavoriteButton recipe={recipe} />}
          actions={user && recipe.isOwner ? <RecipeActions recipe={recipe} onDeleted={reload} /> : undefined}
        />
      )}
    />
  );
}
