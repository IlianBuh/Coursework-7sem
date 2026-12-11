import type { ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../../api';
import type { FavoriteGateway } from '../../api';
import { useNotification } from '../../ui/notifications';
import { useSession } from '../session';
import { FavoriteStore } from './favorite-store';

export { FavoriteButton } from './favorite-store';

export function FavoritesProvider({ children, gateway = api }: { children: ReactNode; gateway?: FavoriteGateway }) {
  const session = useSession();
  const notify = useNotification();
  const location = useLocation();
  const navigate = useNavigate();

  return (
    <FavoriteStore
      key={session.user?.id ?? 'guest'}
      gateway={gateway}
      signedIn={session.status === 'authenticated'}
      sessionLoading={session.status === 'loading'}
      requestLogin={() => void navigate('/login', {
        state: { returnTo: location.pathname + location.search + location.hash },
      })}
      sessionExpired={session.expire}
      notify={notify}
    >
      {children}
    </FavoriteStore>
  );
}
