import crypto from 'node:crypto';
import { UnauthorizedError } from './errors_and_retry.ts';
export interface TelegramInitUser { id: number }
export interface VerifiedInitData { user: TelegramInitUser; authDate: number }
export function verifyTelegramInitData(raw: string, botToken: string, maxAgeSeconds = 3600, now = Math.floor(Date.now()/1000)): VerifiedInitData {
  if (!raw || raw.length > 16384 || !botToken) throw new UnauthorizedError();
  const params = new URLSearchParams(raw); const keys = [...params.keys()];
  if (new Set(keys).size !== keys.length || keys.some(k => !/^[A-Za-z0-9_]+$/.test(k))) throw new UnauthorizedError();
  const hash = params.get('hash'), stamp = params.get('auth_date');
  if (!hash || !/^[a-f0-9]{64}$/i.test(hash) || !stamp || !/^\d+$/.test(stamp)) throw new UnauthorizedError();
  const authDate = Number(stamp);
  if (!Number.isSafeInteger(authDate) || authDate <= 0 || authDate > now + 60 || now - authDate > maxAgeSeconds) throw new UnauthorizedError('Сессия устарела. Откройте приложение заново.');
  const check = [...params.entries()].filter(([k])=> k !== 'hash').sort(([a],[b])=>a < b ? -1 : a > b ? 1 : 0).map(([k,v])=>`${k}=${v}`).join('\n');
  const key = crypto.createHmac('sha256','WebAppData').update(botToken).digest();
  const expected = crypto.createHmac('sha256', key).update(check).digest();
  if (!crypto.timingSafeEqual(Buffer.from(hash,'hex'), expected)) throw new UnauthorizedError();
  let user: unknown; try {user = JSON.parse(params.get('user') ?? '');} catch {throw new UnauthorizedError();}
  const id = (user as {id?: unknown}|null)?.id;
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) throw new UnauthorizedError();
  return {user:{id}, authDate};
}
