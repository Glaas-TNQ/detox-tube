const view = document.getElementById('view');
const topbar = document.querySelector('.topbar');
const topForm = topbar.querySelector('form');
const hideThumbs = document.getElementById('hide-thumbs');

const tpl = (id) => document.getElementById(id).content.firstElementChild.cloneNode(true);

// ---------- settings ----------

function readSetting(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
function writeSetting(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable */ }
}

hideThumbs.checked = readSetting('hideThumbs', false);
document.body.classList.toggle('no-thumbs', hideThumbs.checked);
hideThumbs.addEventListener('change', () => {
  document.body.classList.toggle('no-thumbs', hideThumbs.checked);
  writeSetting('hideThumbs', hideThumbs.checked);
});

// ---------- routing ----------

history.scrollRestoration = 'manual';

function navigate(url, { replace = false } = {}) {
  if (replace) history.replaceState(null, '', url);
  else history.pushState(null, '', url);
  render();
}

document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-link]');
  if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
  const url = new URL(a.href, location.origin);
  if (url.origin !== location.origin) return;
  e.preventDefault();
  navigate(url.pathname + url.search);
});

window.addEventListener('popstate', render);

// Accept a pasted YouTube link and go straight to that one video.
function videoIdFromInput(value) {
  let url;
  try { url = new URL(value.trim()); } catch { return null; }
  if (!/(^|\.)youtube(-nocookie)?\.com$|^youtu\.be$/.test(url.hostname)) return null;
  const id = url.hostname === 'youtu.be'
    ? url.pathname.slice(1)
    : url.searchParams.get('v') || url.pathname.match(/^\/(?:shorts|embed|live|v)\/([\w-]{11})/)?.[1];
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

function handleSearchSubmit(e) {
  e.preventDefault();
  const q = new FormData(e.target).get('q').toString().trim();
  if (!q) return;
  const id = videoIdFromInput(q);
  if (id) return navigate(`/watch?v=${id}`);
  const params = new URLSearchParams({ q });
  // keep the current filters when searching again from the results page
  const current = new URLSearchParams(location.search);
  for (const key of ['sort', 'date', 'duration']) {
    if (location.pathname === '/search' && current.get(key)) params.set(key, current.get(key));
  }
  navigate(`/search?${params}`);
}
topForm.addEventListener('submit', handleSearchSubmit);

let player = null;
function destroyPlayer() {
  if (player) { try { player.destroy(); } catch { /* already gone */ } player = null; }
}

function render() {
  destroyPlayer();
  const { pathname } = location;
  const params = new URLSearchParams(location.search);
  if (pathname === '/search' && params.get('q')) return renderSearch(params);
  if (pathname === '/watch' && params.get('v')) return renderWatch(params.get('v'));
  if (pathname !== '/') history.replaceState(null, '', '/');
  renderHome();
}

// ---------- home ----------

function renderHome() {
  topbar.hidden = true;
  document.title = 'Detox Tube';
  const el = tpl('tpl-home');
  el.querySelector('form').addEventListener('submit', handleSearchSubmit);
  view.replaceChildren(el);
  el.querySelector('input').focus();
}

// ---------- search ----------

let lastSearch = null; // { key, items, next, scrollY } so "back" doesn't refetch

async function api(url) {
  const res = await fetch(url);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Errore ${res.status}`);
  return body;
}

function renderSearch(params) {
  topbar.hidden = false;
  const q = params.get('q');
  const restoreY = lastSearch?.key === location.search ? lastSearch.scrollY : 0;
  topForm.q.value = q;
  document.title = `${q} · Detox Tube`;

  const el = tpl('tpl-search');
  const filters = el.querySelector('.filters');
  const list = el.querySelector('.list');
  const status = el.querySelector('.status');
  const more = el.querySelector('.more');
  for (const key of ['sort', 'date', 'duration']) {
    if (params.get(key)) filters.elements[key].value = params.get(key);
  }
  filters.addEventListener('change', () => {
    const next = new URLSearchParams({ q });
    for (const key of ['sort', 'date', 'duration']) {
      const v = filters.elements[key].value;
      if (v !== filters.elements[key].options[0].value) next.set(key, v);
    }
    navigate(`/search?${next}`, { replace: true });
  });
  view.replaceChildren(el);

  const key = location.search;
  let state = { key, items: [], next: null, scrollY: 0 };

  const setStatus = (msg, isError = false) => {
    status.textContent = msg;
    status.classList.toggle('error', isError);
  };
  const append = (items) => {
    for (const item of items) list.append(renderItem(item));
    state.items.push(...items);
    more.hidden = !state.next;
    if (!state.items.length) setStatus('Nessun risultato. Prova con altre parole chiave.');
    else setStatus('');
  };

  more.addEventListener('click', async () => {
    more.disabled = true;
    more.textContent = 'Carico…';
    try {
      const data = await api(`/api/search/more?token=${encodeURIComponent(state.next)}`);
      state.next = data.next;
      append(data.items);
    } catch (err) {
      setStatus(err.message, true);
    } finally {
      more.disabled = false;
      more.textContent = 'Carica altri risultati';
    }
  });

  if (lastSearch?.key === key) {
    state = lastSearch;
    const items = state.items;
    state.items = [];
    append(items);
    requestAnimationFrame(() => window.scrollTo(0, restoreY));
    return;
  }

  window.scrollTo(0, 0);
  lastSearch = state;
  setStatus('Cerco…');
  more.hidden = true;
  const query = new URLSearchParams(params);
  api(`/api/search?${query}`)
    .then((data) => {
      if (lastSearch !== state) return; // a newer search replaced this one
      state.next = data.next;
      append(data.items);
    })
    .catch((err) => setStatus(err.message, true));
}

// Remember the scroll position so returning from a video lands in the same place.
window.addEventListener('scroll', () => {
  if (location.pathname === '/search' && lastSearch?.key === location.search) lastSearch.scrollY = window.scrollY;
}, { passive: true });

function renderItem(item) {
  const li = tpl('tpl-item');
  const link = li.querySelector('a');
  link.href = `/watch?v=${item.id}`;
  li.querySelector('img').src = item.thumbnail;
  li.querySelector('.duration').textContent = item.duration;
  li.querySelector('.title').textContent = item.title;
  li.querySelector('.sub').textContent = [item.channel, item.views, item.published].filter(Boolean).join(' · ');
  li.querySelector('.snippet').textContent = item.snippet;
  return li;
}

// ---------- watch ----------

let ytApiPromise = null;
function loadYouTubeApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!ytApiPromise) {
    ytApiPromise = new Promise((resolve, reject) => {
      window.onYouTubeIframeAPIReady = () => resolve(window.YT);
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      s.onerror = () => { ytApiPromise = null; reject(new Error('Impossibile caricare il player di YouTube.')); };
      document.head.append(s);
    });
  }
  return ytApiPromise;
}

const escapeHtml = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function toSeconds(stamp) {
  return stamp.split(':').reduce((acc, part) => acc * 60 + Number(part), 0);
}

// Linkify URLs (YouTube video links stay inside the app) and make timestamps seek the player.
function formatDescription(text) {
  const pattern = /(https?:\/\/[^\s<]+)|(?<![\w:])((?:\d{1,2}:)?\d{1,2}:\d{2})(?![\w:])/g;
  return escapeHtml(text).replace(pattern, (match, url, stamp) => {
    if (stamp) return `<a href="#" data-seek="${toSeconds(stamp)}">${stamp}</a>`;
    const raw = url.replace(/&amp;/g, '&');
    const id = videoIdFromInput(raw);
    if (id) return `<a href="/watch?v=${id}" data-link>${url}</a>`;
    return `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`;
  });
}

function renderWatch(id) {
  topbar.hidden = false;
  topForm.q.value = '';
  if (!/^[\w-]{11}$/.test(id)) return navigate('/', { replace: true });

  const el = tpl('tpl-watch');
  const backHref = lastSearch ? `/search${lastSearch.key}` : '/';
  for (const a of el.querySelectorAll('.back, .back-to-results')) a.href = backHref;
  if (!lastSearch) el.querySelector('.back').textContent = '← Nuova ricerca';
  const ended = el.querySelector('.ended');
  const fallback = el.querySelector('.fallback');
  el.querySelector('.fallback__link').href = `https://www.youtube.com/watch?v=${id}`;
  view.replaceChildren(el);
  window.scrollTo(0, 0);

  const showFallback = () => { fallback.hidden = false; };

  loadYouTubeApi().then((YT) => {
    if (location.search !== `?v=${id}` || !document.getElementById('yt-player')) return;
    player = new YT.Player('yt-player', {
      host: 'https://www.youtube-nocookie.com',
      videoId: id,
      playerVars: {
        autoplay: 1,
        rel: 0, // related videos only from the same channel (YouTube no longer allows disabling them)
        iv_load_policy: 3, // no annotations
        playsinline: 1,
        origin: location.origin,
      },
      events: {
        onStateChange: (e) => {
          // Cover the end screen so no suggestions show up when the video ends.
          ended.hidden = e.data !== YT.PlayerState.ENDED;
        },
        onError: (e) => { if ([101, 150, 152, 153].includes(e.data)) showFallback(); },
      },
    });
  }).catch(showFallback);

  el.querySelector('.replay').addEventListener('click', () => {
    ended.hidden = true;
    player?.seekTo(0, true);
    player?.playVideo();
  });

  el.querySelector('.desc__body').addEventListener('click', (e) => {
    const a = e.target.closest('a[data-seek]');
    if (!a) return;
    e.preventDefault();
    ended.hidden = true;
    player?.seekTo(Number(a.dataset.seek), true);
    player?.playVideo();
    el.querySelector('.player').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  api(`/api/video/${id}`)
    .then((info) => {
      if (location.search !== `?v=${id}`) return;
      document.title = `${info.title} · Detox Tube`;
      el.querySelector('.watch__title').textContent = info.title;
      const sub = el.querySelector('.watch__sub');
      const channel = document.createElement('a');
      channel.textContent = info.channel;
      channel.href = `/search?${new URLSearchParams({ q: info.channel })}`;
      channel.dataset.link = '';
      channel.title = 'Cerca i video di questo canale';
      sub.replaceChildren(channel);
      const extra = [];
      if (info.isLive) extra.push('In diretta');
      else if (info.views != null) extra.push(`${Number(info.views).toLocaleString('it-IT')} visualizzazioni`);
      if (extra.length) sub.append(` · ${extra.join(' · ')}`);
      const desc = el.querySelector('.desc');
      if (info.description.trim()) desc.querySelector('.desc__body').innerHTML = formatDescription(info.description);
      else desc.hidden = true;
      if (!info.embeddable) showFallback();
    })
    .catch((err) => {
      el.querySelector('.watch__title').textContent = err.message;
    });
}

render();
