import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../api';
import type { RecipeDetailGateway } from '../../api';
import { FavoriteButton } from '../favorites';
import { RecipeActions } from '../recipe-editor';
import { useSession } from '../session';
import { RecipeDetailScreen } from './recipe-detail-screen';

function recipeId(value: string | undefined): number | null {
  if (!value || !/^\d+$/.test(value)) return null;
  const id = Number(value);
  return id > 0 && id <= 2147483647 ? id : null;
}

export function RecipeDetailPage({ gateway = api }: { gateway?: RecipeDetailGateway }) {
  const { id } = useParams();
  const { user } = useSession();
  const { state } = useLocation();
  const navigate = useNavigate();
  const from = state?.fromCatalog;
  const catalogPath = typeof from === 'string' && (from === '/' || from.startsWith('/?')) ? from : '/';
  return (
    <RecipeDetailScreen
      id={recipeId(id)}
      sessionKey={user?.id ?? null}
      gateway={gateway}
      catalogPath={catalogPath}
      favorite={(recipe) => <FavoriteButton recipe={recipe} variant="button" />}
      ownerActions={user ? (recipe) => (
        <RecipeActions recipe={recipe} onDeleted={() => void navigate(catalogPath, { replace: true })} />
      ) : undefined}
    />
  );
}
