import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api';
import type { RecipeDetail, RecipeEditorGateway, SessionGateway } from '../../api';
import { NotificationProvider } from '../../ui/notifications';
import { SessionProvider } from '../session';
import { RecipeActions, RecipeForm } from './index';

const category = { id: 2, name: 'Супы' };
const user = { id: 1, name: 'Анна', email: 'anna@example.test' };
const recipe: RecipeDetail = {
  id: 4, title: 'Тыквенный суп', category, author: { id: 1, name: 'Анна' },
  cookingTime: 35, servings: 2, imageUrl: null, createdAt: '2026-01-01T10:00:00.000Z',
  updatedAt: '2026-01-01T10:00:00.000Z', description: null, ingredients: [{ name: 'Тыква', quantity: '600 г' }],
  steps: [{ instruction: 'Сварить тыкву.' }], isOwner: true, isFavorite: false,
};
const session: SessionGateway = {
  getCurrentUser: vi.fn().mockResolvedValue(user),
  signIn: vi.fn().mockResolvedValue(user),
  signOut: vi.fn().mockResolvedValue(undefined),
  register: vi.fn().mockResolvedValue(user),
};

function makeGateway(overrides: Partial<RecipeEditorGateway> = {}): RecipeEditorGateway {
  return {
    getRecipe: vi.fn().mockResolvedValue(recipe),
    listCategories: vi.fn().mockResolvedValue([category]),
    createRecipe: vi.fn().mockResolvedValue(recipe),
    replaceRecipe: vi.fn().mockResolvedValue(recipe),
    deleteRecipe: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

function editing(gateway: RecipeEditorGateway) {
  return render(<MemoryRouter><SessionProvider gateway={session}><NotificationProvider>
    <RecipeForm recipe={recipe} categories={[category]} gateway={gateway} cancelPath="/recipes/4" />
  </NotificationProvider></SessionProvider></MemoryRouter>);
}

describe('Recipe editor', () => {
  it('keeps the surviving ingredient and step values when removing earlier rows', () => {
    editing(makeGateway());
    fireEvent.click(screen.getByRole('button', { name: /Добавить ингредиент/ }));
    fireEvent.change(screen.getAllByLabelText('Ингредиент')[1], { target: { value: 'Морковь' } });
    fireEvent.click(screen.getByRole('button', { name: 'Удалить ингредиент 1' }));
    expect(screen.getByLabelText('Ингредиент')).toHaveValue('Морковь');
    fireEvent.click(screen.getByRole('button', { name: /Добавить шаг/ }));
    fireEvent.change(screen.getByLabelText('Шаг 2'), { target: { value: 'Добавить морковь.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Удалить шаг 1' }));
    expect(screen.getByLabelText('Шаг 1')).toHaveValue('Добавить морковь.');
  });

  it('keeps values and maps server validation to the nested field after a slow save', async () => {
    let reject!: (error: Error) => void;
    const save = vi.fn().mockImplementation(() => new Promise<RecipeDetail>((_, fail) => { reject = fail; }));
    editing(makeGateway({ replaceRecipe: save }));
    fireEvent.change(screen.getByLabelText('Название'), { target: { value: 'Тыквенный суп с зеленью' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить рецепт' }));
    const busy = screen.getByRole('button', { name: 'Сохраняем…' });
    expect(busy).toBeDisabled();
    fireEvent.submit(busy.closest('form')!);
    expect(save).toHaveBeenCalledOnce();
    reject(new ApiError(422, 'VALIDATION_FAILED', 'Проверьте поля', [
      { path: 'ingredients[0].quantity', message: 'Уточните количество' },
    ]));
    await screen.findByText('Уточните количество');
    expect(screen.getByLabelText('Количество')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Название')).toHaveValue('Тыквенный суп с зеленью');
  });

  it('cancels the deletion on Escape and deletes only after confirmation', async () => {
    const gateway = makeGateway();
    const onDeleted = vi.fn();
    const { container } = render(<MemoryRouter><SessionProvider gateway={session}><NotificationProvider>
      <RecipeActions recipe={recipe} gateway={gateway} onDeleted={onDeleted} />
    </NotificationProvider></SessionProvider></MemoryRouter>);
    const trigger = await screen.findByRole('button', { name: /Удалить рецепт «/ });
    const dialog = container.querySelector('dialog')!;
    dialog.showModal = () => dialog.setAttribute('open', '');
    dialog.close = () => dialog.removeAttribute('open');
    fireEvent.click(trigger);
    expect(screen.getByRole('button', { name: 'Отмена' })).toHaveFocus();
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    expect(trigger).toHaveFocus();
    expect(gateway.deleteRecipe).not.toHaveBeenCalled();
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('button', { name: /^Удалить рецепт$/ }));
    await waitFor(() => expect(onDeleted).toHaveBeenCalledOnce());
    expect(gateway.deleteRecipe).toHaveBeenCalledWith(recipe.id);
  });
});
