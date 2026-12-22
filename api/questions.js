import { GRADES, allQuizzes } from '../lib/quiz.js';
import { handle } from '../lib/store.js';

export default handle(async (req, res) => {
  const quizzes = await allQuizzes();
  const { id } = req.query || {};
  if (!id) {
    return res.status(200).json({
      grades: GRADES,
      quizzes: Object.values(quizzes).filter(q => q.published).map(q => ({ id: q.id, title: q.title, grade: q.grade, count: q.questions.length }))
    });
  }
  const quiz = Object.hasOwn(quizzes, id) && quizzes[id];
  if (!quiz || !quiz.published) return res.status(404).json({ error: 'الكويز مش متاح' });
  res.status(200).json({
    title: quiz.title,
    grade: GRADES[quiz.grade],
    questions: quiz.questions.map(q => ({ text: q.text, options: [...q.options].sort(() => Math.random() - 0.5) }))
  });
});
