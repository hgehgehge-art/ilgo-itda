// 실행: node --test  (오픈하사 대신 가짜 응답으로 api/cardnews.js를 시험)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handle, parseCards, SYSTEM_PROMPT, LIMITS } from '../api/cardnews.js';

const ENV = { HASA_API_KEY: 'test-key' };
const GOOD = JSON.stringify({
  copy: '알을 깨야 새가 된다',
  author: ['독일 출신 작가, 1877년생', '두 차례 세계대전을 겪음', '1946년 노벨 문학상'],
  story: '모범생 싱클레어는 거짓말 하나로 불량배에게 휘둘리다 신비한 소년 데미안을 만난다.',
  keywords: ['성장', '두 세계', '자아'],
  question: '알을 깨는 일은 혼자서 할 수 있을까?',
});
const LONG = JSON.stringify({ ...JSON.parse(GOOD), copy: '가'.repeat(50) });

function fake(...replies) {
  const calls = [];
  const fn = async (url, opt) => {
    calls.push({ url, ...opt, body: JSON.parse(opt.body) });
    const r = replies[Math.min(calls.length - 1, replies.length - 1)];
    if (typeof r === 'function') return r(opt);
    if (typeof r === 'number') return new Response('{"error":"x"}', { status: r });
    return new Response(JSON.stringify({ choices: [{ message: { content: r } }] }), { status: 200 });
  };
  fn.calls = calls;
  return fn;
}
const hang = (opt) =>
  new Promise((_, reject) => opt.signal.addEventListener('abort', () => reject(opt.signal.reason), { once: true }));
const get = (title, env = ENV, f = fake(GOOD), opts) =>
  handle(new Request(`http://x/api/cardnews?title=${encodeURIComponent(title)}`), env, f, opts);
const res = async (p) => {
  const r = await p;
  return [r.status, await r.json(), r.headers.get('cache-control')];
};

test('정상: 카드 다섯 장 분량, 하루 캐시', async () => {
  const f = fake(GOOD);
  const [st, body, cache] = await res(get('헤르만 헤세 『데미안』', ENV, f));
  assert.equal(st, 200);
  assert.equal(body.book.title, '데미안');
  assert.equal(body.cards.copy, '알을 깨야 새가 된다');
  assert.equal(body.cards.author.length, 3);
  assert.deepEqual(body.cards.keywords, ['성장', '두 세계', '자아']);
  assert.match(cache, /s-maxage=86400/);
  assert.equal(f.calls[0].body.model, 'gemma-4-31b');
  assert.match(f.calls[0].body.messages[1].content, /『데미안』/);
  assert.ok(!JSON.stringify(body).includes('test-key'));
});

test('지시문: 역할·형식·근거·금지', () => {
  for (const s of ['[역할]', '[형식]', '[근거]', '[금지]', '카드뉴스', 'JSON', '결말', '개인정보']) assert.ok(SYSTEM_PROMPT.includes(s), s);
});

test('글자 수가 넘치면 다시 받고, 두 번째도 넘치면 잘라서 돌려준다', async () => {
  const f1 = fake(LONG, GOOD);
  const [, b1] = await res(get('데미안', ENV, f1));
  assert.equal(f1.calls.length, 2);
  assert.equal(b1.cards.copy, '알을 깨야 새가 된다');
  const f2 = fake(LONG, LONG);
  const [st, b2] = await res(get('데미안', ENV, f2));
  assert.equal(st, 200);
  assert.ok(b2.cards.copy.length <= LIMITS.copy);
  assert.ok(b2.cards.copy.endsWith('…'));
});

test('JSON이 아니면 다시 받고, 끝까지 아니면 502', async () => {
  const f = fake('그냥 글', GOOD);
  assert.equal((await res(get('데미안', ENV, f)))[0], 200);
  assert.equal(f.calls.length, 2);
  const [st, body] = await res(get('데미안', ENV, fake('글', '글')));
  assert.equal(st, 502);
  assert.equal(body.error, 'BAD_FORMAT');
});

test('parseCards: 코드 블록 안 JSON, # 붙은 키워드', () => {
  const r = parseCards('```json\n' + JSON.stringify({ ...JSON.parse(GOOD), keywords: ['#성장', '#두 세계', '#자아'] }) + '\n```');
  assert.deepEqual(r.cards.keywords, ['성장', '두 세계', '자아']);
  assert.equal(r.clean, true);
});

test('작품을 모른다는 답 → 422 UNKNOWN', async () => {
  const [st, body] = await res(get('데미안', ENV, fake('{"error":"UNKNOWN"}')));
  assert.equal(st, 422);
  assert.equal(body.error, 'UNKNOWN');
});

test('소장 목록에 없는 세미나 단편도 받는다(작가는 세미나 제목에서)', async () => {
  const f = fake(GOOD);
  const [st, body] = await res(get('제임스 조이스 『이블린』', ENV, f));
  assert.equal(st, 200);
  assert.deepEqual(body.book, { title: '이블린', author: '제임스 조이스', inCollection: false });
  assert.match(f.calls[0].body.messages[1].content, /『이블린』 \(제임스 조이스\)/);
});

test('소장 도서는 inCollection true', async () => {
  const [, body] = await res(get('가즈오 이시구로 『남아 있는 나날』'));
  assert.equal(body.book.inCollection, true);
});

test('빈 제목 → 400, 키 없음 → 500', async () => {
  assert.equal((await res(get('')))[0], 400);
  assert.equal((await res(get('가'.repeat(101))))[0], 400);
  const f = fake(GOOD);
  const [st, body] = await res(get('데미안', {}, f));
  assert.equal(st, 500);
  assert.equal(body.error, 'NO_KEY');
  assert.equal(f.calls.length, 0);
});

test('429 → 429, 시간 초과 → 504, 그 밖의 오류 → 502', async () => {
  assert.equal((await res(get('데미안', ENV, fake(429))))[0], 429);
  assert.equal((await res(get('데미안', ENV, fake(hang), { timeoutMs: 50 })))[0], 504);
  assert.equal((await res(get('데미안', ENV, fake(500))))[0], 502);
});

test('GET만 받음', async () => {
  const r = await handle(new Request('http://x/api/cardnews', { method: 'POST', body: '{}' }), ENV, fake(GOOD));
  assert.equal(r.status, 405);
});

test('화면 코드: innerHTML·키 없음, html2canvas는 버전 고정', () => {
  const ui = readFileSync('assets/js/cardnews.js', 'utf8').replace(/^\s*\/\/.*$/gm, '');
  assert.ok(!/innerHTML/.test(ui));
  assert.ok(!/HASA|process\.env|Bearer/i.test(ui));
  assert.match(ui, /html2canvas\/1\.4\.1\//);
});
