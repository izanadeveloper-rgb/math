import { randomUUID } from 'node:crypto';
import { allQuizzes } from '../lib/quiz.js';
import { redis, clean, parse, handle } from '../lib/store.js';

export default handle(async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
  const data = parse(req);
  const quizId = String(data.quiz);
  const quizzes = await allQuizzes();
  const quiz = Object.hasOwn(quizzes, quizId) && quizzes[quizId];
  if (!quiz || !quiz.published) return res.status(404).json({ error: 'الكويز مش متاح' });
  const name = clean(data.name);
  const room = clean(data.room);
  const answers = Array.isArray(data.answers) ? data.answers : [];
  if (!name || !room || answers.length !== quiz.questions.length) return res.status(400).json({ error: 'اكتب اسمك وفصلك وجاوب على كل الأسئلة' });
  if (!quiz.questions.every((q, i) => q.options.includes(answers[i]))) return res.status(409).json({ error: 'الكويز اتعدل، حدّث الصفحة وحل تاني' });
  const id = randomUUID();
  const key = JSON.stringify(quizId === 'rounding' ? [name, room] : [name, room, quizId]);
  if (!await redis('HSETNX', 'names', key, id)) return res.status(409).json({ error: 'الاسم ده امتحن قبل كده، كلم المدرس' });
  const items = quiz.questions.map((q, i) => ({
    text: q.text,
    answer: answers[i],
    correct: q.options[0],
    ...(q.explanation ? { explanation: q.explanation } : {})
  }));
  const score = items.filter(x => x.answer === x.correct).length;
  try {
    await redis('HSET', 'results', id, JSON.stringify({ id, quiz: quizId, title: quiz.title, name, room, items, score, grade: '', note: '', date: new Date().toISOString() }));
  } catch (error) {
    await redis('HDEL', 'names', key);
    throw error;
  }
  res.status(200).json({ score, total: items.length, items });
});
