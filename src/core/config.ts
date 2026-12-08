export interface SuiteConfig {
  host: string; port: number; databaseUrl: string; botToken: string; allowedUsers: ReadonlySet<number>;
  llmApiKey: string; llmBaseUrl: string; llmModel: string; llmTimeoutMs: number;
  initDataMaxAgeSeconds: number; freeDailyQuota: number; maxDailyAttempts: number;
}
function required(env: NodeJS.ProcessEnv, key: string): string {
  const value = env[key]?.trim();
  if (!value || /REPLACE_ME|replace_with|example\.com/i.test(value)) throw new Error(`Missing production configuration: ${key}`);
  return value;
}
function integer(env: NodeJS.ProcessEnv, key: string, fallback: number, min: number, max: number): number {
  const v = Number(env[key] ?? fallback); if (!Number.isSafeInteger(v) || v < min || v > max) throw new Error(`Invalid ${key}`); return v;
}
export function loadSuiteConfig(env: NodeJS.ProcessEnv = process.env): SuiteConfig {
  const users = required(env, 'BETA_TELEGRAM_USER_IDS').split(',').map(s => s.trim());
  if (users.some(s => !/^\d+$/.test(s) || !Number.isSafeInteger(Number(s)) || Number(s) <= 0)) throw new Error('Invalid BETA_TELEGRAM_USER_IDS');
  const botToken = required(env, 'TELEGRAM_BOT_TOKEN');
  if (!/^\d+:[A-Za-z0-9_-]+$/.test(botToken)) throw new Error('Invalid TELEGRAM_BOT_TOKEN');
  const databaseUrl = required(env, 'DATABASE_URL');
  if (!/^postgres(?:ql)?:\/\//.test(databaseUrl)) throw new Error('Invalid DATABASE_URL');
  const base = new URL(env.LLM_BASE_URL ?? 'https://api.openai.com/v1');
  if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash) throw new Error('LLM_BASE_URL must be a trusted HTTPS URL');
  const freeDailyQuota = integer(env, 'FREE_DAILY_QUOTA', 5, 1, 100);
  const maxDailyAttempts = integer(env, 'MAX_DAILY_ATTEMPTS', 15, freeDailyQuota, 300);
  return {host: env.HOST ?? '127.0.0.1', port: integer(env,'PORT',3000,1,65535), databaseUrl, botToken, allowedUsers: new Set(users.map(Number)), llmApiKey: required(env,'LLM_API_KEY'), llmBaseUrl: base.href.replace(/\/+$/,''), llmModel: env.LLM_MODEL?.trim() || 'gpt-4.1-mini', llmTimeoutMs: integer(env,'LLM_TIMEOUT_MS',15000,1000,30000), initDataMaxAgeSeconds: integer(env,'INIT_DATA_MAX_AGE_SECONDS',3600,60,86400), freeDailyQuota, maxDailyAttempts};
}
