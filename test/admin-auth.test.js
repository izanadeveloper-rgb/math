import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createAdminSession, destroyAdminSession, hasAdminSession, SESSION_TTL, verifyAdminPassword } from '../lib/admin-auth.js';
import adminApi from '../api/admin.js';
import assistantApi from '../api/assistant.js';
import submitApi from '../api/submit.js';
import { SEED } from '../lib/quiz.js';

const response = () => ({
  headers: {},
  setHeader(name, value) { this.headers[name] = value; },
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; }
});

const originalEnv = {
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
  PASSWORD: process.env.PASSWORD,
  password: process.env.password,
  GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  API_KEY: process.env.API_KEY,
  api_key: process.env.api_key,
  KV_REST_API_URL: process.env.KV_REST_API_URL,
  KV_REST_API_TOKEN: process.env.KV_REST_API_TOKEN
};
const originalFetch = globalThis.fetch;

afterEach(() => {
  for (const [key, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  globalThis.fetch = originalFetch;
});

describe('admin authentication', () => {
  it('stores opaque sessions in Redis with an expiry and supports revocation', async () => {
    process.env.ADMIN_PASSWORD = 'password';
    process.env.KV_REST_API_URL = 'https://redis.test';
    process.env.KV_REST_API_TOKEN = 'test-token';
    const sessions = new Map();
    let ttl;
    globalThis.fetch = async (url, options) => {
      const [operation, key, value, expiryType, expiry] = JSON.parse(options.body);
      if (operation === 'SET') {
        sessions.set(key, value);
        ttl = expiryType === 'EX' ? expiry : null;
        return new Response(JSON.stringify({ result: 'OK' }), { status: 200 });
      }
      if (operation === 'GET') return new Response(JSON.stringify({ result: sessions.get(key) || null }), { status: 200 });
      if (operation === 'DEL') return new Response(JSON.stringify({ result: Number(sessions.delete(key)) }), { status: 200 });
      throw new Error(`Unexpected Redis command: ${operation}`);
    };
    const token = await createAdminSession();
    const req = { headers: { cookie: `other=value; math_admin_session=${token}` } };

    assert.equal(await hasAdminSession(req), true);
    assert.equal(ttl, SESSION_TTL);
    assert.equal(await hasAdminSession({ headers: { cookie: `math_admin_session=${token}x` } }), false);
    await destroyAdminSession(req);
    assert.equal(await hasAdminSession(req), false);
  });

  it('compares the configured admin password', () => {
    process.env.ADMIN_PASSWORD = 'test-pass';

    assert.equal(verifyAdminPassword('test-pass'), true);
    assert.equal(verifyAdminPassword('incorrect'), false);
  });

  it('supports PASSWORD and API_KEY environment names', async () => {
    delete process.env.ADMIN_PASSWORD;
    delete process.env.GEMINI_API_KEY;
    process.env.PASSWORD = 'fallback-password';
    process.env.API_KEY = 'fallback-api-key';

    assert.equal(verifyAdminPassword('fallback-password'), true);
    const { adminPassword, geminiApiKey } = await import('../lib/secrets.js');
    assert.equal(adminPassword(), 'fallback-password');
    assert.equal(geminiApiKey(), 'fallback-api-key');
  });

  it('supports lowercase Vercel environment variable names', async () => {
    delete process.env.ADMIN_PASSWORD;
    delete process.env.PASSWORD;
    delete process.env.GEMINI_API_KEY;
    delete process.env.API_KEY;
    process.env.password = 'lowercase-password';
    process.env.api_key = 'lowercase-api-key';

    assert.equal(verifyAdminPassword('lowercase-password'), true);
    const { adminPassword, geminiApiKey } = await import('../lib/secrets.js');
    assert.equal(adminPassword(), 'lowercase-password');
    assert.equal(geminiApiKey(), 'lowercase-api-key');
  });

  it('does not accept an email header as admin authentication', async () => {
    const res = response();
    await adminApi({ method: 'GET', headers: { 'x-email': 'anas2181978@gmail.com' } }, res);

    assert.equal(res.statusCode, 401);
  });

  it('rejects unauthenticated access to the admin assistant', async () => {
    const res = response();
    await assistantApi({ method: 'POST', headers: {}, body: { mode: 'admin' } }, res);

    assert.equal(res.statusCode, 401);
  });

  it('returns an admin quiz draft without persisting it before approval', async () => {
    process.env.ADMIN_PASSWORD = 'password';
    process.env.GEMINI_API_KEY = 'test-key';
    process.env.KV_REST_API_URL = 'https://redis.test';
    process.env.KV_REST_API_TOKEN = 'test-token';
    const commands = [];
    globalThis.fetch = async (url, options) => {
      if (url === 'https://redis.test') {
        const command = JSON.parse(options.body);
        commands.push(command[0]);
        const result = command[0] === 'GET' ? '1' : command[0] === 'SET' ? 'OK' : 1;
        return new Response(JSON.stringify({ result }), { status: 200 });
      }
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: JSON.stringify({
          title: 'اختبار جمع الكسور',
          questions: [{ text: 'ناتج ١/٢ + ١/٢؟', options: ['١', '١/٢', '٢', '٠'] }]
        }) }] } }]
      }), { status: 200 });
    };

    const token = await createAdminSession();
    const req = {
      method: 'POST',
      headers: { cookie: `math_admin_session=${token}`, 'x-real-ip': '192.0.2.1' },
      body: { mode: 'admin', prompt: 'جمع الكسور', grade: '1', count: 1 }
    };
    const res = response();
    await assistantApi(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.draft.questions.length, 1);
    assert.equal(commands.includes('HSET'), false);
  });

  it('extracts an HTML quiz into a reviewable draft using Gemini', async () => {
    process.env.ADMIN_PASSWORD = 'password';
    process.env.GEMINI_API_KEY = 'test-key';
    process.env.KV_REST_API_URL = 'https://redis.test';
    process.env.KV_REST_API_TOKEN = 'test-token';
    const commands = [];
    let geminiRequest;
    let alternateCalled = false;
    globalThis.fetch = async (url, options) => {
      if (url === 'https://redis.test') {
        const command = JSON.parse(options.body);
        commands.push(command[0]);
        const result = command[0] === 'GET' ? '1' : command[0] === 'INCR' ? 1 : 1;
        return new Response(JSON.stringify({ result }), { status: 200 });
      }
      if (String(url).startsWith('https://generativelanguage.googleapis.com/')) {
        geminiRequest = JSON.parse(options.body);
        return new Response(JSON.stringify({
          candidates: [{ content: { parts: [{ text: JSON.stringify({
            title: 'كويز تقسيم القطعة المستقيمة',
            questions: [{ text: 'منتصف أ ب حيث أ (٢، ٣) وب (٦، ٧)؟', options: ['(٤، ٥)', '(٢، ٥)', '(٨، ١٠)', '(٤، ٧)'] }]
          }) }] } }]
        }), { status: 200 });
      }
      alternateCalled = true;
      throw new Error('HTML must not be sent to alternate AI providers');
    };

    const token = await createAdminSession();
    const html = '<title>كويز تقسيم القطعة</title><script>const Q=[["منتصف أ ب؟","(٤، ٥)","(٢، ٥)"]];</script>';
    const res = response();
    await assistantApi({
      method: 'POST',
      headers: { cookie: `math_admin_session=${token}`, 'x-real-ip': '192.0.2.4' },
      body: { mode: 'admin', sourceHtml: html, grade: '1', count: 1 }
    }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.draft.title, 'كويز تقسيم القطعة المستقيمة');
    assert.equal(res.body.draft.questions.length, 1);
    assert.equal(geminiRequest.contents.some(message => message.parts[0].text.includes(html)), true);
    assert.equal(alternateCalled, false);
    assert.equal(commands.includes('HSET'), false);
  });

  it('uses an alternate AI provider for HTML extraction when Gemini fails', async () => {
    process.env.ADMIN_PASSWORD = 'password';
    process.env.GEMINI_API_KEY = 'test-key';
    process.env.KV_REST_API_URL = 'https://redis.test';
    process.env.KV_REST_API_TOKEN = 'test-token';
    let alternateUrl;
    globalThis.fetch = async url => {
      if (url === 'https://redis.test') return new Response(JSON.stringify({ result: '1' }), { status: 200 });
      if (String(url).startsWith('https://generativelanguage.googleapis.com/')) return new Response('{}', { status: 503 });
      alternateUrl = new URL(url);
      return new Response(JSON.stringify({
        success: true,
        reply: JSON.stringify({
          title: 'كويز تقسيم القطعة',
          questions: [{ text: 'منتصف أ ب؟', options: ['(٤، ٥)', '(٢، ٥)'] }]
        })
      }), { status: 200 });
    };

    const token = await createAdminSession();
    const html = '<title>Quiz</title><script>const Q=[["منتصف أ ب؟","(٤، ٥)","(٢، ٥)"]];</script>';
    const res = response();
    await assistantApi({
      method: 'POST',
      headers: { cookie: `math_admin_session=${token}`, 'x-real-ip': '192.0.2.5' },
      body: { mode: 'admin', sourceHtml: html, grade: '1', count: 1 }
    }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.draft.title, 'كويز تقسيم القطعة');
    assert.equal(alternateUrl.origin, 'https://api.nezuko-wa.web.id');
    assert.equal(alternateUrl.pathname, '/api/ai/qwen');
    assert.match(alternateUrl.searchParams.get('prompt'), /const Q=/);
    assert.match(alternateUrl.searchParams.get('prompt'), /منتصف أ ب/);
  });

  it('rejects HTML source larger than the supported limit', async () => {
    process.env.ADMIN_PASSWORD = 'password';
    process.env.KV_REST_API_URL = 'https://redis.test';
    process.env.KV_REST_API_TOKEN = 'test-token';
    globalThis.fetch = async () => new Response(JSON.stringify({ result: '1' }), { status: 200 });

    const token = await createAdminSession();
    const res = response();
    await assistantApi({
      method: 'POST',
      headers: { cookie: `math_admin_session=${token}` },
      body: { mode: 'admin', sourceHtml: 'x'.repeat(50001), grade: '1', count: 1 }
    }, res);

    assert.equal(res.statusCode, 400);
  });

  it('returns wrong and correct answers with AI review explanations', async () => {
    process.env.GEMINI_API_KEY = 'test-key';
    process.env.KV_REST_API_URL = 'https://redis.test';
    process.env.KV_REST_API_TOKEN = 'test-token';
    let geminiRequest;
    globalThis.fetch = async (url, options) => {
      if (url === 'https://redis.test') {
        const command = JSON.parse(options.body);
        if (command[0] === 'HVALS') return new Response(JSON.stringify({ result: [] }), { status: 200 });
        if (command[0] === 'INCR') return new Response(JSON.stringify({ result: 1 }), { status: 200 });
        if (command[0] === 'EXPIRE') return new Response(JSON.stringify({ result: 1 }), { status: 200 });
        return new Response(JSON.stringify({ result: command[0] === 'HSETNX' ? 1 : 'OK' }), { status: 200 });
      }
      geminiRequest = JSON.parse(options.body);
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: JSON.stringify({
          explanations: [{ index: 0, explanation: 'الإجابة ٢ ليست الصحيحة لأن مجموع ١ + ١ يساوي ٢، والإجابة الصحيحة هي ٢ بالفعل.' }]
        }) }] } }]
      }), { status: 200 });
    };

    const res = response();
    await assistantApi({
      method: 'POST',
      headers: { 'x-real-ip': '192.0.2.6' },
      body: {
        mode: 'review',
        items: [{ text: 'ناتج ١ + ١؟', answer: '٣', correct: '٢' }]
      }
    }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.explanations[0].index, 0);
    assert.match(res.body.explanations[0].explanation, /الإجابة ٢/);
    assert.equal(JSON.stringify(geminiRequest.contents).includes('٣'), true);
  });

  it('includes submitted answers in the result response', async () => {
    process.env.KV_REST_API_URL = 'https://redis.test';
    process.env.KV_REST_API_TOKEN = 'test-token';
    globalThis.fetch = async (url, options) => {
      const command = JSON.parse(options.body);
      if (command[0] === 'HVALS') return new Response(JSON.stringify({ result: [] }), { status: 200 });
      if (command[0] === 'HSETNX') return new Response(JSON.stringify({ result: 1 }), { status: 200 });
      if (command[0] === 'HSET') return new Response(JSON.stringify({ result: 1 }), { status: 200 });
      return new Response(JSON.stringify({ result: null }), { status: 200 });
    };

    const res = response();
    await submitApi({
      method: 'POST',
      headers: {},
      body: { quiz: 'errors', name: 'طالب', room: 'ف١', answers: SEED.errors.questions.map(question => question.options[0]) }
    }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.total, SEED.errors.questions.length);
    assert.equal(Array.isArray(res.body.items), true);
  });

  it('does not pass unpublished quizzes into the student assistant or link to them', async () => {
    process.env.GEMINI_API_KEY = 'test-key';
    process.env.KV_REST_API_URL = 'https://redis.test';
    process.env.KV_REST_API_TOKEN = 'test-token';
    let geminiRequest;
    globalThis.fetch = async (url, options) => {
      if (url === 'https://redis.test') {
        const command = JSON.parse(options.body);
        const result = command[0] === 'HVALS'
          ? [JSON.stringify({ id: 'hidden', title: 'معلومات داخلية', grade: '1', published: false, questions: [{ text: 'س', options: ['ص', 'خ'] }] })]
          : 1;
        return new Response(JSON.stringify({ result }), { status: 200 });
      }
      geminiRequest = JSON.parse(options.body);
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: JSON.stringify({ answer: 'تفضل', quizId: 'hidden' }) }] } }]
      }), { status: 200 });
    };

    const res = response();
    await assistantApi({
      method: 'POST',
      headers: { 'x-real-ip': '192.0.2.2' },
      body: { mode: 'student', messages: [{ role: 'user', text: 'ساعدني' }] }
    }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.quiz, null);
    assert.equal(JSON.stringify(geminiRequest.systemInstruction).includes('معلومات داخلية'), false);
  });

  it('falls back to the Qwen API when Gemini is unavailable', async () => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.API_KEY;
    process.env.api_key = 'test-invalid-gemini-key';
    process.env.KV_REST_API_URL = 'https://redis.test';
    process.env.KV_REST_API_TOKEN = 'test-token';
    let providerUrl;
    let geminiCalled = false;
    globalThis.fetch = async (url, options) => {
      if (url === 'https://redis.test') {
        const command = JSON.parse(options.body);
        const result = command[0] === 'HVALS' ? [] : 1;
        return new Response(JSON.stringify({ result }), { status: 200 });
      }
      if (String(url).startsWith('https://generativelanguage.googleapis.com/')) {
        geminiCalled = true;
        assert.equal(options.headers['x-goog-api-key'], 'test-invalid-gemini-key');
        return new Response('{}', { status: 403 });
      }
      providerUrl = new URL(url);
      return new Response(JSON.stringify({
        success: true,
        reply: JSON.stringify({ answer: 'الإجابة من Qwen', quizId: null })
      }), { status: 200 });
    };

    const res = response();
    await assistantApi({
      method: 'POST',
      headers: { 'x-real-ip': '192.0.2.3' },
      body: { mode: 'student', messages: [{ role: 'user', text: 'ما ناتج ١ + ١؟' }] }
    }, res);

    assert.equal(geminiCalled, true);
    assert.equal(providerUrl.origin, 'https://api.nezuko-wa.web.id');
    assert.equal(providerUrl.pathname, '/api/ai/qwen');
    assert.match(providerUrl.searchParams.get('prompt'), /ما ناتج ١ \+ ١/);
    assert.equal(providerUrl.searchParams.has('key'), false);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.answer, 'الإجابة من Qwen');
    assert.equal(res.body.quiz, null);
  });

  it('rejects malformed or non-alternating student chat history', async () => {
    const res = response();
    await assistantApi({
      method: 'POST',
      headers: {},
      body: { mode: 'student', messages: [{ role: 'assistant', text: 'رد' }, { role: 'user', text: 'سؤال' }] }
    }, res);

    assert.equal(res.statusCode, 400);
  });
});
