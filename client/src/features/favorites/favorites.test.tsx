import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api';
import type { FavoriteGateway } from '../../api';
import { FavoriteButton, FavoriteStore } from './favorite-store';

afterEach(cleanup);

const recipe = { id: 42, title: 'Сырники', isFavorite: false };

function setup(gateway: FavoriteGateway, signedIn = true, showTwo = false, initial = recipe) {
  const requestLogin = vi.fn();
  const sessionExpired = vi.fn();
  const notify = vi.fn();
  const onChange = vi.fn();
  render(
    <FavoriteStore
      gateway={gateway}
      signedIn={signedIn}
      requestLogin={requestLogin}
      sessionExpired={sessionExpired}
      notify={notify}
    >
      <FavoriteButton recipe={initial} onChange={onChange} />
      {showTwo && <FavoriteButton recipe={initial} variant="button" />}
    </FavoriteStore>,
  );
  return { requestLogin, sessionExpired, notify, onChange };
}

describe('избранное', () => {
  it('перенаправляет гостя и не отправляет запрос', () => {
    const gateway = { save: vi.fn(), remove: vi.fn() };
    const { requestLogin } = setup(gateway, false);

    fireEvent.click(screen.getByRole('button', { name: 'В избранное: Сырники' }));

    expect(requestLogin).toHaveBeenCalledTimes(1);
    expect(gateway.save).not.toHaveBeenCalled();
    expect(gateway.remove).not.toHaveBeenCalled();
  });

  it('блокирует повтор и обновляет обе кнопки одного рецепта после ответа', async () => {
    let complete!: () => void;
    const request = new Promise<void>((resolve) => { complete = resolve; });
    const gateway = { save: vi.fn(() => request), remove: vi.fn() };
    const { onChange } = setup(gateway, true, true);

    const buttons = screen.getAllByRole('button');
    fireEvent.click(buttons[0]);
    fireEvent.click(buttons[1]);
    expect(gateway.save).toHaveBeenCalledTimes(1);
    expect(gateway.save).toHaveBeenCalledWith(42);
    expect(buttons.map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'false']);
    expect(buttons.every((button) => (button as HTMLButtonElement).disabled)).toBe(true);

    await act(async () => complete());
    expect(buttons.map((button) => button.getAttribute('aria-pressed'))).toEqual(['true', 'true']);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('снимает избранное после успешного ответа без тела', async () => {
    const gateway = { save: vi.fn(), remove: vi.fn(async () => {}) };
    const { onChange } = setup(gateway, true, false, { ...recipe, isFavorite: true });

    fireEvent.click(screen.getByRole('button', { name: 'Убрать из избранного: Сырники' }));
    const button = await screen.findByRole('button', { name: 'В избранное: Сырники' });
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(gateway.remove).toHaveBeenCalledTimes(1);
    expect(gateway.remove).toHaveBeenCalledWith(42);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(false);
  });

  it('оставляет прежнее состояние после сетевой ошибки', async () => {
    const gateway = { save: vi.fn(), remove: vi.fn(async () => { throw new Error('offline'); }) };
    const { onChange, notify } = setup(gateway, true, false, { ...recipe, isFavorite: true });

    const button = screen.getByRole('button', { name: 'Убрать из избранного: Сырники' });
    fireEvent.click(button);
    await waitFor(() => expect(notify).toHaveBeenCalledWith('Не удалось изменить избранное. Попробуйте ещё раз.', 'error'));

    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('сбрасывает просроченную сессию и предлагает войти', async () => {
    const gateway = {
      save: vi.fn(async () => { throw new ApiError(401, 'AUTH_REQUIRED', 'Войдите'); }),
      remove: vi.fn(),
    };
    const { requestLogin, sessionExpired, onChange } = setup(gateway);
    fireEvent.click(screen.getByRole('button', { name: 'В избранное: Сырники' }));

    await waitFor(() => expect(requestLogin).toHaveBeenCalledTimes(1));
    expect(sessionExpired).toHaveBeenCalledTimes(1);
    expect(onChange).not.toHaveBeenCalled();
  });
});
