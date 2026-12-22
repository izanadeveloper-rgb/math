import { randomUUID } from 'node:crypto';
import { SEED, GRADES, allQuizzes, validQuiz } from '../lib/quiz.js';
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
    const results = values.map(value => {
      const r = JSON.parse(value);
      if (r.items) return r;
      const quiz = r.quiz || 'rounding';
      const seed = SEED[quiz];
      return { ...r, quiz, title: seed.title, items: seed.questions.map((q, i) => ({ text: q.text, answer: r.answers[i], correct: q.options[0] })) };
    });
    return res.status(200).json({ results: results.sort((x, y) => y.date.localeCompare(x.date)), quizzes: Object.values(await allQuizzes()), grades: GRADES });
  }
  const data = parse(req);
  if (req.method === 'POST') {
    const quiz = validQuiz(data);
    if (!quiz) return res.status(400).json({ error: 'راجع البيانات: كل سؤال محتاج نص وإجابة صح وإجابة غلط على الأقل من غير تكرار' });
    const quizzes = await allQuizzes();
    const id = Object.hasOwn(quizzes, String(data.id)) ? String(data.id) : randomUUID();
    await redis('HSET', 'quizzes', id, JSON.stringify({ id, ...quiz }));
    return res.status(200).json({ ok: true });
  }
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
