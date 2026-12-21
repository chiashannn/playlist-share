const STORAGE_KEY = 'playlists';

const SAMPLES = [
  { title: '夜間高速公路', author: '範例用戶A', note: '晚上開車回家的時候聽。', tags: ['適合開車聽', '深夜'] },
  { title: '一個人的週末', author: '範例用戶B', note: '不想出門，也不想講話。', tags: ['一個人', '放空'] },
  { title: '想哭就哭', author: '範例用戶C', note: '難過的時候不用假裝沒事。', tags: ['難過的時候', '深夜'] },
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
const online = Boolean(supabaseUrl && supabaseKey);   // false = 本機模式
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

function card(item) {
  const link = item.url ? parseLink(item.url) : null;
  const node = el('article', {},
    el('h2', { textContent: item.title }),
    el('p', { className: 'meta', textContent: `${item.author} 分享 · ${link ? link.service : '範例（無連結）'}` }),
  );
  if (item.note) node.append(el('p', { textContent: item.note }));
  node.append(el('div', { className: 'tags' }, ...item.tags.map(tagButton)));

  if (link) {
    const play = el('button', { type: 'button', textContent: '▶ 試聽' });
    play.onclick = () => {
      const open = node.querySelector('iframe');
      if (open) open.remove();
      else node.append(el('iframe', { src: link.embed, title: item.title, allow: 'encrypted-media; fullscreen' }));
      play.textContent = open ? '▶ 試聽' : '收合';
    };
    const anchor = el('a', { href: link.open, target: '_blank', rel: 'noopener', textContent: `在 ${link.service} 開啟 ↗` });
    const links = el('div', { className: 'links' }, play, anchor);
    if (user && item.user_id === user.id) {
      const remove = el('button', { type: 'button', textContent: '刪除' });
      remove.onclick = () => removeItem(item);
      links.append(remove);
    }
    node.append(links);
  }
  return node;
}

function render() {
  const all = items;
  const query = $('search').value.trim().replace(/^[#＃]/, '').toLowerCase();
  const shown = all.filter(item =>
    (!activeTag || item.tags.includes(activeTag)) &&
    [item.title, item.author, ...item.tags].join(' ').toLowerCase().includes(query));

  const tags = [...new Set(all.flatMap(item => item.tags))];
  $('tag-bar').replaceChildren(...tags.map(tagButton));
  $('list').replaceChildren(...shown.map(card));
  $('empty').hidden = loading || shown.length > 0;
  $('empty').textContent = items.length ? '找不到符合的歌單。' : '還沒有歌單，來分享第一個吧。';

}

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
};

render();

if (db) {
  db.auth.onAuthStateChange((_event, session) => { user = session?.user ?? null; render(); });
  fetchItems();
} else if (online) {
  loading = false;
  showStatus('無法載入資料庫元件，請檢查網路後重新整理。');
}
