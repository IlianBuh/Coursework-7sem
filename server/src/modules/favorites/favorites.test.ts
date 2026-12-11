import { expect, it, vi } from 'vitest';
import { FavoriteService } from './index.js';

it('передаёт владельца каждой операции и отличает отсутствие рецепта при добавлении', async () => {
  const repo = { list: vi.fn().mockResolvedValue([]), save: vi.fn().mockResolvedValue(false), remove: vi.fn() };
  const service = new FavoriteService(repo);
  await expect(service.list(5)).resolves.toEqual([]);
  await expect(service.save(5, 17)).rejects.toMatchObject({ status: 404 });
  repo.save.mockResolvedValue(true);
  await expect(service.save(5, 17)).resolves.toBeUndefined();
  await service.remove(5, 17);
  await service.remove(5, 17);
  expect(repo.remove.mock.calls).toEqual([[5, 17], [5, 17]]);
});
