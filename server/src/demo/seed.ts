import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { hash } from 'bcryptjs';
import { migrate } from '../db/migrations.js';
import { PostgresDatabase, type Database } from '../platform/database.js';
import type { RecipeInput } from '../platform/openapi.generated.js';
import { PostgresRecipeWriter } from '../modules/recipes/index.js';

const accounts = [
  { name: 'Мария Волкова', email: 'demo-a@vkusnyashka.test', password: 'demo-password-1' },
  { name: 'Анна Морозова', email: 'demo-b@vkusnyashka.test', password: 'demo-password-2' },
];

type DemoRecipe = [string, number, number, number, 0 | 1, string | null, string, [string, string][], string[]];
const recipes: DemoRecipe[] = [
  ['Сырники с ягодами', 1, 25, 2, 1, 'syrniki', 'Нежные сырники с румяной корочкой. Подавайте тёплыми со сметаной и ягодами.',
    [['творог', '400 г'], ['яйцо', '1 шт.'], ['мука', '3 ст. л.'], ['сахар', '2 ст. л.'], ['ягоды', '100 г']],
    ['Разомните творог и смешайте с яйцом, сахаром и частью муки.', 'Сформируйте сырники и обваляйте в муке.', 'Обжарьте с двух сторон и подайте с ягодами.']],
  ['Тыквенный суп со сливками', 2, 35, 4, 0, 'soup', 'Густой суп из запечённой тыквы. Сливки смягчают вкус, а семечки добавляют хруст.',
    [['тыква', '600 г'], ['лук', '1 шт.'], ['бульон', '500 мл'], ['сливки', '150 мл'], ['тыквенные семечки', '2 ст. л.']],
    ['Запеките кусочки тыквы до мягкости.', 'Обжарьте лук, добавьте тыкву и бульон.', 'Измельчите блендером, влейте сливки и посыпьте семечками.']],
  ['Овощной салат с фетой', 3, 15, 2, 1, 'salad', 'Свежие овощи с фетой и ароматным базиликом.',
    [['помидор', '2 шт.'], ['огурец', '1 шт.'], ['фета', '100 г'], ['базилик', '3 веточки']],
    ['Нарежьте овощи.', 'Добавьте кусочки феты и базилик.']],
  ['Яблочный пирог с корицей', 6, 55, 8, 0, 'cake', 'Домашний пирог с мягкой серединой и тонким ароматом корицы.',
    [['яблоко', '3 шт.'], ['яйцо', '3 шт.'], ['мука', '200 г'], ['сахар', '120 г'], ['корица', '1 ч. л.']],
    ['Взбейте яйца с сахаром и вмешайте муку.', 'Выложите яблоки и выпекайте до румяной корочки.']],
  ['Курица с лимоном и картофелем', 4, 50, 4, 1, 'chicken', 'Курица, молодой картофель, лимон и тимьян в одной форме.',
    [['куриное филе', '600 г'], ['картофель', '400 г'], ['лимон', '1 шт.'], ['тимьян', '3 веточки']],
    ['Сложите курицу и картофель в форму, добавьте лимон и тимьян.', 'Запекайте до готовности курицы и картофеля.']],
  ['Клюквенный морс', 8, 20, 6, 1, 'drink', 'Ягодный напиток с освежающей кислинкой.',
    [['клюква', '300 г'], ['вода', '1 л'], ['сахар', 'по вкусу']],
    ['Разомните ягоды и отожмите сок.', 'Отварите ягодный жмых, процедите и соедините с соком.']],
  ['Омлет', 1, 10, 2, 0, null, 'Простой завтрак на сковороде.',
    [['яйцо', '3 шт.'], ['молоко', '60 мл']], ['Взбейте ингредиенты и готовьте на небольшом огне под крышкой.']],
  ['Блины', 6, 30, 4, 1, null, 'Тонкие блины для сладкой или солёной начинки.',
    [['яйцо', '2 шт.'], ['молоко', '500 мл'], ['мука', '220 г']], ['Смешайте ингредиенты и испеките тонкие блины.']],
  ['Овощной салат', 3, 15, 2, 0, null, 'Лёгкий салат из помидоров и огурцов.',
    [['огурец', '2 шт.'], ['помидор', '3 шт.']], ['Нарежьте овощи и перемешайте.']],
  ['Жареные грибы с луком', 4, 30, 2, 1, null, 'Ароматное грибное блюдо.',
    [['шампиньоны', '400 г'], ['лук', '1 шт.']], ['Обжарьте лук с грибами до лёгкой румяности.']],
  ['Запечённый картофель', 5, 45, 4, 1, null, 'Гарнир из хрустящих картофельных долек.',
    [['картофель', '600 г'], ['масло', '2 ст. л.']], ['Нарежьте картофель дольками, перемешайте с маслом и запеките.']],
  ['Печёные груши с мёдом', 7, 30, 2, 0, null, 'Тёплый десерт из груш.',
    [['груша', '2 шт.'], ['мёд', '2 ч. л.']], ['Разрежьте груши, полейте мёдом и запеките до мягкости.']],
  ['Чай с яблоком', 8, 10, 2, 1, null, 'Чай со свежим яблоком.',
    [['яблоко', '1 шт.'], ['чай', '2 ч. л.']], ['Заварите чай с ломтиками яблока.']],
];

export async function seedDemo(database: Database, origin: string) {
  const base = new URL(origin);
  if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password) {
    throw new Error('DEMO_ORIGIN должен быть адресом HTTP или HTTPS');
  }
  const hashes = await Promise.all(accounts.map(account => hash(account.password, 12)));
  await database.transaction(async db => {
    await db.query('SELECT pg_advisory_xact_lock($1)', [1683510180]);
    const userIds = [];
    for (const [index, account] of accounts.entries()) {
      await db.query(`
        INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3)
        ON CONFLICT (email) DO NOTHING`, [account.name, account.email, hashes[index]]);
      const { rows } = await db.query<{ id: number }>('SELECT id FROM users WHERE email = $1', [account.email]);
      userIds.push(rows[0]!.id);
    }

    const writer = new PostgresRecipeWriter(db);
    for (const [title, categoryId, cookingTime, servings, author, photo, description, ingredients, steps] of recipes.toReversed()) {
      const user = userIds[author]!;
      const existing = await db.query('SELECT id FROM recipes WHERE user_id = $1 AND title = $2', [user, title]);
      if (existing.rows.length) continue;
      const input: RecipeInput = { title, categoryId, cookingTime, servings, description,
        ingredients: ingredients.map(([name, quantity]) => ({ name, quantity })),
        steps: steps.map(instruction => ({ instruction })) };
      const saved = await writer.create(user, input);
      if (photo) {
        await db.query('UPDATE recipes SET image_url = $2 WHERE id = $1',
          [saved.id, new URL('/demo/' + photo + '.webp', base).href]);
      }
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (existsSync('.env')) process.loadEnvFile('.env');
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('Укажите DATABASE_URL в окружении или server/.env');
  const database = new PostgresDatabase(url);
  try {
    await migrate(database);
    await seedDemo(database, process.env.DEMO_ORIGIN ?? 'http://localhost:3000');
    console.log('Демонстрационные рецепты загружены.');
  } finally {
    await database.close();
  }
}
