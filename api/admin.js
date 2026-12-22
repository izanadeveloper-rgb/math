import { QUIZZES } from '../lib/quiz.js';
import { redis, clean, parse, handle } from '../lib/store.js';

const ADMIN_EMAIL = 'anas2181978@gmail.com';

export default handle(async (req, res) => {
  const email = decodeURIComponent(req.headers['x-email'] || '').trim().toLowerCase();
  if (email !== ADMIN_EMAIL) {
    await new Promise(done => setTimeout(done, 1000));
    return res.status(401).json({ error: 'الإيميل ده مش إيميل الأدمن' });
  }
  if (req.method === 'GET') {
    const values = await redis('HVALS', 'results');
    return res.status(200).json({
      results: values.map(v => ({ quiz: 'rounding', ...JSON.parse(v) })).sort((a, b) => a.date.localeCompare(b.date)),
      quizzes: Object.fromEntries(Object.entries(QUIZZES).map(([key, quiz]) => [key, { title: quiz.title, questions: quiz.questions.map(q => ({ text: q.text, correct: q.options[0] })) }]))
    });
  }
  const data = parse(req);
  const stored = await redis('HGET', 'results', String(data.id));
  if (!stored) return res.status(404).json({ error: 'النتيجة مش موجودة' });
  const result = JSON.parse(stored);
  if (req.method === 'PUT') {
    result.grade = clean(data.grade);
    result.note = String(data.note ?? '').slice(0, 500);
    await redis('HSET', 'results', result.id, JSON.stringify(result));
  } else if (req.method === 'DELETE') {
    await redis('HDEL', 'results', result.id);
    await redis('HDEL', 'names', JSON.stringify(!result.quiz || result.quiz === 'rounding' ? [result.name, result.room] : [result.name, result.room, result.quiz]));
  } else {
    return res.status(405).json({ error: 'method' });
  }
  res.status(200).json({ ok: true });
});
