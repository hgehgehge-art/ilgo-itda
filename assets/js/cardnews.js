// 세미나 작품 AI 카드뉴스. 서버 함수 api/cardnews.js(오픈하사)를 부른다.
// 카드 다섯 장을 대화 상자에 그리고, 옆으로 넘겨 보거나 PNG로 저장한다.
// AI 답은 모두 textContent로 넣는다(innerHTML 쓰지 않음).
// PNG 저장은 누를 때만 html2canvas(cdnjs, 버전 고정)를 불러온다.

const API = '/api/cardnews';
const H2C = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';

const MESSAGES = {
  NOT_FOUND: '동아리 소장 목록에 없는 작품이라 카드뉴스를 만들 수 없어요.',
  AMBIGUOUS: '작품 제목이 여러 권과 겹쳐서 카드뉴스를 만들 수 없어요.',
  NO_KEY: '카드뉴스 기능을 준비 중이에요.',
  RATE_LIMIT: '요청이 많아요. 잠시 뒤 다시 해 주세요.',
  TIMEOUT: '응답이 늦어요. 잠시 뒤 다시 해 주세요.',
  UNKNOWN: 'AI가 이 작품을 잘 몰라서 카드뉴스를 만들지 않았어요.',
  error: '카드뉴스를 만들지 못했어요. 잠시 뒤 다시 해 주세요.',
};

const fmt = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  month: 'long',
  day: 'numeric',
  weekday: 'short',
  hour: 'numeric',
  minute: '2-digit',
});

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

let dialog;
let track;
let status;
let dots;
let prev;
let next;
let saveOne;
let saveAll;
let current = 0;
let fileBase = 'cardnews';

function build() {
  dialog = el('dialog', 'cn-dialog');
  dialog.setAttribute('aria-label', 'AI 카드뉴스');
  const close = el('button', 'cn-close', '×');
  close.type = 'button';
  close.setAttribute('aria-label', '닫기');
  close.addEventListener('click', () => dialog.close());

  status = el('p', 'cn-status');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');

  const viewport = el('div', 'cn-viewport');
  track = el('div', 'cn-track');
  viewport.append(track);
  track.addEventListener('scroll', () => {
    const w = track.clientWidth || 1;
    const i = Math.round(track.scrollLeft / w);
    if (i !== current) setCurrent(i, false);
  });

  prev = el('button', 'cn-nav cn-nav--prev', '‹');
  next = el('button', 'cn-nav cn-nav--next', '›');
  prev.type = next.type = 'button';
  prev.setAttribute('aria-label', '이전 카드');
  next.setAttribute('aria-label', '다음 카드');
  prev.addEventListener('click', () => setCurrent(current - 1));
  next.addEventListener('click', () => setCurrent(current + 1));
  viewport.append(prev, next);

  dots = el('div', 'cn-dots');

  const bar = el('div', 'cn-actions');
  saveOne = el('button', 'btn', '이 카드 PNG 저장');
  saveAll = el('button', 'btn btn--quiet', '5장 모두 저장');
  saveOne.type = saveAll.type = 'button';
  saveOne.addEventListener('click', () => save([current]));
  saveAll.addEventListener('click', () => save([0, 1, 2, 3, 4]));
  bar.append(saveOne, saveAll);

  const note = el('p', 'cn-note', 'AI가 만든 소개라 틀린 내용이 있을 수 있어요. 세미나 전에 책으로 확인해 주세요.');

  dialog.append(close, status, viewport, dots, bar, note);
  dialog.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') setCurrent(current + 1);
    if (e.key === 'ArrowLeft') setCurrent(current - 1);
  });
  document.body.append(dialog);
}

function setCurrent(i, scroll = true) {
  const n = track.children.length;
  if (!n) return;
  current = Math.max(0, Math.min(n - 1, i));
  if (scroll) track.scrollTo({ left: current * track.clientWidth, behavior: 'smooth' });
  [...dots.children].forEach((d, k) => d.setAttribute('aria-current', k === current ? 'true' : 'false'));
  prev.disabled = current === 0;
  next.disabled = current === n - 1;
}

// 카드 한 장 뼈대: 위쪽 띠, 본문, 아래쪽 쪽 번호
function card(n, theme, label) {
  const c = el('article', `cn-card cn-card--${theme}`);
  c.setAttribute('aria-label', `${n}/5 ${label}`);
  const top = el('p', 'cn-top');
  top.append(el('span', 'cn-tag', label), el('span', 'cn-page', `${n} / 5`));
  const body = el('div', 'cn-body');
  const foot = el('p', 'cn-foot', '읽고, 잇다 · 한국외대 해외문학회');
  c.append(top, body, foot);
  return { c, body };
}

function render(book, cards, seminar) {
  const list = [];

  const c1 = card(1, 'cover', seminar?.startsAt && new Date(seminar.startsAt) <= new Date() ? '세미나 작품' : '이번 주 세미나');
  c1.body.append(el('p', 'cn-kicker', 'AI 카드뉴스'), el('h3', 'cn-title', `『${book.title}』`));
  if (book.author) c1.body.append(el('p', 'cn-author', book.author));
  c1.body.append(el('p', 'cn-copy', `“${cards.copy}”`));
  list.push(c1.c);

  const c2 = card(2, 'author', '작가 소개');
  c2.body.append(el('h3', 'cn-h', book.author || '작가'));
  const ul = el('ul', 'cn-lines');
  for (const a of cards.author) ul.append(el('li', null, a));
  c2.body.append(ul);
  list.push(c2.c);

  const c3 = card(3, 'story', '줄거리');
  c3.body.append(el('h3', 'cn-h', '이야기는 이렇게 시작돼요'), el('p', 'cn-story', cards.story), el('p', 'cn-spoiler', '결말은 세미나에서!'));
  list.push(c3.c);

  const c4 = card(4, 'keywords', '키워드');
  c4.body.append(el('h3', 'cn-h', '세 단어로 읽기'));
  const tags = el('div', 'cn-tags');
  cards.keywords.forEach((k) => tags.append(el('span', 'cn-hash', `#${k}`)));
  c4.body.append(tags);
  list.push(c4.c);

  const c5 = card(5, 'question', '토론 포인트');
  c5.body.append(el('p', 'cn-kicker', '이번 주에 함께 나눌 질문'), el('h3', 'cn-question', cards.question));
  if (seminar?.startsAt) {
    const when = new Date(seminar.startsAt);
    const info = Number.isNaN(when.getTime()) ? '' : fmt.format(when);
    c5.body.append(el('p', 'cn-when', [info, seminar.place].filter(Boolean).join(' · ')));
  }
  const past = seminar?.startsAt && new Date(seminar.startsAt) <= new Date();
  c5.body.append(el('p', 'cn-cta', past ? '지난 세미나 · 다음 세미나도 함께해요 →' : '세미나 페이지에서 참석 신청하세요 →'));
  list.push(c5.c);

  track.replaceChildren(...list);
  dots.replaceChildren(
    ...list.map((_, i) => {
      const d = el('button', 'cn-dot');
      d.type = 'button';
      d.setAttribute('aria-label', `${i + 1}번째 카드`);
      d.addEventListener('click', () => setCurrent(i));
      return d;
    }),
  );
  track.scrollLeft = 0;
  setCurrent(0, false);
}

function loadScript(src) {
  if (window.html2canvas) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.crossOrigin = 'anonymous';
    s.onload = resolve;
    s.onerror = reject;
    document.head.append(s);
  });
}

async function save(indexes) {
  saveOne.disabled = saveAll.disabled = true;
  const before = status.textContent;
  status.textContent = '이미지로 바꾸는 중…';
  try {
    await loadScript(H2C);
    for (const i of indexes) {
      const node = track.children[i];
      if (!node) continue;
      const canvas = await window.html2canvas(node, { scale: 1080 / node.offsetWidth, backgroundColor: null, logging: false });
      const a = document.createElement('a');
      a.href = canvas.toDataURL('image/png');
      a.download = `${fileBase}-${i + 1}.png`;
      a.click();
      await new Promise((r) => setTimeout(r, 300));
    }
    status.textContent = before;
  } catch {
    status.textContent = '이미지를 저장하지 못했어요. 화면을 캡처해 주세요.';
  } finally {
    saveOne.disabled = saveAll.disabled = false;
  }
}

// seminar: { title, startsAt, place }
export async function openCardNews(seminar) {
  if (!dialog) build();
  track.replaceChildren(el('div', 'cn-card cn-card--loading', 'AI가 카드뉴스를 만드는 중이에요…'));
  dots.replaceChildren();
  prev.disabled = next.disabled = true;
  saveOne.disabled = saveAll.disabled = true;
  status.textContent = '작품 정보를 모으는 중… (최대 25초)';
  if (!dialog.open) dialog.showModal();

  try {
    const res = await fetch(`${API}?title=${encodeURIComponent(seminar.title)}`, { signal: AbortSignal.timeout(30_000) });
    let data = {};
    try {
      data = await res.json();
    } catch {}
    if (!res.ok || !data.cards) {
      track.replaceChildren(el('div', 'cn-card cn-card--loading', MESSAGES[data.error] ?? MESSAGES.error));
      status.textContent = '';
      return;
    }
    fileBase = `cardnews-${data.book.title.replace(/[^\p{L}\p{N}]+/gu, '')}`;
    render(data.book, data.cards, seminar);
    status.textContent = `『${data.book.title}』 카드뉴스 · 옆으로 넘겨 보세요`;
    saveOne.disabled = saveAll.disabled = false;
  } catch (err) {
    track.replaceChildren(el('div', 'cn-card cn-card--loading', err?.name === 'TimeoutError' ? MESSAGES.TIMEOUT : MESSAGES.error));
    status.textContent = '';
  }
}
