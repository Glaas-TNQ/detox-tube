import express from 'express';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Innertube } from 'youtubei.js';

const PORT = Number(process.env.PORT) || 3000;
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const MIN_SECONDS = 61; // anything at or under a minute is treated as a Short

let ytPromise = null;
function getYt() {
  if (!ytPromise) {
    ytPromise = Innertube.create({ retrieve_player: false, lang: 'it', location: 'IT' })
      .catch((err) => { ytPromise = null; throw err; });
  }
  return ytPromise;
}

// Continuations live server-side; the client only gets an opaque token.
const continuations = new Map();
const CONTINUATION_TTL = 30 * 60 * 1000;
function storeContinuation(search) {
  if (!search.has_continuation) return null;
  const token = randomUUID();
  continuations.set(token, { search, expires: Date.now() + CONTINUATION_TTL });
  return token;
}
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of continuations) if (v.expires < now) continuations.delete(k);
}, 5 * 60 * 1000).unref();

const text = (t) => (t == null ? '' : t.toString());

function isShort(v) {
  const url = v.endpoint?.metadata?.url || '';
  if (url.includes('/shorts/')) return true;
  const secs = v.duration?.seconds;
  // Live streams and premieres have no duration; keep them.
  return typeof secs === 'number' && secs > 0 && secs < MIN_SECONDS;
}

function mapVideo(v) {
  const thumbs = v.thumbnails || [];
  return {
    id: v.video_id,
    title: text(v.title),
    channel: v.author?.name || '',
    channelId: v.author?.id || '',
    duration: v.duration?.text || (v.is_live ? 'LIVE' : ''),
    views: text(v.short_view_count) ? `${text(v.short_view_count)} visualizzazioni` : text(v.view_count),
    published: text(v.published),
    snippet: text(v.description_snippet),
    thumbnail: thumbs[0]?.url || `https://i.ytimg.com/vi/${v.video_id}/hqdefault.jpg`,
  };
}

function pack(search) {
  const items = (search.videos || [])
    .filter((v) => v.type === 'Video' && v.video_id && !isShort(v))
    .map(mapVideo);
  return { items, next: storeContinuation(search) };
}

const FILTERS = {
  sort: ['relevance', 'popularity'],
  date: ['all', 'today', 'week', 'month', 'year'],
  duration: ['all', 'under_three_mins', 'three_to_twenty_mins', 'over_twenty_mins'],
};
const pick = (value, allowed) => (allowed.includes(value) ? value : allowed[0]);

const app = express();
app.disable('x-powered-by');

app.get('/api/search', async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 200);
  if (!q) return res.status(400).json({ error: 'Scrivi qualcosa da cercare.' });
  const filters = { type: 'video' };
  const sort = pick(req.query.sort, FILTERS.sort);
  const date = pick(req.query.date, FILTERS.date);
  const duration = pick(req.query.duration, FILTERS.duration);
  if (sort !== 'relevance') filters.prioritize = sort;
  if (date !== 'all') filters.upload_date = date;
  if (duration !== 'all') filters.duration = duration;
  try {
    const yt = await getYt();
    res.json(pack(await yt.search(q, filters)));
  } catch (err) {
    console.error('search failed:', err);
    res.status(502).json({ error: 'Ricerca non riuscita. Riprova tra poco.' });
  }
});

app.get('/api/search/more', async (req, res) => {
  const entry = continuations.get(String(req.query.token || ''));
  if (!entry) return res.status(410).json({ error: 'Risultati scaduti: rifai la ricerca.' });
  continuations.delete(req.query.token);
  try {
    res.json(pack(await entry.search.getContinuation()));
  } catch (err) {
    console.error('continuation failed:', err);
    res.status(502).json({ error: 'Impossibile caricare altri risultati.' });
  }
});

app.get('/api/video/:id', async (req, res) => {
  const id = req.params.id;
  if (!/^[\w-]{11}$/.test(id)) return res.status(400).json({ error: 'ID video non valido.' });
  try {
    const yt = await getYt();
    const info = await yt.getBasicInfo(id);
    const b = info.basic_info;
    res.json({
      id,
      title: b.title || '',
      channel: b.channel?.name || b.author || '',
      channelId: b.channel?.id || b.channel_id || '',
      description: b.short_description || '',
      views: b.view_count ?? null,
      duration: b.duration ?? null,
      isLive: Boolean(b.is_live),
      embeddable: b.embed !== null && info.playability_status?.playable_in_embed !== false,
    });
  } catch (err) {
    console.error('video info failed:', err);
    res.status(502).json({ error: 'Impossibile caricare il video.' });
  }
});

app.use(express.static(path.join(ROOT, 'public'), { index: false }));

// Client-side routes: /, /search, /watch
app.get(['/', '/search', '/watch'], (_req, res) => {
  res.sendFile(path.join(ROOT, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Detox Tube in ascolto su http://localhost:${PORT}`);
});
