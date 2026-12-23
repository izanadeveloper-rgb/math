import { QUIZZES as SEED } from './seed.js';
import { redis, clean } from './store.js';

export const GRADES = { 1: 'الصف الأول الثانوي الفني', 2: 'الصف الثاني الثانوي الفني', 3: 'الصف الثالث الثانوي الفني' };
export { SEED };

export const allQuizzes = async () => {
  const stored = await redis('HVALS', 'quizzes');
  const quizzes = Object.fromEntries(Object.entries(SEED).map(([id, q]) => [id, { id, grade: '1', published: true, ...q }]));
  for (const value of stored) {
    const quiz = JSON.parse(value);
    quizzes[quiz.id] = quiz;
  }
  return quizzes;
};

export const validQuiz = data => {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const title = clean(data.title);
  const grade = String(data.grade);
  if (!title || !Object.hasOwn(GRADES, grade) || !Array.isArray(data.questions) || !data.questions.length || data.questions.length > 100) return null;
  if (!data.questions.every(q => q && typeof q === 'object' && !Array.isArray(q))) return null;
  const questions = data.questions.map(q => ({
    text: String(q.text ?? '').trim().slice(0, 500),
    options: (Array.isArray(q.options) ? q.options : []).map(o => String(o).trim().slice(0, 200)).filter(Boolean).slice(0, 4),
    explanation: String(q.explanation ?? '').trim().slice(0, 1000),
    hasCorrect: Boolean(String(q.options?.[0] ?? '').trim())
  }));
  if (!questions.every(q => q.text && q.hasCorrect && q.options.length > 1 && new Set(q.options).size === q.options.length)) return null;
  return { title, grade, published: Boolean(data.published), questions: questions.map(({ text, options, explanation }) => ({
    text,
    options,
    ...(explanation ? { explanation } : {})
  })) };
};
