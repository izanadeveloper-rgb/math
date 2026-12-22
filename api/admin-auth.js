import { createHash } from 'node:crypto';
import { redis, parse, handle } from '../lib/store.js';
import { createAdminSession, destroyAdminSession, expiredSessionCookie, hasAdminSession, sessionCookie, verifyAdminPassword } from '../lib/admin-auth.js';
import { adminPassword } from '../lib/secrets.js';

const clientKey = req => createHash('sha256')
  .update(req.headers['x-real-ip'] || req.headers['x-forwarded-for']?.split(',').at(-1).trim() || req.socket?.remoteAddress || 'unknown')
  .digest('hex');

export default handle(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'GET') return res.status(200).json({ authenticated: await hasAdminSession(req) });
  if (req.method === 'DELETE') {
    await destroyAdminSession(req);
    res.setHeader('Set-Cookie', expiredSessionCookie(req));
    return res.status(200).json({ ok: true });
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
  if (!adminPassword()) return res.status(503).json({ error: 'كلمة مرور الأدمن غير مضبوطة في بيئة النشر' });

  const key = `admin-login:${clientKey(req)}`;
  const attempts = Number(await redis('INCR', key));
  if (attempts === 1) await redis('EXPIRE', key, 900);
  if (attempts > 8) return res.status(429).json({ error: 'محاولات دخول كثيرة، جرّب بعد 15 دقيقة' });

  if (!verifyAdminPassword(parse(req).password)) {
    await new Promise(done => setTimeout(done, 500));
    return res.status(401).json({ error: 'كلمة المرور غير صحيحة' });
  }
  await redis('DEL', key);
  res.setHeader('Set-Cookie', sessionCookie(req, await createAdminSession()));
  return res.status(200).json({ ok: true });
});
