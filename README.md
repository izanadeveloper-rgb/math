# منصة الرياضيات

منصة اختبارات رياضيات عربية للطلاب، مع لوحة لإدارة الكويزات ومراجعة النتائج.

## التشغيل

يُنشر المشروع على Vercel، ويحتاج قاعدة Upstash Redis مرتبطة بالمشروع. يدعم المتغيرات:

- `KV_REST_API_URL` و`KV_REST_API_TOKEN`
- أو `UPSTASH_REDIS_REST_URL` و`UPSTASH_REDIS_REST_TOKEN`

توفر المنصة كويزات البداية من `lib/seed.js`، وتُحفظ الكويزات والنتائج في Redis.
