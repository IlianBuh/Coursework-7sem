import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { migrate } from '../db/migrations.js';
import { loadLocalEnvironment, readServerConfig } from '../platform/config.js';
import { PostgresDatabase } from '../platform/database.js';
import { createApp } from './app.js';

async function main(): Promise<void> {
  loadLocalEnvironment();
  const config = readServerConfig();
  if (config.clientDist && !existsSync(join(config.clientDist, 'index.html'))) {
    throw new Error('В CLIENT_DIST_DIR отсутствует index.html');
  }

  const db = new PostgresDatabase(config.databaseUrl);
  try {
    await migrate(db);
    const app = createApp({ db, ...config });
    const server = app.listen(config.port, config.host);
    await once(server, 'listening');
    console.log(`Вкусняшка слушает http://${config.host}:${config.port}`);

    const close = () => {
      server.close(() => {
        void db.close().catch(() => { process.exitCode = 1; });
      });
    };
    process.once('SIGINT', close);
    process.once('SIGTERM', close);
  } catch (error) {
    await db.close();
    console.error('Не удалось запустить сервер. Проверьте подключения, миграции и доступность порта.', {
      code: typeof error === 'object' && error && 'code' in error ? error.code : undefined,
    });
    process.exitCode = 1;
  }
}

void main().catch(error => {
  console.error(error instanceof Error ? error.message : 'Не удалось прочитать конфигурацию сервера');
  process.exitCode = 1;
});
