import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { CabinetGateway, SessionGateway, User } from '../../api';
import { NotificationProvider } from '../../ui/notifications';
import { SessionProvider, useSession } from '../session';
import { Profile } from './profile';

const user: User = { id: 1, name: 'Мария', email: 'maria@example.test' };
const session: SessionGateway = {
  getCurrentUser: vi.fn().mockResolvedValue(user),
  signIn: vi.fn().mockResolvedValue(user),
  register: vi.fn().mockResolvedValue(user),
  signOut: vi.fn().mockResolvedValue(undefined),
};

function renderProfile(gateway: CabinetGateway) {
  function Cabinet() {
    const { user: active } = useSession();
    return active ? <>
      <header>{active.name}</header>
      <Profile user={active} gateway={gateway} />
    </> : null;
  }
  return render(<SessionProvider gateway={session}><NotificationProvider><Cabinet /></NotificationProvider></SessionProvider>);
}

describe('Profile', () => {
  it('updates the displayed account name and keeps the profile open after password rotation', async () => {
    const profile: CabinetGateway = {
      listMine: vi.fn().mockResolvedValue([]),
      listFavorites: vi.fn().mockResolvedValue([]),
      updateName: vi.fn().mockResolvedValue({ ...user, name: 'Мария Волкова' }),
      changePassword: vi.fn().mockResolvedValue(undefined),
    };
    renderProfile(profile);
    fireEvent.change(await screen.findByLabelText('Имя'), { target: { value: ' Мария Волкова ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить имя' }));
    await screen.findByText('Мария Волкова');
    expect(profile.updateName).toHaveBeenCalledWith('Мария Волкова');
    expect(screen.getByLabelText('Электронная почта')).toHaveAttribute('readonly');

    fireEvent.change(screen.getByLabelText('Текущий пароль'), { target: { value: 'old-password' } });
    fireEvent.change(screen.getByLabelText('Новый пароль'), { target: { value: 'new-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сменить пароль' }));
    await waitFor(() => expect(screen.getByLabelText('Новый пароль')).toHaveValue(''));
    expect(profile.changePassword).toHaveBeenCalledWith({ currentPassword: 'old-password', newPassword: 'new-password' });
    expect(screen.getByRole('heading', { name: 'Смена пароля' })).toBeVisible();
    expect(screen.getByText('Пароль изменён.')).toBeVisible();
  });
});
