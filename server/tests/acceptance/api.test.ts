import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { Server } from 'node:http';
import bcrypt from 'bcryptjs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/bootstrap/app.js';
import { migrate } from '../../src/db/migrations.js';
import { JwtTokenCodec, newSession, SystemClock } from '../../src/platform/credentials.js';
import { PostgresDatabase, type SqlExecutor } from '../../src/platform/database.js';
import type {
  ProductLookup, RecipeDetail, RecipeInput, RecipeList, RecipeNoticeList, RecipePage, User,
} from '../../src/platform/openapi.generated.js';
import { sessionCookieName, sessionSeconds } from '../../src/platform/session.js';
import { insertSession } from '../../src/platform/session-store.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
if (process.env.CI === '1' && !databaseUrl) throw new Error('В QA требуется TEST_DATABASE_URL');

const jwtSecret = 'isolated-api-acceptance-secret-for-testing';
const tokens = new JwtTokenCodec(jwtSecret);
const clock = new SystemClock();
const password = 'старый пароль для тестов';
const replacement = 'другой пароль для тестов';
const aiPath = '/recipes/generate';
const aiDraft = {
  title: 'Гречка с морковью', description: 'Гарнир на каждый день', cookingTime: 25,
  ingredients: [{ name: 'гречка', quantity: '150 г' }, { name: 'морковь', quantity: '1 шт.' }],
  steps: [{ instruction: 'Промойте и сварите крупу.' }, { instruction: 'Добавьте предварительно обжаренную морковь.' }],
};
const schema = 'acceptance_' + randomUUID().replaceAll('-', '');

interface ApiError {
  error: { code: string; message: string; fields?: { path: string; message: string }[] };
}

interface Fixture {
  a: User;
  b: User;
  aCookie: string;
  bCookie: string;
  omelet: number;
  pancakes: number;
  salad: number;
}

const draft: RecipeInput = {
  title: 'Домашние оладьи',
  categoryId: 1,
  description: 'Готовятся к завтраку',
  cookingTime: 25,
  servings: 2,
  ingredients: [{ name: '  Яйцо  ', quantity: ' 2 шт. ' }, { name: 'мука', quantity: '100 г' }],
  steps: [{ instruction: ' Смешать продукты ' }, { instruction: ' Обжарить оладьи ' }],
};

let admin: PostgresDatabase | undefined;
let db: PostgresDatabase;
let server: Server | undefined;
let origin: string;
let hash: string;
let fixture: Fixture;

async function seedRecipe(connection: SqlExecutor, userId: number, title: string, categoryId: number, minutes: number, ingredients: string[]) {
  const { rows } = await connection.query<{ id: number }>(
    'INSERT INTO recipes(user_id, category_id, title, cooking_time, servings) VALUES ($1, $2, $3, $4, 2) RETURNING id',
    [userId, categoryId, title, minutes],
  );
  const id = rows[0]!.id;
  for (const [index, ingredient] of ingredients.entries()) {
    const item = await connection.query<{ id: number }>(
      'INSERT INTO ingredients(name) VALUES ($1) ON CONFLICT(name) DO UPDATE SET name = EXCLUDED.name RETURNING id',
      [ingredient],
    );
    await connection.query(
      'INSERT INTO recipe_ingredients(recipe_id, ingredient_id, quantity, position) VALUES ($1, $2, $3, $4)',
      [id, item.rows[0]!.id, '1 порция', index + 1],
    );
  }
  await connection.query(
    "INSERT INTO recipe_steps(recipe_id, instruction, position) VALUES ($1, 'Подать блюдо', 2), ($1, 'Смешать продукты', 1)",
    [id],
  );
  return id;
}

async function seedSession(connection: SqlExecutor, userId: number) {
  const session = newSession(clock);
  await insertSession(connection, userId, session);
  return sessionCookieName + '=' + tokens.sign({ userId, sessionId: session.id }, session);
}

async function seedFixture(): Promise<Fixture> {
  return db.transaction(async connection => {
    await connection.query('TRUNCATE users, ingredients RESTART IDENTITY CASCADE');
    const { rows } = await connection.query<User>(
      "INSERT INTO users(name, email, password_hash) VALUES ('Анна', 'anna@example.test', $1), ('Борис', 'boris@example.test', $1) RETURNING id, name, email",
      [hash],
    );
    const [a, b] = [rows[0]!, rows[1]!];
    return {
      a, b,
      aCookie: await seedSession(connection, a.id),
      bCookie: await seedSession(connection, b.id),
      omelet: await seedRecipe(connection, a.id, 'Омлет', 1, 10, ['яйцо', 'молоко']),
      pancakes: await seedRecipe(connection, b.id, 'Блины', 6, 30, ['яйцо', 'молоко', 'мука']),
      salad: await seedRecipe(connection, a.id, 'Овощной салат', 3, 15, ['огурец', 'помидор']),
    };
  });
}

interface ApiOptions {
  method?: string;
  cookie?: string;
  json?: unknown;
  raw?: string;
  multipart?: FormData;
}

async function api<T = unknown>(path: string, { method = 'GET', cookie, json, raw, multipart }: ApiOptions = {}) {
  const body = multipart ?? raw ?? (json === undefined ? undefined : JSON.stringify(json));
  const headers = new Headers();
  if (cookie) headers.set('Cookie', cookie);
  if (body !== undefined && !multipart) headers.set('Content-Type', 'application/json');
  const response = await fetch(origin + '/api/v1' + path, { method, headers, body, signal: AbortSignal.timeout(10_000) });
  const text = await response.text();
  return { response, text, data: (text === '' ? undefined : JSON.parse(text)) as T };
}

function cookieFrom(response: Response): string {
  const value = response.headers.get('Set-Cookie')?.split(';')[0];
  if (!value) throw new Error('В ответе нет cookie сессии');
  return value;
}

async function reject(path: string, options: ApiOptions, status: number, code: string, field?: string) {
  const result = await api<ApiError>(path, options);
  expect(result.response.status).toBe(status);
  expect(result.data.error.code).toBe(code);
  if (field) expect(result.data.error.fields).toContainEqual(expect.objectContaining({ path: field }));
  return result;
}

const register = (overrides = {}) => api<{ user: User }>('/auth/register', {
  method: 'POST', json: { name: ' Мария ', email: ' Maria@Example.test ', password, ...overrides },
});
const signIn = (email: string, credentials = password) => api<{ user: User }>('/auth/login', {
  method: 'POST', json: { email, password: credentials },
});
const getRecipe = (id: number, cookie?: string) => api<{ recipe: RecipeDetail }>('/recipes/' + id, { cookie });
const getPage = (parameters: Record<string, string> = {}, cookie?: string) =>
  api<RecipePage>('/recipes?' + new URLSearchParams(parameters), { cookie });
const createRecipe = (json: unknown = draft, cookie = fixture.aCookie) =>
  api<{ recipe: RecipeDetail }>('/recipes', { method: 'POST', cookie, json });
const replaceRecipe = (id: number, json: unknown, cookie = fixture.aCookie) =>
  api<{ recipe: RecipeDetail }>('/recipes/' + id, { method: 'PUT', cookie, json });
const deleteRecipe = (id: number, cookie = fixture.aCookie) => api('/recipes/' + id, { method: 'DELETE', cookie });
const setFavorite = (id: number, cookie = fixture.aCookie) => api('/favorites/' + id, { method: 'PUT', cookie });
const removeFavorite = (id: number, cookie = fixture.aCookie) => api('/favorites/' + id, { method: 'DELETE', cookie });
const getFavorites = (cookie = fixture.aCookie) => api<RecipeList>('/favorites', { cookie });
const verifySession = (cookie: string) => api<{ user: User }>('/auth/me', { cookie });
const changePassword = (currentPassword: string, newPassword: string, cookie = fixture.aCookie) =>
  api<{ ok: boolean }>('/profile/password', { method: 'POST', cookie, json: { currentPassword, newPassword } });
const favoriteCount = async (id: number) =>
  (await db.query<{ count: number }>('SELECT count(*)::integer AS count FROM favorites WHERE recipe_id = $1', [id])).rows[0]!.count;
const titles = ({ items }: RecipeList) => items.map(item => item.title);

function recipeWithPhoto(input: RecipeInput, bytes: Uint8Array<ArrayBuffer>, type = 'image/png') {
  const form = new FormData();
  form.set('recipe', JSON.stringify(input));
  form.set('photo', new Blob([bytes], { type }), 'dish.png');
  return form;
}

const png = Uint8Array.from(Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0ioAAAAASUVORK5CYII=',
  'base64',
));
const replacementPng = Uint8Array.from(Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL1WQAAAABJRU5ErkJggg==',
  'base64',
));

describe.skipIf(!databaseUrl)('REST API и PostgreSQL', () => {
  beforeAll(async () => {
    admin = new PostgresDatabase(databaseUrl!);
    await admin.query('CREATE SCHEMA ' + schema);
    const scopedUrl = new URL(databaseUrl!);
    scopedUrl.searchParams.set('options', '-c search_path=' + schema);
    db = new PostgresDatabase(scopedUrl.href);
    await migrate(db);
    hash = await bcrypt.hash(password, 4);
    const productTransport: typeof fetch = async input => {
      const url = new URL(String(input));
      expect(url.origin).toBe('https://world.openfoodfacts.org');
      expect(url.searchParams.get('fields')).toBe('product_name_ru,product_name');
      const code = url.pathname.split('/').at(-1);
      if (code === '00000000') return new Response(null, { status: 404 });
      if (code === '12345678') return new Response(null, { status: 503 });
      return Response.json({ status: 1, product: { product_name_ru: 'Ореховая паста', product_name: 'Nutella' } });
    };
    const generationTransport: typeof fetch = async (url, init) => {
      expect(url).toBe('https://api.cohere.com/v2/chat');
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer test-key');
      expect(init?.redirect).toBe('error');
      const request = JSON.parse(String(init?.body));
      expect(request.model).toBe('command-a-03-2025');
      expect(request.safety_mode).toBe('STRICT');
      expect(request.response_format).toMatchObject({
        type: 'json_object', schema: { required: ['recipe'], additionalProperties: false },
      });
      expect(request.tools).toBeUndefined();
      const input = JSON.parse(request.messages[1].content);
      expect(input).toEqual({ ingredients: expect.any(Array), category: 'Гарниры', servings: 2 });
      if (input.ingredients.includes('рис')) return new Response(null, { status: 429 });
      const recipe = input.ingredients.includes('пшено') ? { ...aiDraft, steps: [] } : aiDraft;
      return Response.json({ finish_reason: 'COMPLETE', message: { content: [{ type: 'text', text: JSON.stringify({ recipe }) }] } });
    };
    server = createApp({ db, cookieSecure: true, jwtSecret, productTransport,
      openRouterApiKey: 'unused-openrouter-test-key', cohereApiKey: 'test-key', generationTransport }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Не получен TCP-адрес API');
    origin = 'http://127.0.0.1:' + address.port;
  }, 20_000);

  beforeEach(async () => { fixture = await seedFixture(); });

  it('проверяет маршрут Cohere, черновик и лимиты без публикации рецепта', async () => {
    const request = { method: 'POST', json: { categoryId: 5, servings: 2, ingredients: ['гречка', 'морковь'] } };
    await reject(aiPath, request, 401, 'AUTH_REQUIRED');
    const author = { ...request, cookie: fixture.aCookie };
    await reject(aiPath, { ...author, json: { ...request.json, email: fixture.a.email } }, 400, 'INVALID_REQUEST');
    await reject(aiPath, { ...author, json: { ...request.json, ingredients: ['https://example.test'] } }, 422, 'VALIDATION_FAILED', 'ingredients');
    const before = (await api('/recipes/mine', { cookie: fixture.aCookie })).data;
    const result = await api(aiPath, author);
    expect(result.response.status).toBe(200);
    expect(result.data).toEqual({ recipe: { ...aiDraft, categoryId: 5, servings: 2 } });
    expect((await api('/recipes/mine', { cookie: fixture.aCookie })).data).toEqual(before);
    await reject(aiPath, author, 429, 'GENERATION_LIMIT');
    await reject(aiPath, { ...request, json: { ...request.json, ingredients: ['рис'] }, cookie: fixture.bCookie }, 429, 'GENERATION_LIMIT');
    const third = await register({ email: 'recipe-generation@example.test' });
    await reject(aiPath, {
      ...request, json: { ...request.json, ingredients: ['пшено'] }, cookie: cookieFrom(third.response),
    }, 502, 'INVALID_GENERATED_RECIPE');
  });

  it('проверяет доступ и формат штрихкода, преобразует ответ справочника и обрабатывает его сбой', async () => {
    const path = '/products/3017620422003';
    const options = { cookie: fixture.aCookie };
    await reject(path, {}, 401, 'AUTH_REQUIRED');
    await reject('/products/invalid', options, 422, 'VALIDATION_FAILED', 'barcode');
    expect((await api<ProductLookup>(path, options)).data.product).toMatchObject({
      barcode: '3017620422003', name: 'Ореховая паста', url: 'https://world.openfoodfacts.org/product/3017620422003',
    });
    expect((await api<ProductLookup>('/products/00000000', options)).data.product).toBeNull();
    await reject('/products/12345678', options, 503, 'PRODUCT_SOURCE_UNAVAILABLE');
  });

  it('создаёт уведомление только получателю при успешном изменении и доставляет его через SSE', async () => {
    const recipient = { cookie: fixture.bCookie };
    const author = { cookie: fixture.aCookie };
    await reject('/notifications', {}, 401, 'AUTH_REQUIRED');
    await reject('/notifications/events', {}, 401, 'AUTH_REQUIRED');
    await reject('/notifications/read', { method: 'POST' }, 401, 'AUTH_REQUIRED');
    expect((await setFavorite(fixture.omelet, fixture.bCookie)).response.status).toBe(200);
    expect((await setFavorite(fixture.omelet, fixture.aCookie)).response.status).toBe(200);
    const invalid = await replaceRecipe(fixture.omelet, { ...draft, categoryId: 99 });
    expect(invalid.response.status).toBe(422);
    expect((await api<RecipeNoticeList>('/notifications', recipient)).data).toEqual({ unread: 0, items: [] });

    const stream = await fetch(origin + '/api/v1/notifications/events', {
      headers: { Cookie: fixture.bCookie }, signal: AbortSignal.timeout(8500),
    });
    expect(stream.headers.get('content-type')).toMatch(/text\/event-stream/);
    const reader = stream.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const readList = async (): Promise<RecipeNoticeList> => {
      while (!buffer.includes('\n\n')) {
        const chunk = await reader.read();
        if (chunk.done) throw new Error('Поток закрылся до получения уведомлений');
        buffer += decoder.decode(chunk.value, { stream: true });
      }
      const end = buffer.indexOf('\n\n');
      const frame = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const line = frame.split('\n').find(value => value.startsWith('data: '));
      if (!line) throw new Error('Получено событие без данных');
      return JSON.parse(line.slice(6)) as RecipeNoticeList;
    };
    try {
      expect((await readList()).unread).toBe(0);
      expect((await replaceRecipe(fixture.omelet, draft)).response.status).toBe(200);
      const live = await readList();
      expect(live.unread).toBe(1);
      expect(live.items).toMatchObject([{ recipeId: fixture.omelet, title: draft.title, read: false }]);
      expect((await api<RecipeNoticeList>('/notifications', author)).data.items).toEqual([]);
      expect((await api<RecipeNoticeList>('/notifications', recipient)).data).toEqual(live);
      expect((await api('/notifications/read', { ...recipient, method: 'POST' })).response.status).toBe(204);
      expect((await deleteRecipe(fixture.omelet)).response.status).toBe(204);
      const saved = (await api<RecipeNoticeList>('/notifications', recipient)).data;
      expect(saved.unread).toBe(0);
      expect(saved.items).toMatchObject([{ recipeId: null, title: draft.title, read: true }]);
    } finally {
      await reader.cancel();
    }
  }, 12_000);

  afterAll(async () => {
    try {
      if (server?.listening) await new Promise<void>((resolve, reject) => {
        server!.close(error => error ? reject(error) : resolve());
      });
    } finally {
      try {
        await db?.close();
      } finally {
        if (admin) {
          try { await admin.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE'); }
          finally { await admin.close(); }
        }
      }
    }
  }, 20_000);

  it('ТК-1 регистрирует пользователя и устанавливает рабочую сессию', async () => {
    const result = await register();
    expect(result.response.status).toBe(201);
    expect(result.data.user).toEqual({ id: expect.any(Number), name: 'Мария', email: 'maria@example.test' });
    expect((await verifySession(cookieFrom(result.response))).data.user).toEqual(result.data.user);
  });

  it('ТК-2 возвращает 409 для уже зарегистрированной нормализованной почты', async () => {
    const result = await register({ email: ' ANNA@Example.test ' });
    expect(result.response.status).toBe(409);
    const { rows } = await db.query('SELECT id FROM users WHERE email = $1', [fixture.a.email]);
    expect(rows).toEqual([{ id: fixture.a.id }]);
  });

  it('ТК-3 отличает структуру регистрации от ограничений имени и почты', async () => {
    const result = await register({ name: 'Я', email: 'без адреса' });
    expect(result.response.status).toBe(422);
    expect(result.data).toMatchObject({ error: { code: 'VALIDATION_FAILED', fields: [
      expect.objectContaining({ path: 'name' }), expect.objectContaining({ path: 'email' }),
    ] } });
    await reject('/auth/register', { method: 'POST', json: { name: 18, email: 'marie@example.test', password } }, 400, 'INVALID_REQUEST', 'name');
    await reject('/auth/register', { method: 'POST', raw: '{"name":' }, 400, 'INVALID_REQUEST');
  });

  it('ТК-4 проверяет минимальную длину и байты UTF-8 пароля', async () => {
    for (const invalid of ['короток', 'ы'.repeat(37)]) {
      const { response, data } = await register({ password: invalid });
      expect(response.status).toBe(422);
      expect(data).toMatchObject({ error: { fields: [expect.objectContaining({ path: 'password' })] } });
    }
  });

  it('ТК-5 выполняет вход и выдаёт рабочую cookie', async () => {
    const result = await signIn(' ANNA@EXAMPLE.TEST ');
    expect(result.response.status).toBe(200);
    expect(result.data.user).toEqual(fixture.a);
    expect((await verifySession(cookieFrom(result.response))).data.user).toEqual(fixture.a);
  });

  it('ТК-6 выдаёт одинаковый ответ для неизвестной почты и неправильного пароля', async () => {
    const invalid = await signIn(fixture.a.email, 'неправильный пароль');
    const unknown = await signIn('unknown@example.test');
    expect([invalid.response.status, unknown.response.status]).toEqual([401, 401]);
    expect(invalid.data).toEqual(unknown.data);
  });

  it('ТК-7 отклоняет отсутствующий, просроченный и отдельно подписанный JWT', async () => {
    const expired = newSession({ now: () => new Date(Date.now() - (sessionSeconds + 60) * 1000) });
    await insertSession(db, fixture.a.id, expired);
    const expiredCookie = sessionCookieName + '=' + tokens.sign({ userId: fixture.a.id, sessionId: expired.id }, expired);
    const session = newSession(clock);
    const otherTokens = new JwtTokenCodec('identity-fixture-separate-secret-1234');
    const mismatchedCookie = sessionCookieName + '=' + otherTokens.sign({ userId: fixture.a.id, sessionId: session.id }, session);
    for (const cookie of [undefined, expiredCookie, mismatchedCookie]) {
      const result = await reject('/auth/me', { cookie }, 401, 'AUTH_REQUIRED');
      expect(result.response.headers.get('WWW-Authenticate')).toMatch(/^Session /);
    }
  });

  it('ТК-8 задаёт атрибуты cookie и срок семь суток в HTTPS-конфигурации', async () => {
    const { response } = await signIn(fixture.a.email);
    const cookie = response.headers.get('Set-Cookie') ?? '';
    expect(cookie).toMatch(/; HttpOnly/i);
    expect(cookie).toMatch(/; SameSite=Lax/i);
    expect(cookie).toMatch(/; Secure(?:;|$)/i);
    expect(cookie).toMatch(/; Path=\/(?:;|$)/i);
    expect(cookie).toContain('Max-Age=' + sessionSeconds);
    const principal = tokens.verify(cookieFrom(response).slice(sessionCookieName.length + 1), clock.now());
    const session = await db.query<{ seconds: string }>(
      'SELECT extract(epoch FROM expires_at - created_at) AS seconds FROM auth_sessions WHERE id = $1',
      [principal!.sessionId],
    );
    expect(Number(session.rows[0]?.seconds)).toBe(sessionSeconds);
  });

  it('ТК-9 очищает cookie и отзывает только текущую сессию', async () => {
    const second = await seedSession(db, fixture.a.id);
    const result = await api('/auth/logout', { method: 'POST', cookie: fixture.aCookie });
    expect(result.response.status).toBe(200);
    expect(result.response.headers.get('Set-Cookie')).toMatch(/^vkusnyashka_session=;.*Expires=/i);
    await reject('/auth/me', { cookie: fixture.aCookie }, 401, 'AUTH_REQUIRED');
    expect((await verifySession(second)).response.status).toBe(200);
  });

  it('ТК-10 хранит только bcrypt-хэш и исключает его из ответов API', async () => {
    const result = await register();
    expect(result.response.status).toBe(201);
    expect(Object.keys(result.data.user).sort()).toEqual(['email', 'id', 'name']);
    const { rows } = await db.query<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = $1', [result.data.user.id]);
    expect(rows[0]?.password_hash).toMatch(/^\$2[aby]\$/);
    expect(rows[0]?.password_hash).not.toBe(password);
    expect(await bcrypt.compare(password, rows[0]!.password_hash)).toBe(true);
  });

  it('ТК-11 меняет имя только владельцу сессии', async () => {
    const result = await api<{ user: User }>('/profile', { method: 'PATCH', cookie: fixture.aCookie, json: { name: ' Анна Новая ' } });
    expect(result.data.user).toEqual({ ...fixture.a, name: 'Анна Новая' });
    expect((await verifySession(fixture.aCookie)).data.user.name).toBe('Анна Новая');
    expect((await verifySession(fixture.bCookie)).data.user).toEqual(fixture.b);
  });

  it('ТК-12 отклоняет неверный текущий пароль и совпадение паролей', async () => {
    for (const [currentPassword, newPassword, field] of [
      ['другой пароль', replacement, 'currentPassword'], [password, password, 'newPassword'],
    ]) {
      await reject('/profile/password', { method: 'POST', cookie: fixture.aCookie, json: { currentPassword, newPassword } }, 422, 'VALIDATION_FAILED', field);
    }
    expect((await verifySession(fixture.aCookie)).response.status).toBe(200);
  });

  it('ТК-13 меняет пароль, отзывает два старых JWT и выдаёт новую cookie', async () => {
    const second = cookieFrom((await signIn(fixture.a.email)).response);
    const result = await changePassword(password, replacement);
    expect(result.response.status).toBe(200);
    expect(result.data).toEqual({ ok: true });
    const freshCookie = cookieFrom(result.response);
    expect(freshCookie).not.toBe(fixture.aCookie);
    for (const oldCookie of [fixture.aCookie, second]) {
      await reject('/auth/me', { cookie: oldCookie }, 401, 'AUTH_REQUIRED');
    }
    expect((await verifySession(freshCookie)).data.user).toEqual(fixture.a);
    expect((await verifySession(fixture.bCookie)).data.user).toEqual(fixture.b);
    expect((await signIn(fixture.a.email)).response.status).toBe(401);
    expect((await signIn(fixture.a.email, replacement)).response.status).toBe(200);
  });

  it('ТК-14 отдаёт гостю каталог и рецепт, а пользователю свои флаги', async () => {
    expect((await getPage()).response.status).toBe(200);
    const { data } = await getRecipe(fixture.omelet);
    expect(data.recipe).toMatchObject({
      title: 'Омлет', ingredients: [{ name: 'яйцо' }, { name: 'молоко' }],
      steps: [{ instruction: 'Смешать продукты' }, { instruction: 'Подать блюдо' }],
    });
    expect(data.recipe).not.toHaveProperty('isOwner');
    expect(data.recipe).not.toHaveProperty('isFavorite');
    expect(data.recipe.author).not.toHaveProperty('email');
    await setFavorite(fixture.omelet, fixture.bCookie);
    expect((await getRecipe(fixture.omelet, fixture.aCookie)).data.recipe).toMatchObject({ isOwner: true, isFavorite: false });
    expect((await getPage({}, fixture.bCookie)).data.items.find(item => item.id === fixture.omelet))
      .toMatchObject({ isOwner: false, isFavorite: true });
  });

  it('ТК-15 возвращает 12 карточек по умолчанию и total из 13 рецептов', async () => {
    await db.query("INSERT INTO recipes (user_id, category_id, title, cooking_time, servings) SELECT $1, 1, 'Рецепт ' || n, 25, 2 FROM generate_series(1,10) n", [fixture.a.id]);
    const { data } = await getPage();
    expect(data).toMatchObject({ total: 13, page: 1 });
    expect(data.items).toHaveLength(12);
  });

  it('ТК-16 меняет страницу и ограничивает limit сверху', async () => {
    await db.query("INSERT INTO recipes (user_id, category_id, title, cooking_time, servings) SELECT $1, 1, 'Рецепт ' || n, 25, 2 FROM generate_series(1,52) n", [fixture.a.id]);
    const first = (await getPage({ limit: '100' })).data;
    const second = (await getPage({ page: '2', limit: '100' })).data;
    expect(first.items).toHaveLength(50);
    expect(second).toMatchObject({ page: 2, total: 55 });
    expect(second.items).toHaveLength(5);
    expect(new Set([...first.items, ...second.items].map(item => item.id)).size).toBe(55);
    expect((await getPage({ page: '99' })).data).toEqual({ items: [], total: 55, page: 99 });
  });

  it('ТК-17 различает недопустимый диапазон page и синтаксис limit', async () => {
    for (const page of ['0', '-1']) await reject('/recipes?page=' + page, {}, 422, 'VALIDATION_FAILED', 'page');
    await reject('/recipes?limit=abc', {}, 400, 'INVALID_REQUEST', 'limit');
  });

  it('ТК-18 ищет по названию без учёта регистра', async () => {
    expect(titles((await getPage({ q: 'ОМЛЕТ' })).data)).toEqual(['Омлет']);
  });

  it('ТК-19 ищет по ингредиенту и возвращает каждое совпадение один раз', async () => {
    expect(titles((await getPage({ q: 'молоко' })).data).sort()).toEqual(['Блины', 'Омлет']);
  });

  it('ТК-20 требует все ингредиенты, допуская дополнительные', async () => {
    expect(titles((await getPage({ ingredients: 'яйцо,молоко,мука' })).data)).toEqual(['Блины']);
    expect(titles((await getPage({ ingredients: 'яйцо,молоко' })).data).sort()).toEqual(['Блины', 'Омлет']);
  });

  it('ТК-21 нормализует введённые ингредиенты и удаляет повторы', async () => {
    expect(titles((await getPage({ ingredients: ' Яйцо , яйцо, МОЛОКО ' })).data).sort()).toEqual(['Блины', 'Омлет']);
  });

  it('ТК-22 объединяет время и категорию, включая заданную границу', async () => {
    expect(titles((await getPage({ category: '6', maxTime: '30' })).data)).toEqual(['Блины']);
    expect((await getPage({ category: '6', maxTime: '29' })).data).toEqual({ items: [], page: 1, total: 0 });
  });

  it('ТК-23 трактует символы шаблона поиска буквально', async () => {
    await seedRecipe(db, fixture.a.id, 'Блюдо 100%_\\', 1, 25, ['соль']);
    for (const q of ['%', '_', '\\']) expect(titles((await getPage({ q })).data)).toEqual(['Блюдо 100%_\\']);
    expect((await getPage({ q: 'без совпадений' })).data).toEqual({ items: [], page: 1, total: 0 });
  });

  it('ТК-24 сортирует по названию и времени в обоих направлениях', async () => {
    for (const [sort, expected] of [['title', ['Блины', 'Овощной салат', 'Омлет']], ['cooking_time', ['Омлет', 'Овощной салат', 'Блины']]] as const) {
      expect(titles((await getPage({ sort, order: 'asc' })).data)).toEqual(expected);
      expect(titles((await getPage({ sort, order: 'desc' })).data)).toEqual([...expected].reverse());
    }
  });

  it('ТК-25 отклоняет неизвестные параметры перечислений как 400', async () => {
    await reject('/recipes?sort=password_hash', {}, 400, 'INVALID_REQUEST', 'sort');
    await reject('/recipes?order=latest', {}, 400, 'INVALID_REQUEST', 'order');
  });

  it('ТК-26 сохраняет публичный рецепт с автором из сессии и порядком частей', async () => {
    const { response, data } = await createRecipe();
    expect(response.status).toBe(201);
    expect(response.headers.get('Location')).toBe('/api/v1/recipes/' + data.recipe.id);
    const { recipe } = (await getRecipe(data.recipe.id)).data;
    expect(recipe.author).toEqual({ id: fixture.a.id, name: fixture.a.name });
    expect(recipe.ingredients).toEqual([{ name: 'яйцо', quantity: '2 шт.' }, { name: 'мука', quantity: '100 г' }]);
    expect(recipe.steps).toEqual([{ instruction: 'Смешать продукты' }, { instruction: 'Обжарить оладьи' }]);
  });

  it('сохраняет, заменяет и удаляет фото вместе с изменениями рецепта', async () => {
    const upload = recipeWithPhoto(draft, png);
    const created = await api<{ recipe: RecipeDetail }>('/recipes', {
      method: 'POST', cookie: fixture.aCookie, multipart: upload,
    });
    expect(created.response.status).toBe(201);
    const id = created.data.recipe.id;
    const photoPath = '/api/v1/recipes/' + id + '/photo';
    expect(created.data.recipe.imageUrl).toBe(photoPath);
    const photo = await fetch(origin + photoPath);
    expect(photo.status).toBe(200);
    expect(photo.headers.get('Content-Type')).toBe('image/png');
    expect(photo.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(new Uint8Array(await photo.arrayBuffer())).toEqual(png);
    expect((await getPage()).data.items.find(item => item.id === id)?.imageUrl).toBe(photoPath);

    expect((await api('/recipes/' + id, { method: 'PUT', cookie: fixture.bCookie, multipart: upload })).response.status)
      .toBe(403);
    expect((await replaceRecipe(id, { ...draft, title: 'Оладьи с фото' })).data.recipe.imageUrl).toBe(photoPath);
    const updated = await api('/recipes/' + id, {
      method: 'PUT', cookie: fixture.aCookie, multipart: recipeWithPhoto(draft, replacementPng),
    });
    expect(updated.response.status).toBe(200);
    expect(new Uint8Array(await (await fetch(origin + photoPath)).arrayBuffer())).toEqual(replacementPng);
    expect((await replaceRecipe(id, { ...draft, removePhoto: true })).data.recipe.imageUrl).toBeNull();
    expect((await fetch(origin + photoPath)).status).toBe(404);
    expect((await api<{ recipe: RecipeDetail }>('/recipes/' + id, {
      method: 'PUT', cookie: fixture.aCookie, multipart: upload,
    })).data.recipe.imageUrl).toBe(photoPath);
    expect((await deleteRecipe(id)).response.status).toBe(204);
    expect((await fetch(origin + photoPath)).status).toBe(404);
  });

  it('отклоняет неподдерживаемые файлы, превышение лимита и URL в запросе записи', async () => {
    const invalid = recipeWithPhoto(draft, new TextEncoder().encode('fake image'));
    await reject('/recipes', { method: 'POST', cookie: fixture.aCookie, multipart: invalid }, 422, 'VALIDATION_FAILED', 'photo');
    const oversized = recipeWithPhoto(draft, new Uint8Array(5 * 1024 * 1024 + 1));
    await reject('/recipes', { method: 'POST', cookie: fixture.aCookie, multipart: oversized }, 413, 'REQUEST_TOO_LARGE', 'photo');
    await reject('/recipes', { method: 'POST', cookie: fixture.aCookie, json: { ...draft, imageUrl: 'https://example.test/recipe.png' } },
      400, 'INVALID_REQUEST', 'imageUrl');
    expect((await getPage()).data.total).toBe(3);
  });

  it('ТК-27 принимает граничные значения названия, времени и порций', async () => {
    for (const bounds of [{ title: 'Суп', cookingTime: 1, servings: 1 }, { title: 'А'.repeat(120), cookingTime: 1440, servings: 50 }]) {
      const result = await createRecipe({ ...draft, ...bounds });
      expect(result.response.status).toBe(201);
      expect(result.data.recipe).toMatchObject(bounds);
    }
  });

  it('ТК-28 различает неверный тип поля и нарушение диапазона рецепта', async () => {
    const send = (json: unknown) => ({ method: 'POST', cookie: fixture.aCookie, json });
    await reject('/recipes', send({ ...draft, cookingTime: '35' }), 400, 'INVALID_REQUEST', 'cookingTime');
    for (const [field, values] of Object.entries({ title: ['А', 'А'.repeat(121)], cookingTime: [0, 1441], servings: [0, 51] })) {
      for (const value of values) await reject('/recipes', send({ ...draft, [field]: value }), 422, 'VALIDATION_FAILED', field);
    }
    expect((await getPage()).data.total).toBe(3);
  });

  it('ТК-29 проверяет минимальное и максимальное количество частей', async () => {
    const ingredients = Array.from({ length: 51 }, (_, n) => ({ name: 'ингредиент ' + n, quantity: '1 шт.' }));
    const steps = Array.from({ length: 31 }, () => ({ instruction: 'Описать шаг' }));
    for (const [field, values] of Object.entries({ ingredients: [[], ingredients], steps: [[], steps] })) {
      for (const value of values) {
        await reject('/recipes', { method: 'POST', cookie: fixture.aCookie, json: { ...draft, [field]: value } }, 422, 'VALIDATION_FAILED', field);
      }
    }
  });

  it('ТК-30 проверяет путь и длину полей в списках рецепта', async () => {
    const tests = [
      [{ ingredients: [{ name: 'Я', quantity: '10 г' }] }, 'ingredients[0].name'],
      [{ ingredients: [{ name: 'соль', quantity: '1'.repeat(51) }] }, 'ingredients[0].quantity'],
      [{ steps: [{ instruction: 'А'.repeat(1001) }] }, 'steps[0].instruction'],
    ] as const;
    for (const [patch, field] of tests) {
      await reject('/recipes', { method: 'POST', cookie: fixture.aCookie, json: { ...draft, ...patch } }, 422, 'VALIDATION_FAILED', field);
    }
  });

  it('ТК-31 отклоняет дубликат нормализованного имени ингредиента', async () => {
    await reject('/recipes', {
      method: 'POST', cookie: fixture.aCookie,
      json: { ...draft, ingredients: [{ name: 'Зелёный  лук', quantity: '50 г' }, { name: ' зелёный лук ', quantity: '20 г' }] },
    }, 422, 'VALIDATION_FAILED', 'ingredients[1].name');
  });

  it('ТК-32 отклоняет несуществующую категорию', async () => {
    await reject('/recipes', {
      method: 'POST', cookie: fixture.aCookie, json: { ...draft, categoryId: 777 },
    }, 422, 'VALIDATION_FAILED', 'categoryId');
  });

  it('ТК-33 заменяет ингредиенты и шаги, сохраняя id и дату создания', async () => {
    const before = (await getRecipe(fixture.omelet)).data.recipe;
    const updated = await replaceRecipe(fixture.omelet, draft);
    expect(updated.response.status).toBe(200);
    expect(updated.data.recipe).toMatchObject({ id: before.id, title: draft.title, createdAt: before.createdAt });
    const { recipe } = (await getRecipe(fixture.omelet)).data;
    expect(recipe.steps.map(step => step.instruction)).toEqual(['Смешать продукты', 'Обжарить оладьи']);
    expect(recipe.ingredients.map(ingredient => ingredient.name)).toEqual(['яйцо', 'мука']);
  });

  it('ТК-34 защищает чужой рецепт от изменения и удаления', async () => {
    const before = (await getRecipe(fixture.omelet)).data;
    expect((await replaceRecipe(fixture.omelet, draft, fixture.bCookie)).response.status).toBe(403);
    expect((await deleteRecipe(fixture.omelet, fixture.bCookie)).response.status).toBe(403);
    expect((await getRecipe(fixture.omelet)).data).toEqual(before);
  });

  it('ТК-35 возвращает 404 при чтении и изменении и 204 при удалении отсутствующего', async () => {
    expect((await getRecipe(777)).response.status).toBe(404);
    expect((await replaceRecipe(777, draft)).response.status).toBe(404);
    const removed = await deleteRecipe(777);
    expect(removed.response.status).toBe(204);
    expect(removed.text).toBe('');
  });

  it('ТК-36 каскадно удаляет связи и шаги, сохраняя словарь ингредиентов', async () => {
    await setFavorite(fixture.omelet, fixture.bCookie);
    for (let attempt = 0; attempt < 2; attempt++) {
      const removed = await deleteRecipe(fixture.omelet);
      expect(removed.response.status).toBe(204);
      expect(removed.text).toBe('');
    }
    const { rows } = await db.query(
      `SELECT
        EXISTS(SELECT 1 FROM recipe_ingredients WHERE recipe_id = $1) AS ingredients,
        EXISTS(SELECT 1 FROM recipe_steps WHERE recipe_id = $1) AS steps,
        EXISTS(SELECT 1 FROM ingredients WHERE name = 'яйцо') AS shared_ingredient`, [fixture.omelet],
    );
    expect(rows).toEqual([{ ingredients: false, steps: false, shared_ingredient: true }]);
    expect(await favoriteCount(fixture.omelet)).toBe(0);
    expect((await getRecipe(fixture.omelet)).response.status).toBe(404);
  });

  it('ТК-37 откатывает замену рецепта после сбоя записи шага', async () => {
    const failingStep = 'Шаг для проверки отката';
    const before = (await getRecipe(fixture.omelet)).data;
    await db.query("ALTER TABLE recipe_steps ADD CONSTRAINT acceptance_failure CHECK (instruction <> 'Шаг для проверки отката')");
    try {
      const changed = await replaceRecipe(fixture.omelet, {
        ...draft, ingredients: [{ name: 'новая приправа', quantity: '10 г' }], steps: [{ instruction: failingStep }],
      });
      expect(changed.response.status).toBe(500);
      expect((await getRecipe(fixture.omelet)).data).toEqual(before);
      expect((await db.query("SELECT name FROM ingredients WHERE name = 'новая приправа'")).rows).toEqual([]);
    } finally {
      await db.query('ALTER TABLE recipe_steps DROP CONSTRAINT acceptance_failure');
    }
  });

  it('ТК-38 параллельное и повторное добавление сохраняют одну связь и дату', async () => {
    const results = await Promise.all([setFavorite(fixture.omelet), setFavorite(fixture.omelet)]);
    expect(results.map(result => result.response.status)).toEqual([200, 200]);
    const saved = await db.query('SELECT created_at FROM favorites WHERE recipe_id = $1', [fixture.omelet]);
    expect((await setFavorite(fixture.omelet)).response.status).toBe(200);
    expect(await favoriteCount(fixture.omelet)).toBe(1);
    expect((await db.query('SELECT created_at FROM favorites WHERE recipe_id = $1', [fixture.omelet])).rows).toEqual(saved.rows);
    expect((await setFavorite(777)).response.status).toBe(404);
  });

  it('ТК-39 удаляет только связь текущего пользователя и всегда повторяет 204', async () => {
    await setFavorite(fixture.omelet);
    await setFavorite(fixture.omelet, fixture.bCookie);
    for (let attempt = 0; attempt < 2; attempt++) {
      const removed = await removeFavorite(fixture.omelet, fixture.bCookie);
      expect(removed.response.status).toBe(204);
      expect(removed.text).toBe('');
    }
    expect((await removeFavorite(777, fixture.bCookie)).response.status).toBe(204);
    expect((await getFavorites(fixture.bCookie)).data.items).toEqual([]);
    expect((await getFavorites()).data.items).toMatchObject([{ id: fixture.omelet, isOwner: true, isFavorite: true }]);
  });

  it('ТК-40 распознаёт маршрут mine и показывает только рецепты из сессии', async () => {
    const a = await api<RecipeList>('/recipes/mine', { cookie: fixture.aCookie });
    const b = await api<RecipeList>('/recipes/mine', { cookie: fixture.bCookie });
    expect(titles(a.data)).toEqual(['Овощной салат', 'Омлет']);
    expect(titles(b.data)).toEqual(['Блины']);
    await reject('/recipes/mine', {}, 401, 'AUTH_REQUIRED');
  });

  it('ТК-41 сортирует связи пользователя от новых к старым', async () => {
    await setFavorite(fixture.omelet);
    await db.query("UPDATE favorites SET created_at = now() - interval '1 minute' WHERE recipe_id = $1", [fixture.omelet]);
    await setFavorite(fixture.pancakes);
    expect(titles((await getFavorites()).data)).toEqual(['Блины', 'Омлет']);
  });

  it('ТК-42 передаёт SQL-подобный текст как обычную подстроку поиска', async () => {
    await seedRecipe(db, fixture.a.id, "Меню с фразой 'SELECT' в названии", 1, 25, ['соль']);
    expect(titles((await getPage({ q: "'SELECT'" })).data)).toEqual(["Меню с фразой 'SELECT' в названии"]);
    expect((await getPage()).data.total).toBe(4);
  });

  it('проверяет запуск миграций, health, восемь категорий и JSON для неизвестного API', async () => {
    await Promise.all([migrate(db), migrate(db)]);
    expect((await api('/health')).data).toEqual({ ok: true });
    const { data } = await api<{ items: { id: number; name: string }[] }>('/categories');
    expect(data.items.map(item => item.name)).toEqual([
      'Завтраки', 'Супы', 'Салаты и закуски', 'Горячие блюда', 'Гарниры', 'Выпечка', 'Десерты', 'Напитки',
    ]);
    await reject('/this-route-does-not-exist', {}, 404, 'NOT_FOUND');
  });
});
