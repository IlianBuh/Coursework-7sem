import { describe, expect, it, vi } from 'vitest';
import { parseSearch } from '../../platform/contracts.js';
import { CatalogService, type RecipeReadRepository } from './index.js';

describe('каталог', () => {
  it('передаёт нормализованные условия и пользователя в независимый репозиторий', async () => {
    const list = vi.fn<RecipeReadRepository['list']>().mockResolvedValue({ items: [], total: 17, page: 9 });
    const service = new CatalogService({
      list, get: vi.fn(), listMine: vi.fn(), listCategories: vi.fn(),
    });
    const criteria = parseSearch({ q: '  Яблоко%_  ', ingredients: ' Яйцо, ,молоко,яйцо ', page: '9', limit: '100' });
    await expect(service.list(criteria, 4)).resolves.toEqual({ items: [], total: 17, page: 9 });
    expect(list).toHaveBeenCalledWith({
      q: 'Яблоко%_', ingredients: ['яйцо', 'молоко'], sort: 'created_at', order: 'desc', page: 9, limit: 50,
    }, 4);
  });

  it('отличает ошибку типов, перечисления и числовой границы', () => {
    expect(() => parseSearch({ page: 'x' })).toThrow(expect.objectContaining({ status: 400 }));
    expect(() => parseSearch({ sort: 'elsewhere' })).toThrow(expect.objectContaining({ status: 400 }));
    expect(() => parseSearch({ page: '0' })).toThrow(expect.objectContaining({ status: 422 }));
  });

  it('возвращает 404 для отсутствующего рецепта', async () => {
    const service = new CatalogService({ list: vi.fn(), get: vi.fn().mockResolvedValue(null),
      listMine: vi.fn(), listCategories: vi.fn() });
    await expect(service.get(11, null)).rejects.toMatchObject({ status: 404 });
  });
});
