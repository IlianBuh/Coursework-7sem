import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CatalogGateway, RecipePage, RecipeSummary } from '../../api';
import { CatalogScreen } from './catalog-screen';

afterEach(cleanup);

function recipe(id: number, title: string): RecipeSummary {
  return {
    id, title,
    category: { id: 2, name: 'Супы' }, author: { id: 1, name: 'Анна' },
    cookingTime: 30, servings: 2, imageUrl: null, createdAt: '2026-01-01T00:00:00Z',
  };
}

function LocationOutput() {
  const { search } = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <output aria-label="URL">{search}</output>
      <button onClick={() => void navigate(-1)}>Назад в истории</button>
    </>
  );
}

function renderCatalog(listRecipes: CatalogGateway['listRecipes'], location = '/') {
  const gateway: CatalogGateway = {
    listRecipes,
    listCategories: vi.fn(async () => [{ id: 2, name: 'Супы' }]),
  };
  return render(
    <MemoryRouter initialEntries={[location]}>
      <CatalogScreen
        gateway={gateway}
        sessionKey={null}
        renderCard={(item, reload) => (
          <div>
            <h3>{item.title}</h3>
            <button type="button" onClick={reload}>Обновить после удаления</button>
          </div>
        )}
      />
      <LocationOutput />
    </MemoryRouter>,
  );
}

describe('каталог', () => {
  it('восстанавливает фильтры из URL и сбрасывает страницу при применении поиска', async () => {
    const list = vi.fn<CatalogGateway['listRecipes']>(async ({ page = 1 }) => ({
      items: [recipe(page, 'Тыквенный суп')],
      total: 25,
      page,
    }));
    renderCatalog(list, '/?q=тыква&category=2&page=2');

    await screen.findByText('Тыквенный суп');
    expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2, category: 2, q: 'тыква' }), expect.any(AbortSignal));
    expect((screen.getByLabelText('Поиск') as HTMLInputElement).value).toBe('тыква');

    fireEvent.change(screen.getByLabelText('Поиск'), { target: { value: ' Блины ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Найти' }));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'Блины', category: 2, page: undefined }), expect.any(AbortSignal)));
    const url = new URLSearchParams(screen.getByLabelText('URL').textContent ?? '');
    expect(url.get('q')).toBe('Блины');
    expect(url.has('page')).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Назад в истории' }));
    await waitFor(() => expect((screen.getByLabelText('Поиск') as HTMLInputElement).value).toBe('тыква'));
  });

  it('открывает мобильную панель и применяет её значения вместе', async () => {
    const list = vi.fn<CatalogGateway['listRecipes']>(async () => ({ items: [], total: 0, page: 1 }));
    renderCatalog(list);

    const toggle = screen.getByRole('button', { name: 'Фильтры' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    await screen.findByRole('option', { name: 'Супы' });
    fireEvent.change(screen.getByLabelText('Ингредиенты'), { target: { value: 'Тыква, соль' } });
    fireEvent.change(screen.getByLabelText('Категория'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Время приготовления'), { target: { value: '30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Применить' }));

    await waitFor(() => expect(list).toHaveBeenLastCalledWith(
      expect.objectContaining({ ingredients: 'Тыква, соль', category: 2, maxTime: 30 }),
      expect.any(AbortSignal),
    ));
    expect(await screen.findByText('Ничего не найдено')).toBeTruthy();
  });

  it('игнорирует старый ответ даже если мок не поддерживает отмену', async () => {
    let resolveOld!: (page: RecipePage) => void;
    const pending = new Promise<RecipePage>((resolve) => { resolveOld = resolve; });
    const list = vi.fn<CatalogGateway['listRecipes']>(({ q }) => q === 'новый'
      ? Promise.resolve({ items: [recipe(1, 'Новый рецепт')], total: 1, page: 1 })
      : pending);
    renderCatalog(list);
    await waitFor(() => expect(list).toHaveBeenCalledTimes(1));
    const oldSignal = list.mock.calls[0][1]!;

    fireEvent.change(screen.getByLabelText('Поиск'), { target: { value: 'новый' } });
    fireEvent.click(screen.getByRole('button', { name: 'Найти' }));
    await screen.findByText('Новый рецепт');
    expect(oldSignal.aborted).toBe(true);

    await act(async () => resolveOld({ items: [recipe(2, 'Устаревший рецепт')], total: 1, page: 1 }));
    expect(screen.queryByText('Устаревший рецепт')).toBeNull();
    expect(screen.getByText('Новый рецепт')).toBeTruthy();
  });

  it('возвращается на предыдущую страницу после удаления последней карточки', async () => {
    let removed = false;
    const list = vi.fn<CatalogGateway['listRecipes']>(async ({ page = 1 }) => ({
      items: page === 2 ? (removed ? [] : [recipe(2, 'Последняя карточка')]) : [recipe(1, 'Первая страница')],
      total: removed ? 12 : 13,
      page,
    }));
    renderCatalog(list, '/?page=2');
    await screen.findByText('Последняя карточка');
    removed = true;
    fireEvent.click(screen.getByRole('button', { name: 'Обновить после удаления' }));

    expect(await screen.findByText('Первая страница')).toBeTruthy();
    expect(screen.getByLabelText('URL').textContent).toBe('');
  });

  it('повторяет загрузку после ошибки', async () => {
    const list = vi.fn<CatalogGateway['listRecipes']>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ items: [recipe(1, 'Сырники')], total: 1, page: 1 });
    renderCatalog(list);
    expect(await screen.findByRole('alert')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
    expect(await screen.findByText('Сырники')).toBeTruthy();
  });
});
