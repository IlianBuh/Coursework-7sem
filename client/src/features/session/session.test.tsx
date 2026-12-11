import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api';
import type { SessionGateway, User } from '../../api';
import { LoginPage, RequireSession, SessionProvider, useSession } from './index';

const user: User = { id: 1, name: 'Тестовый пользователь', email: 'tester@example.test' };
const unauthorized = () => new ApiError(401, 'AUTH_REQUIRED', 'Войдите');

function gateway(overrides: Partial<SessionGateway> = {}): SessionGateway {
  return {
    getCurrentUser: vi.fn().mockRejectedValue(unauthorized()),
    signIn: vi.fn().mockResolvedValue(user),
    register: vi.fn().mockResolvedValue(user),
    signOut: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

function PrivateScreen() {
  const { pathname, search } = useLocation();
  return <h1>{pathname + search}</h1>;
}

function renderProtected(session: SessionGateway) {
  return render(<MemoryRouter initialEntries={['/cabinet/my?demo=1']}>
    <SessionProvider gateway={session}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<RequireSession />}><Route path="/cabinet/my" element={<PrivateScreen />} /></Route>
      </Routes>
    </SessionProvider>
  </MemoryRouter>);
}

describe('SessionProvider and protected access', () => {
  it('returns a guest to the original path and query after login', async () => {
    const session = gateway();
    renderProtected(session);
    await screen.findByRole('heading', { name: 'Вход' });
    expect(screen.queryByRole('heading', { name: '/cabinet/my?demo=1' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Электронная почта'), { target: { value: user.email } });
    fireEvent.change(screen.getByLabelText('Пароль'), { target: { value: 'sample-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Войти' }));
    await screen.findByRole('heading', { name: '/cabinet/my?demo=1' });
    expect(session.signIn).toHaveBeenCalledWith({ email: user.email, password: 'sample-password' });
  });

  it('keeps a failed bootstrap distinguishable from a guest and lets the user retry', async () => {
    const session = gateway({
      getCurrentUser: vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(user),
    });
    renderProtected(session);
    await screen.findByRole('heading', { name: 'Не удалось проверить вход' });
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
    await screen.findByRole('heading', { name: '/cabinet/my?demo=1' });
    expect(session.getCurrentUser).toHaveBeenCalledTimes(2);
  });

  it('updates local session after logout', async () => {
    const session = gateway({ getCurrentUser: vi.fn().mockResolvedValue(user) });
    function Probe() {
      const { status, logout } = useSession();
      return <><output>{status}</output><button type="button" onClick={() => void logout()}>Выйти</button></>;
    }
    render(<SessionProvider gateway={session}><Probe /></SessionProvider>);
    await screen.findByText('authenticated');
    fireEvent.click(screen.getByRole('button', { name: 'Выйти' }));
    await waitFor(() => expect(screen.getByText('guest')).toBeInTheDocument());
    expect(session.signOut).toHaveBeenCalledOnce();
  });
});
