const env = (...names) => Object.entries(process.env).find(([key, value]) => value && names.some(name => key.endsWith(name)))?.[1];

class SetupError extends Error {}

export const redis = async (...command) => {
  const url = env('KV_REST_API_URL', 'UPSTASH_REDIS_REST_URL');
  const token = env('KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_TOKEN');
  if (!url || !token) throw new SetupError('قاعدة البيانات مش مربوطة: ضيف Upstash for Redis للمشروع واعمل Redeploy');
  const response = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify(command)
  });
  const data = await response.json();
  if (!response.ok || data.error) throw new SetupError(`قاعدة البيانات رفضت الطلب: ${data.error || response.status}`);
  return data.result;
};

export const clean = v => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, 60);

export const parse = req => typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};

export const handle = run => async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    await run(req, res);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: error instanceof SetupError ? error.message : `مش قادر أوصل لقاعدة البيانات: ${error.cause?.code || error.name}` });
  }
};
