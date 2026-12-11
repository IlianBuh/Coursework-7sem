import { describe, expect, it, vi } from 'vitest';
import { parseRecipeInput } from '../../platform/contracts.js';
import { RecipeWriter, type RecipeWriteRepository } from './index.js';

const draft = { title: 'Овощной суп', categoryId: 2, cookingTime: 50, servings: 1,
  ingredients: [{ name: ' Морковь ', quantity: ' 2 шт. ' }], steps: [{ instruction: 'Нарежьте морковь.' }] };

function fixture(owner: number | null) {
  const repo: RecipeWriteRepository = {
    lockOwner: vi.fn().mockResolvedValue(owner), categoryExists: vi.fn().mockResolvedValue(true),
    create: vi.fn(), replace: vi.fn(), delete: vi.fn(),
  };
  return { repo, service: new RecipeWriter({ run: work => work(repo) }) };
}

describe('запись рецепта', () => {
  it('различает структурные ошибки и нарушения полей', () => {
    expect(() => parseRecipeInput({ ...draft, cookingTime: '50' })).toThrow(expect.objectContaining({ status: 400 }));
    expect(() => parseRecipeInput({ ...draft, cookingTime: 1441 })).toThrow(expect.objectContaining({ status: 422 }));
    expect(parseRecipeInput(draft).ingredients).toEqual([{ name: 'морковь', quantity: '2 шт.' }]);
  });

  it('возвращает путь ошибки дублированного нормализованного ингредиента', () => {
    expect(() => parseRecipeInput({ ...draft, ingredients: [...draft.ingredients, { name: 'морковь', quantity: '1 г' }] }))
      .toThrow(expect.objectContaining({ status: 422, fields: [expect.objectContaining({ path: 'ingredients[1].name' })] }));
  });

  it('передаёт владельца из сессии, проверяет категорию и сохраняет нормализованный агрегат', async () => {
    const { repo, service } = fixture(null);
    const input = parseRecipeInput(draft);
    await service.create(7, input);
    expect(repo.categoryExists).toHaveBeenCalledWith(2);
    expect(repo.create).toHaveBeenCalledWith(7, input, undefined);
  });

  it('разрешает удаление отсутствующего, запрещает чужое и разрешает своё', async () => {
    const absent = fixture(null);
    await expect(absent.service.delete(5, 1)).resolves.toBeUndefined();
    expect(absent.repo.delete).not.toHaveBeenCalled();
    const foreign = fixture(3);
    await expect(foreign.service.delete(5, 1)).rejects.toMatchObject({ status: 403 });
    expect(foreign.repo.delete).not.toHaveBeenCalled();
    await foreign.service.delete(5, 3);
    expect(foreign.repo.delete).toHaveBeenCalledWith(5);
  });
});
