import { randomUUID } from 'node:crypto';
import { QUIZZES } from '../lib/quiz.js';
import { redis, clean, parse, handle } from '../lib/store.js';

export default handle(async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
  const data = parse(req);
  const quiz = String(data.quiz);
  if (!Object.hasOwn(QUIZZES, quiz)) return res.status(404).json({ error: 'الكويز مش موجود' });
  const QUESTIONS = QUIZZES[quiz].questions;
  const name = clean(data.name);
  const room = clean(data.room);
  const answers = Array.isArray(data.answers) ? data.answers : [];
  if (!name || !room || answers.length !== QUESTIONS.length || !QUESTIONS.every((q, i) => q.options.includes(answers[i]))) {
    return res.status(400).json({ error: 'اكتب اسمك وفصلك وجاوب على كل الأسئلة' });
  }
  const id = randomUUID();
  const key = JSON.stringify(quiz === 'rounding' ? [name, room] : [name, room, quiz]);
  if (!await redis('HSETNX', 'names', key, id)) {
    return res.status(409).json({ error: 'الاسم ده امتحن قبل كده، كلم المدرس' });
  }
  const score = QUESTIONS.filter((q, i) => q.options[0] === answers[i]).length;
  try {
    await redis('HSET', 'results', id, JSON.stringify({ id, quiz, name, room, answers, score, grade: '', note: '', date: new Date().toISOString() }));
  } catch (error) {
    await redis('HDEL', 'names', key);
    throw error;
  }
  res.status(200).json({ score, total: QUESTIONS.length });
});
