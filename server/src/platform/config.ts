import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

export function loadLocalEnvironment(): void {
  if (existsSync('.env')) process.loadEnvFile('.env');
}

export interface ServerConfig {
  databaseUrl: string;
  jwtSecret: string;
  host: string;
  port: number;
  cookieSecure: boolean;
  clientDist?: string;
  groqApiKey?: string;
  openRouterApiKey?: string;
  cohereApiKey?: string;
}

export function readServerConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const { DATABASE_URL, JWT_SECRET, PORT = '3000', HOST = '127.0.0.1', COOKIE_SECURE = 'false', CLIENT_DIST_DIR } = env;
  if (!DATABASE_URL) throw new Error('Укажите DATABASE_URL в server/.env');
  if (!JWT_SECRET || Buffer.byteLength(JWT_SECRET, 'utf8') < 32) {
    throw new Error('Укажите JWT_SECRET длиной не менее 32 байт в server/.env');
  }
  const port = Number(PORT);
  if (!/^\d+$/.test(PORT) || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT должен быть целым числом от 1 до 65535');
  }
  if (COOKIE_SECURE !== 'false' && COOKIE_SECURE !== 'true') throw new Error('COOKIE_SECURE должен быть true или false');
  return {
    databaseUrl: DATABASE_URL,
    jwtSecret: JWT_SECRET,
    host: HOST,
    port,
    cookieSecure: COOKIE_SECURE === 'true',
    clientDist: CLIENT_DIST_DIR ? resolve(CLIENT_DIST_DIR) : undefined,
    groqApiKey: env.GROQ_API_KEY?.trim() || undefined,
    openRouterApiKey: env.OPENROUTER_API_KEY?.trim() || undefined,
    cohereApiKey: env.COHERE_API_KEY?.trim() || undefined,
  };
}
