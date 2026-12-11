import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api';
import type { RecipeDetail, RecipeDetailGateway } from '../../api';
import { RecipeDetailScreen } from './recipe-detail-screen';

afterEach(cleanup);

const recipe: RecipeDetail = {
  id: 7, title: 'Овощной салат', category: { id: 3, name: 'Салаты' },
  author: { id: 1, name: 'Анна' }, cookingTime: 15, servings: 2,
  imageUrl: null, description: 'Свежие овощи с маслом.',
  createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
  ingredients: [{ name: 'Помидоры', quantity: '2 шт.' }, { name: 'Соль', quantity: 'по вкусу' }],
  steps: [{ instruction: 'Нарежьте овощи.' }, { instruction: 'Посолите.' }],
};

function show(gateway: RecipeDetailGateway, sessionKey: number | null = null, id: number | null = 7) {
  return render(
    <MemoryRouter>
      <RecipeDetailScreen
        id={id}
        gateway={gateway}
        sessionKey={sessionKey}
        catalogPath="/?q=салат"
        favorite={() => <button type="button">В избранное</button>}
        ownerActions={() => <button type="button">Изменить рецепт</button>}
      />
    </MemoryRouter>,
  );
}

describe('страница рецепта', () => {
  it('показывает публичный рецепт, ингредиенты и шаги в сохранённом порядке', async () => {
    const gateway = { getRecipe: vi.fn(async () => recipe) };
    show(gateway);

    expect(await screen.findByRole('heading', { name: recipe.title })).toBeTruthy();
    expect(gateway.getRecipe).toHaveBeenCalledWith(7, expect.any(AbortSignal));
    const ingredients = screen.getByRole('region', { name: 'Ингредиенты' });
    expect(within(ingredients).getAllByRole('listitem').map((item) => item.querySelector('span')?.textContent))
      .toEqual(['Помидоры', 'Соль']);
    const steps = screen.getByRole('region', { name: 'Приготовление' });
    expect(within(steps).getAllByRole('listitem').map((item) => item.querySelector('p')?.textContent))
      .toEqual(['Нарежьте овощи.', 'Посолите.']);
    expect(screen.getByRole('button', { name: 'В избранное' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Изменить рецепт' })).toBeNull();
  });

  it('показывает действия только для автора', async () => {
    show({ getRecipe: vi.fn(async () => ({ ...recipe, isOwner: true })) }, 1);
    expect(await screen.findByRole('button', { name: 'Изменить рецепт' })).toBeTruthy();
  });

  it('скрывает действия для другого пользователя', async () => {
    show({ getRecipe: vi.fn(async () => ({ ...recipe, isOwner: false })) }, 2);
    await screen.findByRole('heading', { name: recipe.title });
    expect(screen.queryByRole('button', { name: 'Изменить рецепт' })).toBeNull();
  });

  it('показывает отдельное состояние отсутствующего рецепта', async () => {
    show({ getRecipe: vi.fn(async () => { throw new ApiError(404, 'NOT_FOUND', 'Рецепт не найден'); }) });
    expect(await screen.findByRole('heading', { name: 'Рецепт не найден' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Вернуться в каталог' }).getAttribute('href')).toBe('/?q=салат');
  });

  it('не запрашивает рецепт с недопустимым идентификатором', async () => {
    const getRecipe = vi.fn(async () => recipe);
    show({ getRecipe }, null, null);
    expect(await screen.findByRole('heading', { name: 'Рецепт не найден' })).toBeTruthy();
    expect(getRecipe).not.toHaveBeenCalled();
  });
});
