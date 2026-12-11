import { expect, it, vi } from 'vitest';
import { createApi } from './index';

it('игнорирует тело при 204, передаёт 422 в форму и устанавливает same-origin', async () => {
  const transport = vi.fn<typeof fetch>();
  const removed = new Response(null, { status: 204 });
  const decode = vi.spyOn(removed, 'json');
  transport.mockResolvedValueOnce(removed).mockResolvedValueOnce(new Response(JSON.stringify({
    error: { code: 'VALIDATION_FAILED', message: 'Проверьте данные', fields: [{ path: 'name', message: 'Введите имя' }] },
  }), { status: 422 }));
  const api = createApi(transport);
  await expect(api.deleteRecipe(5)).resolves.toBeUndefined();
  expect(decode).not.toHaveBeenCalled();
  expect(transport).toHaveBeenNthCalledWith(1, '/api/v1/recipes/5', expect.objectContaining({ credentials: 'same-origin', method: 'DELETE' }));
  await expect(api.updateName('')).rejects.toMatchObject({
    status: 422, fields: [{ path: 'name', message: 'Введите имя' }],
  });
});
