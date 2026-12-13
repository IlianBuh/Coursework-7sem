import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const demoEmail = 'demo-a@vkusnyashka.test';
const demoPassword = 'demo-password-1';

async function login(page: Page, email: string, password: string) {
  const form = page.locator('main');
  await form.getByLabel('Электронная почта', { exact: true }).fill(email);
  await form.getByLabel('Пароль', { exact: true }).fill(password);
  await form.getByRole('button', { name: 'Войти', exact: true }).click();
}

async function register(page: Page) {
  const email = `e2e-${randomUUID()}@vkusnyashka.test`;
  const password = 'test-password-1';
  await page.goto('/register');
  const form = page.locator('main');
  await form.getByLabel('Имя', { exact: true }).fill('Анна Тестова');
  await form.getByLabel('Электронная почта', { exact: true }).fill(email);
  await form.getByLabel('Пароль', { exact: true }).fill(password);
  await form.getByRole('button', { name: 'Создать аккаунт' }).click();
  await expect(page).toHaveURL(/\/cabinet\/my$/);
  return { email, password };
}

test('каталог, карточка и переходы без горизонтального переполнения', async ({ page }) => {
  for (const width of [1440, 768, 360]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Каталог рецептов' })).toBeVisible();
    await expect(page.locator('.vk-tile')).toHaveCount(12);
    await expect.poll(() => page.locator('.vk-hero-image img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

    if (width === 360) {
      const sort = page.getByLabel('Сортировка', { exact: true });
      const order = page.getByLabel('Порядок', { exact: true });
      await expect(sort).toBeVisible();
      await expect(order).toBeVisible();
      expect((await sort.boundingBox())?.y).toBe((await order.boundingBox())?.y);
      const filters = page.getByRole('button', { name: 'Фильтры', exact: true });
      await expect(filters).toBeVisible();
      await expect(filters).toHaveAttribute('aria-expanded', 'false');
      await expect(page.getByLabel('Категория')).toBeHidden();
      await filters.click();
      await expect(page.getByLabel('Категория')).toBeVisible();
    }

    const pagination = page.getByRole('navigation', { name: 'Страницы каталога' });
    await pagination.getByRole('button', { name: '2', exact: true }).click();
    await expect(page).toHaveURL(/\?page=2$/);
    await expect(page.locator('.vk-tile')).toHaveCount(1);
    await page.locator('.vk-tile h3 a').click();
    await expect(page).toHaveURL(/\/recipes\/\d+$/);
    await expect(page.getByRole('heading', { name: 'Ингредиенты' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Приготовление' })).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.getByRole('link', { name: /К каталогу/ }).click();
    await expect(page).toHaveURL(/\?page=2$/);
  }
});

test('форма и все вкладки кабинета доступны на трёх ширинах', async ({ page }) => {
  await page.goto('/login');
  await login(page, demoEmail, demoPassword);
  await expect(page).toHaveURL(/\/cabinet\/my$/);
  for (const width of [1440, 768, 360]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [path, heading, control] of [
      ['/recipes/new', 'Новый рецепт', 'Сохранить рецепт'],
      ['/cabinet/my', 'Мои рецепты', '+ Новый рецепт'],
      ['/cabinet/favorites', 'Избранное', 'Профиль'],
      ['/cabinet/profile', 'Смена пароля', 'Сохранить имя'],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
      await expect(page.getByText(control, { exact: true }).filter({ visible: true }).first()).toBeVisible();
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
  }
});

test('гостевой переход на вход и сохранение рецепта в избранное', async ({ page }) => {
  await page.goto('/');
  const link = page.locator('.vk-tile h3 a').first();
  const title = await link.innerText();
  await link.click();
  const recipePath = new URL(page.url()).pathname;
  const detail = page.locator('main');
  await detail.getByRole('button', { name: 'В избранное', exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByText('Войдите, чтобы продолжить.')).toBeVisible();
  await login(page, demoEmail, demoPassword);
  await expect.poll(() => new URL(page.url()).pathname).toBe(recipePath);
  await expect(detail.getByRole('heading', { name: title })).toBeVisible();

  const recipeId = recipePath.split('/').at(-1);
  const favorite = detail.getByRole('button', { name: /^(В избранное|Убрать из избранного)$/ });
  const before = await favorite.getAttribute('aria-pressed') === 'true';
  try {
    if (before) {
      await favorite.click();
      await expect(favorite).toHaveAttribute('aria-pressed', 'false');
    }
    await favorite.click();
    await expect(favorite).toHaveAttribute('aria-pressed', 'true');
    await page.goto('/cabinet/favorites');
    const card = page.locator('.vk-tile').filter({ has: page.getByRole('heading', { name: title }) });
    await expect(card).toBeVisible();
    await card.getByRole('button', { name: `Убрать из избранного: ${title}` }).click();
    await expect(card).toHaveCount(0);
  } finally {
    const path = `/api/v1/favorites/${recipeId}`;
    const response = before ? await page.request.put(path) : await page.request.delete(path);
    expect(response.ok()).toBe(true);
  }
});

test('проверяет и сохраняет форму, редактирует рецепт и отменяет удаление с клавиатуры', async ({ page }) => {
  await register(page);
  await page.goto('/recipes/new');
  await expect(page.getByRole('heading', { name: 'Новый рецепт' })).toBeVisible();
  const save = page.getByRole('button', { name: 'Сохранить рецепт' });
  await save.click();
  await expect(page.getByLabel('Название', { exact: true })).toHaveAttribute('aria-invalid', 'true');

  const name = `Рецепт проверки ${randomUUID().slice(0, 8)}`;
  await page.getByLabel('Название', { exact: true }).fill(name);
  await page.getByLabel('Категория', { exact: true }).selectOption({ label: 'Супы' });
  await page.getByLabel('Время, мин.', { exact: true }).fill('40');
  await page.getByLabel('Порции', { exact: true }).fill('3');
  await page.getByRole('button', { name: /Добавить ингредиент/ }).click();
  await page.getByLabel('Ингредиент', { exact: true }).nth(1).fill('Картофель');
  await page.getByLabel('Количество', { exact: true }).nth(1).fill('2 шт.');
  await page.getByRole('button', { name: 'Удалить ингредиент 1', exact: true }).click();
  await expect(page.getByLabel('Ингредиент', { exact: true })).toHaveValue('Картофель');
  await page.getByRole('textbox', { name: 'Шаг 1', exact: true }).fill('Нарежьте картофель и положите в воду.');
  await page.getByLabel('Фото блюда', { exact: true }).setInputFiles('public/demo/soup.webp');
  await expect(page.getByRole('img', { name: 'Фото блюда', exact: true })).toHaveAttribute('src', /^blob:/);

  let release!: () => void;
  const delay = new Promise<void>((resolve) => { release = resolve; });
  const createPath = '**/api/v1/recipes';
  await page.route(createPath, async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    await delay;
    await route.fulfill({
      status: 422,
      json: {
        error: {
          code: 'VALIDATION_FAILED',
          message: 'Проверьте поля рецепта.',
          fields: [{ path: 'ingredients[0].quantity', message: 'Уточните количество.' }],
        },
      },
    });
  });
  try {
    await save.click();
    await expect(page.getByRole('button', { name: 'Сохраняем…' })).toBeDisabled();
  } finally {
    release();
  }
  await expect(page.getByText('Уточните количество.', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Название', { exact: true })).toHaveValue(name);
  await expect(page.getByLabel('Ингредиент', { exact: true })).toHaveValue('Картофель');
  await page.unroute(createPath);
  await page.route(createPath, route => route.request().method() === 'POST' ? route.abort() : route.continue());
  await save.click();
  await expect(page.getByText('Не удалось связаться с сервером. Проверьте подключение.', { exact: true }).first()).toBeVisible();
  await expect(page.getByLabel('Название', { exact: true })).toHaveValue(name);
  await expect(page.getByRole('img', { name: 'Фото блюда', exact: true })).toHaveAttribute('src', /^blob:/);
  await page.unroute(createPath);
  await save.click();

  await expect(page.getByRole('heading', { name })).toBeVisible();
  const recipePath = new URL(page.url()).pathname;
  try {
    const photo = page.locator('.vk-detail-image img');
    await expect(photo).toHaveAttribute('src', `/api/v1${recipePath}/photo`);
    await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    await page.getByRole('link', { name: 'Изменить' }).click();
    await expect(page.getByRole('heading', { name: 'Редактирование рецепта' })).toBeVisible();
    await expect(page.getByLabel('Название', { exact: true })).toHaveValue(name);
    await page.getByLabel('Название', { exact: true }).fill(`${name} обновлён`);
    await expect(page.getByRole('img', { name: 'Фото блюда', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Удалить фото', exact: true }).click();
    await save.click();
    await expect(page.getByRole('heading', { name: `${name} обновлён` })).toBeVisible();
    await expect(photo).toHaveCount(0);

    const trigger = page.getByRole('button', { name: /^Удалить рецепт «/ });
    await trigger.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('button', { name: 'Отмена' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    const stillPresent = await page.request.get(`/api/v1${recipePath}`);
    expect(stillPresent.status()).toBe(200);

    await trigger.click();
    await dialog.getByRole('button', { name: 'Удалить рецепт', exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
    const repeated = await page.request.delete(`/api/v1${recipePath}`);
    expect(repeated.status()).toBe(204);
    expect(await repeated.text()).toBe('');
  } finally {
    await page.request.delete(`/api/v1${recipePath}`);
  }
});

test('поиск продукта заполняет редактор, а изменение рецепта приходит в открытый список уведомлений', async ({ page, browser, baseURL }) => {
  const author = await register(page);
  const readerContext = await browser.newContext({ baseURL, viewport: { width: 360, height: 900 } });
  const reader = await readerContext.newPage();
  const product = 'Ореховая паста';
  const title = `Проверка уведомлений ${author.email.slice(4, 12)}`;
  const edited = title + ' после изменения';
  let recipePath: string | undefined;
  const source = '/api/v1/products/3017620422003';
  await page.route('**' + source, route => route.fulfill({
    json: { product: { barcode: '3017620422003', name: product, url: 'https://world.openfoodfacts.org/product/3017620422003' } },
  }));
  try {
    await register(reader);
    await page.setViewportSize({ width: 360, height: 900 });
    await page.goto('/recipes/new');
    await page.getByText('Найти продукт по штрихкоду', { exact: true }).click();
    await page.getByLabel('Штрихкод', { exact: true }).fill('3017620422003');
    await page.getByRole('button', { name: 'Найти продукт', exact: true }).click();
    await expect(page.getByText(product, { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Добавить в ингредиенты' }).click();
    await expect(page.getByLabel('Ингредиент', { exact: true })).toHaveValue(product);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await page.getByLabel('Название', { exact: true }).fill(title);
    await page.getByLabel('Категория', { exact: true }).selectOption({ label: 'Десерты' });
    await page.getByLabel('Время, мин.', { exact: true }).fill('15');
    await page.getByLabel('Порции', { exact: true }).fill('2');
    await page.getByLabel('Количество', { exact: true }).fill('100 г');
    await page.getByRole('textbox', { name: 'Шаг 1', exact: true }).fill('Смешать ингредиенты.');
    await page.getByRole('button', { name: 'Сохранить рецепт' }).click();
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
    const path = new URL(page.url()).pathname;
    recipePath = path;

    await reader.goto(path);
    const favorite = reader.getByRole('button', { name: 'В избранное', exact: true });
    await favorite.click();
    await expect(reader.getByRole('button', { name: 'Убрать из избранного', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await reader.getByRole('link', { name: 'Уведомления' }).click();
    await expect(reader.getByRole('heading', { name: 'Пока нет уведомлений' })).toBeVisible();

    await page.getByRole('link', { name: 'Изменить' }).click();
    await page.getByLabel('Название', { exact: true }).fill(edited);
    await page.getByRole('button', { name: 'Сохранить рецепт' }).click();
    await expect(page.getByRole('heading', { name: edited, exact: true })).toBeVisible();
    await expect(reader.getByRole('link', { name: edited, exact: true })).toHaveAttribute('href', path, { timeout: 8000 });
    await expect(reader.getByText('Новое', { exact: true })).toBeVisible();
    await expect.poll(() => reader.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await reader.getByRole('button', { name: 'Отметить все прочитанными' }).click();
    await expect(reader.getByText('Новое', { exact: true })).toHaveCount(0);
    await reader.reload();
    await expect(reader.getByRole('link', { name: edited, exact: true })).toBeVisible();
    await expect(reader.getByText('Новое', { exact: true })).toHaveCount(0);
  } finally {
    await readerContext.close();
    if (recipePath) await page.request.delete('/api/v1' + recipePath);
  }
});

test('предпросмотр ИИ не меняет форму до подтверждения и помещает рецепт в редактор', async ({ page }) => {
  await register(page);
  await page.setViewportSize({ width: 360, height: 900 });
  await page.goto('/recipes/new');
  await page.getByLabel('Категория', { exact: true }).selectOption({ label: 'Гарниры' });
  await page.getByLabel('Название', { exact: true }).fill('Свой черновик');
  await page.locator('summary').getByText('Сгенерировать рецепт с ИИ').click();
  await page.getByLabel('Продукты для генерации').fill('рис, морковь');
  const generate = page.getByRole('button', { name: 'Создать черновик', exact: true });
  await generate.click();
  await expect(page.getByRole('alert')).toHaveText('В этой установке генерация рецептов ещё не настроена.');
  await page.route('**/api/v1/recipes/generate', async route => {
    expect(route.request().postDataJSON()).toEqual({ ingredients: ['рис', 'морковь'], categoryId: 5, servings: 2 });
    await route.fulfill({ json: { recipe: {
      title: 'Рис с морковью', categoryId: 5, servings: 2, cookingTime: 25,
      ingredients: [{ name: 'рис', quantity: '150 г' }],
      steps: [{ instruction: 'Промойте и сварите рис.' }],
    } } });
  });
  await generate.click();
  await expect(page.getByRole('heading', { name: 'Рис с морковью' })).toBeVisible();
  await expect(page.getByLabel('Название', { exact: true })).toHaveValue('Свой черновик');
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.getByRole('button', { name: 'Заменить поля черновика' }).click();
  await expect(page.getByLabel('Название', { exact: true })).toHaveValue('Рис с морковью');
  await expect(page.getByLabel('Ингредиент', { exact: true })).toHaveValue('рис');
  await expect(page.getByRole('textbox', { name: 'Шаг 1', exact: true })).toHaveValue('Промойте и сварите рис.');
  expect((await (await page.request.get('/api/v1/recipes/mine')).json()).items).toEqual([]);
});

test('смена пароля сохраняет текущий вход, отзывает старую сессию и позволяет повторно войти', async ({ page, browser, baseURL }) => {
  const { email, password } = await register(page);
  await page.goto('/cabinet/profile');
  await expect(page.getByRole('heading', { name: 'Смена пароля' })).toBeVisible();
  await page.getByLabel('Имя', { exact: true }).fill('Анна Обновлённая');
  await page.getByRole('button', { name: 'Сохранить имя' }).click();
  await expect(page.locator('header').getByText('Анна Обновлённая')).toBeVisible();

  const previousSession = await page.context().storageState();
  const next = 'test-password-2';
  await page.getByLabel('Текущий пароль', { exact: true }).fill(password);
  await page.getByLabel('Новый пароль', { exact: true }).fill(next);
  await page.getByRole('button', { name: 'Сменить пароль' }).click();
  await expect(page.getByLabel('Текущий пароль', { exact: true })).toHaveValue('');
  await expect(page).toHaveURL(/\/cabinet\/profile$/);
  const me = await page.request.get('/api/v1/auth/me');
  expect(me.status()).toBe(200);
  expect(await me.json()).toMatchObject({ user: { email, name: 'Анна Обновлённая' } });

  const staleContext = await browser.newContext({ baseURL, storageState: previousSession });
  try {
    const revoked = await staleContext.request.get('/api/v1/auth/me');
    expect(revoked.status()).toBe(401);
    const stalePage = await staleContext.newPage();
    await stalePage.goto('/cabinet/profile');
    await expect(stalePage).toHaveURL(/\/login$/);
    await expect(stalePage.getByText('Войдите, чтобы продолжить.')).toBeVisible();
    await login(stalePage, email, next);
    await expect(stalePage).toHaveURL(/\/cabinet\/profile$/);
    const restored = await staleContext.request.get('/api/v1/auth/me');
    expect(restored.status()).toBe(200);
  } finally {
    await staleContext.close();
  }
});
