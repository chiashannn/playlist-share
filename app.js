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
    const m = url.pathname.match(/^\/(?:intl-[a-z-]+\/)?(playlist|album|show|episode)\/([A-Za-z0-9]+)\/?$/);
    return m && {
      service: 'Spotify',
      podcast: m[1] === 'show' || m[1] === 'episode',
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

// ───── 專輯堆疊 ─────
const stage = $('stage');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const covers = new Map();   // 歌單網址 → 封面圖
let shown = [];
let cards = [];
let glare = 0;
let pos = 0;                // 目前捲到第幾張（可為小數）
let target = 0;
let openKey = null;         // 打開中的專輯
let hover = -1;
let frame = 0;
let infoKey = '';

const keyOf = item => String(item.id ?? `${item.url ?? ''}|${item.title}|${item.author}`);
const clamp = n => Math.max(0, Math.min(shown.length - 1, n));
const openIndex = () => shown.findIndex(item => keyOf(item) === openKey);

// 封面：Spotify 和 YouTube 都用官方的 oEmbed 取得縮圖（YouTube 是歌單第一首的畫面）
function coverOf(item) {
  const link = item.url ? parseLink(item.url) : null;
  if (!link) return Promise.resolve('');
  if (!covers.has(link.open)) {
    const endpoint = link.service === 'Spotify' ? 'https://open.spotify.com/oembed' : 'https://www.youtube.com/oembed';
    covers.set(link.open, fetch(`${endpoint}?url=${encodeURIComponent(link.open)}&format=json`)
      .then(res => (res.ok ? res.json() : null))
      .then(data => (data?.thumbnail_url?.startsWith('https://') ? data.thumbnail_url : ''))
      .catch(() => ''));
  }
  return covers.get(link.open);
}

async function loadCover(item, face) {
  const src = await coverOf(item);
  if (src) face.append(el('img', { src, alt: '', draggable: false }));
}

function makeCard(item, index) {
  const cover = el('span', { className: 'cover' },
    el('span', { className: 'strip' },
      el('b', { textContent: item.title }),
      el('small', { textContent: [item.author, ...item.tags.slice(0, 2).map(tag => `#${tag}`)].join('　') })),
    el('span', { className: 'big', textContent: item.note }));
  const card = el('button', { type: 'button', className: `album style-${index % 4}` },
    el('span', { className: 'disc' }), cover);
  // 沒有封面圖的歌單，用名稱算出固定的顏色畫一張
  const hue = [...item.title].reduce((sum, ch) => sum * 31 + ch.codePointAt(0), 7) % 360;
  card.style.setProperty('--hue', 212 + (hue % 30));   // 限制在藍色系
  card.setAttribute('aria-label', `${item.title}，${item.author} 分享`);
  card.onclick = () => toggle(index);
  card.onpointerenter = event => { if (event.pointerType === 'mouse') { hover = index; animate(); } };
  card.onpointerleave = () => { if (hover === index) { hover = -1; animate(); } };
  card.onfocus = () => { if (!openKey && card.matches(':focus-visible')) { target = index; animate(); } };
  loadCover(item, cover);
  return card;
}

// 每張卡片往目標姿勢靠近，做出連續的動態
function layout(instant) {
  const open = openIndex();
  const width = cards[0]?.offsetWidth ?? 0;
  const gap = width * 0.17;
  let moving = false;
  cards.forEach((card, i) => {
    const d = i - pos;
    const isOpen = i === open;
    const goal = isOpen
      ? { y: width * 0.14, tilt: 0, scale: 1, alpha: 1 }
      : {
          // 中間那張完整露出；它下面的整疊往下讓開
          y: d * gap + Math.max(0, Math.min(d, 1)) * (width - gap)
             - (i === hover && open < 0 ? gap * 0.45 : 0)
             + (open >= 0 ? Math.sign(i - open) * width * 0.5 : 0),
          tilt: -36 * Math.min(Math.abs(d), 1),   // 中間是正的方形，其他往前傾
          scale: Math.max(0.6, 1 + Math.min(d, 0) * 0.05),
          alpha: open >= 0 ? 0.25 : Math.max(0, Math.min(1, (6 - Math.abs(d)) / 1.5)),
        };
    const now = card.pose ??= { ...goal, y: goal.y + 180 + i * 30, alpha: 0 };   // 進場
    for (const prop in goal) {
      const diff = goal[prop] - now[prop];
      if (instant || reduceMotion.matches || Math.abs(diff) < 0.002) now[prop] = goal[prop];
      else { now[prop] += diff * 0.16; moving = true; }
    }
    card.style.transform = `translate(-50%, -50%) translateY(${now.y}px) perspective(900px) rotateX(${now.tilt}deg) scale(${now.scale})`;
    card.style.opacity = String(now.alpha);
    card.style.zIndex = String(isOpen ? 1000 : i + 1);   // 下面的蓋在上面的前方
    card.style.pointerEvents = now.alpha < 0.2 ? 'none' : '';
  });
  return moving;
}

function tick() {
  const diff = target - pos;
  const settled = reduceMotion.matches || Math.abs(diff) < 0.002;
  pos = settled ? target : pos + diff * 0.12;
  // 塑膠膜的反光：滑動越快越亮，停下來就慢慢淡掉；亮帶位置跟著捲動位置走
  glare += ((settled ? 0 : Math.min(1, Math.abs(diff) * 1.4)) - glare) * 0.18;
  if (glare < 0.01) glare = 0;
  stage.style.setProperty('--glare', glare.toFixed(3));
  stage.style.setProperty('--shift', pos.toFixed(3));
  const moving = layout();
  frame = moving || !settled || glare > 0 ? requestAnimationFrame(tick) : 0;
}
const animate = () => { frame ||= requestAnimationFrame(tick); };

function move(amount) {
  openKey = null;
  target = clamp(target + amount);
  select();
  animate();
}

// 停下來後對齊到整張，中間才會是正的方形
let snapTimer = 0;
function snap(delay = 180) {
  clearTimeout(snapTimer);
  snapTimer = setTimeout(() => { if (!openKey) move(Math.round(target) - target); }, delay);
}

function toggle(index) {
  target = clamp(index);
  hover = -1;
  animate();
  openPoster(shown[index]);
}

// 右邊（手機在下面）的資訊，換專輯時才重畫，避免播放器被重置
function select() {
  const index = openIndex();
  const item = shown[index];
  cards.forEach((card, i) => {
    card.classList.toggle('open', i === index);
    card.setAttribute('aria-expanded', String(i === index));
    if (i !== index) card.classList.remove('playing');
  });
  $('filter-name').textContent = activeTag ? `#${activeTag}` : '全部';
  $('counter').textContent = shown.length;

  const owned = Boolean(item && user && item.user_id === user.id);
  const key = item ? `${keyOf(item)}|${owned}|${activeTag}` : '';
  if (key === infoKey) return;
  infoKey = key;
  $('info').replaceChildren();
  cards[index]?.classList.remove('playing');
  if (!item) {
    $('info').append(el('p', { className: 'meta', textContent: '滾動瀏覽，點一張打開。' }));
    return;
  }

  const link = item.url ? parseLink(item.url) : null;
  $('info').append(
    el('h2', { textContent: item.title }),
    el('p', { className: 'meta', textContent: `${item.author} 分享 · ${link ? link.service : '範例（無連結）'}` }),
  );
  if (item.note) $('info').append(el('p', { textContent: item.note }));
  $('info').append(el('div', { className: 'tags' }, ...item.tags.map(tagButton)));
  const close = el('button', { type: 'button', textContent: '放回去' });
  close.onclick = () => toggle(index);
  const links = el('div', { className: 'links' }, close);
  $('info').append(links);
  if (!link) return;

  const play = el('button', { type: 'button', className: 'solid', textContent: '▶ 試聽' });
  play.onclick = () => {
    const player = $('info').querySelector('iframe');
    if (player) player.remove();
    else $('info').append(el('iframe', { src: link.embed, title: item.title, allow: 'encrypted-media; fullscreen' }));
    play.textContent = player ? '▶ 試聽' : '收合';
    cards[index].classList.toggle('playing', !player);
  };
  links.prepend(play);
  links.append(el('a', { href: link.open, target: '_blank', rel: 'noopener', textContent: `在 ${link.service} 開啟 ↗` }));
  if (owned) {
    const remove = el('button', { type: 'button', textContent: '刪除' });
    remove.onclick = () => removeItem(item);
    links.append(remove);
  }
}

const poster = $('poster');
let posterKey = null;
let posterState = '';

const linkOf = item => (item.url ? parseLink(item.url) : null);

// 中文字寬約 1em，英數約 0.7em；用來讓長名稱不超出畫面
const widthOf = text => [...text].reduce((sum, ch) => sum + (ch.charCodeAt(0) > 0x2e80 ? 1.05 : 0.75), 0.4);

function openPoster(item) {
  posterKey = keyOf(item);
  posterState = '';
  drawPoster();
  if (!poster.open) poster.showModal();
}

function drawPoster() {
  const item = shown.find(entry => keyOf(entry) === posterKey) ?? items.find(entry => keyOf(entry) === posterKey);
  if (!item) { if (poster.open) poster.close(); return; }
  const owned = Boolean(user && item.user_id === user.id);
  if (posterState === `${posterKey}|${owned}`) return;   // 避免重畫時播放器被重置
  posterState = `${posterKey}|${owned}`;

  const link = linkOf(item);
  const service = link ? link.service : 'DEMO';
  const kind = link?.podcast ? 'PODCAST' : 'PLAYLIST';
  const index = Math.max(0, items.indexOf(item));
  const date = item.created_at ? new Date(item.created_at) : new Date();
  const stamp = [date.getFullYear() % 100, date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, '0'));
  const hue = 212 + ([...item.title].reduce((sum, ch) => sum * 31 + ch.codePointAt(0), 7) % 360 % 30);

  // 封面：沒有圖片時用藍色圖案代替
  const art = () => {
    const node = el('span', { className: 'art' });
    coverOf(item).then(src => { if (src) node.append(el('img', { src, alt: '' })); });
    return node;
  };
  const span = (className, ...children) => el('span', { className }, ...children);

  const ticker = el('div', { className: 'ticker', ariaHidden: 'true' },
    ...Array.from({ length: 8 }, (_, i) => span('', i % 2 ? item.title : `${item.author} ${kind}`)));

  const band = el('div', { className: 'band' },
    el('h2', {}, el('span', { textContent: item.title })),
    span('meta-a', '+82'),
    span('meta-b', `${index + 1} of ${items.length}`),
    span('meta-c', `PLS${stamp.join('')}`),
    span('meta-d', kind, el('br'), stamp.join('')),
    span('ver', `${service} Ver.`));

  const foot = el('div', { className: 'foot' },
    art(),
    el('p', { textContent: item.note || link?.podcast ? '這個 Podcast 沒有留下介紹，按下播放自己聽聽看。' : '這張歌單沒有留下介紹，按下播放自己聽聽看。' }),
    span('badge', el('b', { textContent: stamp.join('-') }), el('strong', { textContent: 'PL/ST' }), el('small', { textContent: 'DIGITAL AUDIO' })));

  const close = el('button', { type: 'button', className: 'close', textContent: '✕ 關閉' });
  close.onclick = () => poster.close();
  const links = el('div', { className: 'links' });
  const player = el('div', { className: link?.podcast ? 'player podcast' : link && link.service !== 'Spotify' ? 'player video' : 'player' });
  if (link) {
    // 播放器一打開就固定顯示在中間
    player.append(el('iframe', { src: link.embed, title: item.title, allow: 'encrypted-media; fullscreen' }));
    links.append(el('a', { className: 'open', href: link.open, target: '_blank', rel: 'noopener', textContent: `在 ${link.service} 開啟 ↗` }));
  }
  if (owned) {
    const remove = el('button', { type: 'button', textContent: '刪除' });
    remove.onclick = () => removeItem(item);
    links.append(remove);
  }
  links.append(close);

  poster.style.setProperty('--hue', hue);
  poster.replaceChildren(ticker, el('div', { className: 'listen' }, player, art()), band, foot, links);
  poster.scrollTop = 0;
}

poster.addEventListener('close', () => { posterKey = null; posterState = ''; poster.replaceChildren(); });
poster.onclick = event => { if (event.target === poster && event.offsetX < 0) poster.close(); };

// 標籤列：只顯示最常用的 TAG_LIMIT 個（依使用次數排序），其餘收在「更多」裡
const TAG_LIMIT = 10;
let tagsOpen = false;
function renderTagBar() {
  const counts = new Map();
  items.forEach(item => item.tags.forEach(tag => counts.set(tag, (counts.get(tag) || 0) + 1)));
  const sorted = [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a));   // 次數相同維持先出現的在前
  let visible = tagsOpen ? sorted : sorted.slice(0, TAG_LIMIT);
  if (activeTag && !visible.includes(activeTag) && counts.has(activeTag)) visible = [...visible, activeTag];   // 選到的標籤一定要看得到
  const buttons = visible.map(tagButton);
  const hidden = sorted.length - TAG_LIMIT;
  if (hidden > 0) {
    const more = el('button', { type: 'button', className: 'more-tags', textContent: tagsOpen ? '收合 ▴' : `更多 ▾ (${hidden})` });
    more.setAttribute('aria-expanded', String(tagsOpen));
    more.onclick = () => { tagsOpen = !tagsOpen; renderTagBar(); };
    buttons.push(more);
  }
  $('tag-bar').replaceChildren(...buttons);
}

function render() {
  const query = $('search').value.trim().replace(/^[#＃]/, '').toLowerCase();
  const next = items.filter(item =>
    (!activeTag || item.tags.includes(activeTag)) &&
    [item.title, item.author, ...item.tags].join(' ').toLowerCase().includes(query));

  renderTagBar();
  $('empty').hidden = loading || next.length > 0;
  $('empty').textContent = items.length ? '找不到符合的歌單。' : '還沒有歌單，來分享第一個吧。';
  $('crate').hidden = next.length === 0;

  const same = next.length === shown.length && next.every((item, i) => keyOf(item) === keyOf(shown[i]));
  if (!same) {
    shown = next;
    hover = -1;
    if (openIndex() < 0) openKey = null;
    pos = target = clamp(openKey ? openIndex() : Math.floor((shown.length - 1) / 2));
    cards = shown.map(makeCard);
    stage.replaceChildren(...cards);
    infoKey = 'stale';
    animate();
  }
  select();
  layout();
  if (poster.open) drawPoster();
}

// 滾輪：連續捲動，到頭尾時讓頁面照常捲動
stage.addEventListener('wheel', event => {
  const step = event.deltaY / 90;
  if (clamp(target + step) === target) return;
  event.preventDefault();
  move(step);
  snap();
}, { passive: false });

// 拖曳或手指滑動
let drag = null;
let dragged = false;
stage.onpointerdown = event => { drag = { y: event.clientY, from: target, moved: false }; dragged = false; };
stage.onpointermove = event => {
  if (!drag) return;
  const dy = event.clientY - drag.y;
  if (!drag.moved && Math.abs(dy) < 6) return;
  if (!drag.moved) stage.setPointerCapture(event.pointerId);
  drag.moved = dragged = true;
  move(clamp(drag.from - dy / 50) - target);
};
stage.onpointerup = stage.onpointercancel = () => {
  if (drag?.moved) snap(0);
  drag = null;
};
stage.addEventListener('click', event => { if (dragged) { event.stopPropagation(); dragged = false; } }, true);

$('crate').onkeydown = event => {
  if (event.key === 'Escape' && openKey) return toggle(openIndex());
  const step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
  if (!step) return;
  event.preventDefault();
  move(Math.round(target) + step - target);
  cards[Math.round(target)]?.focus({ preventScroll: true });
};
window.addEventListener('resize', () => layout(true));

const showStatus = text => { $('status').textContent = text; };

async function fetchItems() {
  const { data, error } = await db.from('playlists').select('*')
    .order('created_at', { ascending: false }).limit(200);
  loading = false;
  if (error) showStatus('讀取歌單失敗，請稍後重新整理。');
  else items = data;
  render();
}

// 用網頁內的視窗確認，內建瀏覽器和手機不會被原生 confirm 擋掉
function askDelete(title) {
  const box = $('confirm');
  $('confirm-text').textContent = `確定要刪除「${title}」嗎？刪除後無法復原。`;
  return new Promise(resolve => {
    box.addEventListener('close', () => resolve(box.returnValue === 'ok'), { once: true });
    box.returnValue = 'cancel';
    box.showModal();
  });
}

async function removeItem(item) {
  if (!await askDelete(item.title)) return;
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

  if (!link) return $('error').textContent = '請貼上 Spotify（歌單、專輯、Podcast）或 YouTube 播放清單的完整連結。';
  if (!title || !author) return $('error').textContent = '請填寫名稱和暱稱。';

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
  if (shown.length) openPoster(shown[0]);   // 打開剛分享的那張
};

render();

if (db) {
  db.auth.onAuthStateChange((_event, session) => { user = session?.user ?? null; render(); });
  fetchItems();
} else if (online) {
  loading = false;
  showStatus('無法載入資料庫元件，請檢查網路後重新整理。');
}
