const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const num = n => n.toLocaleString('ar-EG');
const page = location.pathname.startsWith('/admin') ? 'admin' : location.pathname.startsWith('/quiz') ? 'quizzes' : location.pathname.startsWith('/assistant') ? 'assistant' : 'home';

document.body.prepend(el('header', { textContent: 'أ. شريف عرنسة | الرياضيات' }));
document.body.append(el('nav', {}, ...[
  ['home', '/', 'الرئيسية'],
  ['grades', '/#grades', 'المراحل'],
  ['quizzes', '/#quizzes', 'الاختبارات'],
  ['assistant', '/assistant', 'مساعد الطالب'],
  ['admin', '/admin', 'للأستاذ']
].map(([key, href, textContent]) => el('a', { href, textContent, className: key === page ? 'on' : '' }))));
