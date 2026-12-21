const STORAGE_KEY = 'playlists';

const SAMPLES = [
  { title: '夜間高速公路', author: '範例用戶A', note: '晚上開車回家的時候聽。', tags: ['適合開車聽', '深夜'] },
  { title: '一個人的週末', author: '範例用戶B', note: '不想出門，也不想講話。', tags: ['一個人', '放空'] },
  { title: '想哭就哭', author: '範例用戶C', note: '難過的時候不用假裝沒事。', tags: ['難過的時候', '深夜'] },
  { title: '下雨天', author: '範例用戶D', note: '窗邊發呆用。', tags: ['放空'] },
  { title: '晨跑節拍', author: '範例用戶E', note: '讓腳步跟上。', tags: ['運動'] },
  { title: '讀書不分心', author: '範例用戶F', note: '沒有歌詞比較好。', tags: ['專心', '深夜'] },
  { title: '週五下班', author: '範例用戶G', note: '終於。', tags: ['適合開車聽', '開心'] },
  { title: '舊情歌', author: '範例用戶H', note: '聽了會想起誰。', tags: ['難過的時候'] },
];

// 只從連結取出 ID，再自己組出網址，避免嵌入任意網頁
function parseLink(raw) {
  let url;
  try { url = new URL(raw.trim()); } catch { return null; }
  if (url.protocol !== 'https:') return null;

  if (url.hostname === 'open.spotify.com') {
    const m = url.pathname.match(/^\/(?:intl-[a-z-]+\/)?(playlist|album)\/([A-Za-z0-9]+)\/?$/);
    return m && {
      service: 'Spotify',
      open: `https://open.spotify.com/${m[1]}/${m[2]}`,
      embed: `https://open.spotify.com/embed/${m[1]}/${m[2]}`,
    };
  }

  if (['music.youtube.com', 'www.youtube.com', 'youtube.com'].includes(url.hostname)) {
    const id = url.searchParams.get('list');
    if (!id || !/^[\w-]+$/.test(id)) return null;
    const host = url.hostname === 'music.youtube.com' ? 'music.youtube.com' : 'www.youtube.com';
    return {
      service: host === 'music.youtube.com' ? 'YouTube Music' : 'YouTube',
      open: `https://${host}/playlist?list=${id}`,
      embed: `https://www.youtube-nocookie.com/embed/videoseries?list=${id}`,
    };
  }
  return null;
}

function parseTags(text) {
  const tags = text.split(/[\s,，、#＃]+/).filter(Boolean).map(t => t.slice(0, 15));
  return [...new Set(tags)].slice(0, 6);
}

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return Array.isArray(saved) ? saved : [];
  } catch { return []; }
}

const { supabaseUrl, supabaseKey } = window.CONFIG;
// 網址加上 ?demo=1 會用範例資料看版面，不會碰到資料庫
const demo = new URLSearchParams(location.search).has('demo');
const online = !demo && Boolean(supabaseUrl && supabaseKey);   // false = 本機模式
const db = online && window.supabase ? window.supabase.createClient(supabaseUrl, supabaseKey) : null;

let items = online ? [] : [...load(), ...SAMPLES];
let user = null;
let activeTag = null;
let loading = online;

const $ = id => document.getElementById(id);
const form = $('form');

// 使用者輸入一律用 textContent 放進頁面
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function tagButton(tag) {
  const button = el('button', { type: 'button', textContent: `#${tag}` });
  button.setAttribute('aria-pressed', String(tag === activeTag));
  button.onclick = () => { activeTag = activeTag === tag ? null : tag; render(); };
  return button;
}

// ───── CD 堆疊 ─────
const stage = $('stage');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const covers = new Map();   // 歌單網址 → 封面圖
let shown = [];
let discs = [];
let pos = 0;                // 目前捲到的位置（可為小數）
let target = 0;             // 要停在第幾張
let frame = 0;
let infoKey = '';

const keyOf = item => String(item.id ?? `${item.url ?? ''}|${item.title}|${item.author}`);
const clamp = n => Math.max(0, Math.min(shown.length - 1, n));

async function loadCover(item, face) {
  const link = item.url ? parseLink(item.url) : null;
  if (link?.service !== 'Spotify') return;
  if (!covers.has(link.open)) {
    covers.set(link.open, fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(link.open)}`)
      .then(res => (res.ok ? res.json() : null))
      .then(data => (data?.thumbnail_url?.startsWith('https://') ? data.thumbnail_url : ''))
      .catch(() => ''));
  }
  const src = await covers.get(link.open);
  if (src) face.prepend(el('img', { src, alt: '', draggable: false }));
}

function makeDisc(item, index) {
  const face = el('span', { className: 'face' }, el('span', { className: 'label', textContent: item.title }));
  const disc = el('button', { type: 'button', className: 'cd' }, face);
  disc.setAttribute('aria-label', `${item.title}，${item.author} 分享`);
  disc.onclick = () => (index === Math.round(target) ? togglePlayer() : go(index));
  loadCover(item, face);
  return disc;
}

function layout() {
  const size = discs[0]?.offsetWidth ?? 0;
  discs.forEach((disc, i) => {
    const d = i - pos;
    const near = Math.min(Math.abs(d), 1);          // 0 = 選中，1 = 旁邊
    const far = Math.max(Math.abs(d) - 1, 0);
    const y = Math.sign(d) * (near * size * 0.66 + far * size * 0.13);
    disc.style.transform = `translate(-50%, -50%) translateY(${y}px) perspective(900px) rotateX(${near * 66}deg) scale(${1 - near * 0.16})`;
    disc.style.zIndex = String(1000 - Math.round(Math.abs(d) * 10));
    disc.style.opacity = String(Math.max(0, 1 - Math.max(far - 2, 0) / 2));
    disc.style.pointerEvents = far > 3 ? 'none' : '';
  });
}

function tick() {
  const gap = target - pos;
  pos = reduceMotion.matches || Math.abs(gap) < 0.002 ? target : pos + gap * 0.14;
  layout();
  frame = pos === target ? 0 : requestAnimationFrame(tick);
}
const animate = () => { frame ||= requestAnimationFrame(tick); };

function go(index) {
  target = clamp(index);
  select();
  animate();
}

function togglePlayer() {
  $('info').querySelector('.play')?.click();
}

// 右邊（手機在下面）的歌單資訊，換片時才重畫，避免播放器被重置
function select() {
  const index = Math.round(target);
  const item = shown[index];
  discs.forEach((disc, i) => {
    disc.classList.toggle('active', i === index);
    disc.tabIndex = i === index ? 0 : -1;
    if (i !== index) disc.classList.remove('playing');
  });
  $('counter').textContent = item ? `${index + 1} / ${shown.length}` : '';
  $('prev').disabled = index <= 0;
  $('next').disabled = index >= shown.length - 1;

  const owned = Boolean(item && user && item.user_id === user.id);
  const key = item ? `${keyOf(item)}|${owned}|${activeTag}` : '';
  if (key === infoKey) return;
  infoKey = key;
  $('info').replaceChildren();
  discs[index]?.classList.remove('playing');
  if (!item) return;

  const link = item.url ? parseLink(item.url) : null;
  $('info').append(
    el('h2', { textContent: item.title }),
    el('p', { className: 'meta', textContent: `${item.author} 分享 · ${link ? link.service : '範例（無連結）'}` }),
  );
  if (item.note) $('info').append(el('p', { textContent: item.note }));
  $('info').append(el('div', { className: 'tags' }, ...item.tags.map(tagButton)));
  if (!link) return;

  const play = el('button', { type: 'button', className: 'play solid', textContent: '▶ 試聽' });
  play.onclick = () => {
    const open = $('info').querySelector('iframe');
    if (open) open.remove();
    else $('info').append(el('iframe', { src: link.embed, title: item.title, allow: 'encrypted-media; fullscreen' }));
    play.textContent = open ? '▶ 試聽' : '收合';
    discs[index].classList.toggle('playing', !open);
  };
  const links = el('div', { className: 'links' }, play,
    el('a', { href: link.open, target: '_blank', rel: 'noopener', textContent: `在 ${link.service} 開啟 ↗` }));
  if (owned) {
    const remove = el('button', { type: 'button', textContent: '刪除' });
    remove.onclick = () => removeItem(item);
    links.append(remove);
  }
  $('info').append(links);
}

function render() {
  const query = $('search').value.trim().replace(/^[#＃]/, '').toLowerCase();
  const next = items.filter(item =>
    (!activeTag || item.tags.includes(activeTag)) &&
    [item.title, item.author, ...item.tags].join(' ').toLowerCase().includes(query));

  $('tag-bar').replaceChildren(...[...new Set(items.flatMap(item => item.tags))].map(tagButton));
  $('empty').hidden = loading || next.length > 0;
  $('empty').textContent = items.length ? '找不到符合的歌單。' : '還沒有歌單，來分享第一個吧。';
  $('crate').hidden = next.length === 0;

  // 歌單清單有變才重做 CD，並盡量停在原本選的那張
  const same = next.length === shown.length && next.every((item, i) => keyOf(item) === keyOf(shown[i]));
  if (!same) {
    const current = shown[Math.round(target)];
    const keep = current ? next.findIndex(item => keyOf(item) === keyOf(current)) : -1;
    shown = next;
    discs = shown.map(makeDisc);
    stage.replaceChildren(...discs);
    target = pos = keep >= 0 ? keep : 0;
    infoKey = '';
  }
  select();
  layout();
}

// 滾輪：到頭尾時讓頁面照常捲動
let wheelTimer = 0;
stage.addEventListener('wheel', event => {
  const next = clamp(target + event.deltaY / 120);
  if (next === target) return;
  event.preventDefault();
  target = next;
  select();
  animate();
  clearTimeout(wheelTimer);
  wheelTimer = setTimeout(() => go(Math.round(target)), 140);
}, { passive: false });

// 拖曳或手指滑動
let drag = null;
let dragged = false;
stage.onpointerdown = event => { drag = { y: event.clientY, from: pos, moved: false }; dragged = false; };
stage.onpointermove = event => {
  if (!drag) return;
  const dy = event.clientY - drag.y;
  if (!drag.moved && Math.abs(dy) < 6) return;
  if (!drag.moved) stage.setPointerCapture(event.pointerId);
  drag.moved = dragged = true;
  target = clamp(drag.from - dy / 70);
  select();
  animate();
};
stage.onpointerup = stage.onpointercancel = () => {
  if (drag?.moved) go(Math.round(target));
  drag = null;
};
stage.addEventListener('click', event => { if (dragged) { event.stopPropagation(); dragged = false; } }, true);

$('crate').onkeydown = event => {
  const step = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[event.key];
  if (!step) return;
  event.preventDefault();
  go(Math.round(target) + step);
  discs[Math.round(target)]?.focus({ preventScroll: true });
};
$('prev').onclick = () => go(Math.round(target) - 1);
$('next').onclick = () => go(Math.round(target) + 1);

const showStatus = text => { $('status').textContent = text; };

async function fetchItems() {
  const { data, error } = await db.from('playlists').select('*')
    .order('created_at', { ascending: false }).limit(200);
  loading = false;
  if (error) showStatus('讀取歌單失敗，請稍後重新整理。');
  else items = data;
  render();
}

async function removeItem(item) {
  if (!confirm(`確定要刪除「${item.title}」嗎？`)) return;
  const { error } = await db.from('playlists').delete().eq('id', item.id);
  if (error) return showStatus('刪除失敗，請稍後再試。');
  showStatus('');
  await fetchItems();
}

// 回傳錯誤訊息；成功回傳空字串
async function saveItem(item) {
  if (online) {
    if (!db) return '目前無法連線到資料庫。';
    // 第一次分享時才建立匿名身分，之後同一個瀏覽器沿用
    const { data: { session } } = await db.auth.getSession();
    if (!session) {
      const { error } = await db.auth.signInAnonymously();
      if (error) return '無法建立匿名身分，請稍後再試。';
    }
    const { error } = await db.from('playlists').insert(item);
    if (error) return '分享失敗，請稍後再試。';
    await fetchItems();
    return '';
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([item, ...load()]));
  } catch {
    return '瀏覽器無法儲存資料。';
  }
  items.unshift(item);
  return '';
}

$('open-form').onclick = () => {
  if (online && !db) return showStatus('目前無法連線到資料庫。');
  $('error').textContent = '';
  $('dialog').showModal();
};
$('cancel').onclick = () => $('dialog').close();
$('search').oninput = render;

// 貼上 Spotify 連結後帶入歌單名稱；使用者自己打的名稱不覆蓋
let autoTitle = '';
form.url.oninput = async () => {
  const raw = form.url.value;
  if (form.title.value === autoTitle) form.title.value = autoTitle = '';
  const link = parseLink(raw);
  if (link?.service !== 'Spotify') return;
  try {
    const res = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(link.open)}`);
    if (!res.ok) return;
    const { title } = await res.json();
    // 等回應的期間，連結或名稱可能已經改了
    if (form.url.value !== raw || form.title.value || typeof title !== 'string') return;
    form.title.value = autoTitle = title.slice(0, 40);
  } catch { /* 抓不到就讓使用者自己填 */ }
};

form.onsubmit = async event => {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(form));
  const link = parseLink(data.url);
  const title = data.title.trim();
  const author = data.author.trim();

  if (!link) return $('error').textContent = '請貼上 Spotify 或 YouTube Music 的歌單完整連結。';
  if (!title || !author) return $('error').textContent = '請填寫歌單名稱和暱稱。';

  const submit = form.querySelector('[type="submit"]');
  submit.disabled = true;
  const problem = await saveItem({ url: link.open, title, author, note: data.note.trim(), tags: parseTags(data.tags) });
  submit.disabled = false;
  if (problem) return $('error').textContent = problem;

  activeTag = null;
  $('search').value = '';
  form.reset();
  $('dialog').close();
  render();
  go(0);   // 剛分享的排在最上面
};

render();

if (db) {
  db.auth.onAuthStateChange((_event, session) => { user = session?.user ?? null; render(); });
  fetchItems();
} else if (online) {
  loading = false;
  showStatus('無法載入資料庫元件，請檢查網路後重新整理。');
}
