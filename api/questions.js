import { QUIZZES } from '../lib/quiz.js';

export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const { id } = req.query || {};
  if (!id) {
    return res.status(200).json(Object.entries(QUIZZES).map(([key, quiz]) => ({ id: key, title: quiz.title, count: quiz.questions.length })));
  }
  if (!Object.hasOwn(QUIZZES, id)) return res.status(404).json({ error: 'الكويز مش موجود' });
  const { title, questions } = QUIZZES[id];
  res.status(200).json({
    title,
    questions: questions.map(q => ({ text: q.text, options: [...q.options].sort(() => Math.random() - 0.5) }))
  });
}
