import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { redis } from './store.js';
import { adminPassword } from './secrets.js';

const COOKIE = 'math_admin_session';
export const SESSION_TTL = 8 * 60 * 60;

const sessionKey = token => `admin-session:${createHash('sha256').update(token).digest('hex')}`;

const sessionToken = req => {
  const cookie = (req.headers.cookie || '').split(';').map(value => value.trim()).find(value => value.startsWith(`${COOKIE}=`));
  const token = cookie?.slice(COOKIE.length + 1);
  return token && /^[A-Za-z0-9_-]{40,}$/.test(token) ? token : null;
};

const equal = (left, right) => {
  const a = Buffer.from(String(left ?? ''));
  const b = Buffer.from(String(right ?? ''));
  return a.length === b.length && timingSafeEqual(a, b);
};

export const verifyAdminPassword = password => {
  const expected = adminPassword();
  return Boolean(expected && equal(password, expected));
};

export const createAdminSession = async () => {
  if (!adminPassword()) throw new Error('PASSWORD or ADMIN_PASSWORD is not configured');
  const token = randomBytes(32).toString('base64url');
  await redis('SET', sessionKey(token), '1', 'EX', SESSION_TTL);
  return token;
};

export const hasAdminSession = async req => {
  const token = sessionToken(req);
  if (!token) return false;
  return (await redis('GET', sessionKey(token))) === '1';
};

export const destroyAdminSession = async req => {
  const token = sessionToken(req);
  if (token) await redis('DEL', sessionKey(token));
};

export const sessionCookie = (req, token, maxAge = SESSION_TTL) => {
  const secure = process.env.VERCEL || process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/api; Max-Age=${maxAge}${secure}`;
};

export const expiredSessionCookie = req => sessionCookie(req, '', 0);
