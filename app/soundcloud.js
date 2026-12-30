// SoundCloud through its own official player. No account or key: you add songs and playlists by their link.
const HOME = 'https://w.soundcloud.com', store = localStorage;
export const saved = () => { try { return JSON.parse(store.getItem('sc_saved')) || []; } catch { return []; } };
const keep = all => store.setItem('sc_saved', JSON.stringify(all));
export const remove = url => keep(saved().filter(s => s.url !== url));

const decode = html => new DOMParser().parseFromString(html, 'text/html').documentElement.textContent;
const isLink = text => /^https:\/\/([a-z]+\.)?soundcloud\.com\/\S+$/i.test(text);
/** Adds a song, playlist or artist from its link. */
async function add(link) {
  const url = link.replace('//m.', '//').replace('//www.', '//');
  const r = await fetch('https://soundcloud.com/oembed?' + new URLSearchParams({ format: 'json', url })).catch(() => null);
  if (!r?.ok) throw new Error('SoundCloud does not know that link, or there is no connection.');
  const j = await r.json(), src = new URL(new DOMParser().parseFromString(j.html, 'text/html').querySelector('iframe').src);
  const real = src.searchParams.get('url') || '';
  if (!/^https:\/\/api\.soundcloud\.com\/(tracks|playlists|users)\//.test(real)) throw new Error('That link is not a song or a playlist.');
  const by = decode(j.author_name || ''), title = decode(j.title || '');
  const item = { url: real, title: title.endsWith(' by ' + by) ? title.slice(0, -4 - by.length) : title, by, art: j.thumbnail_url || '', song: real.includes('/tracks/') };
  keep([item, ...saved().filter(s => s.url !== real)]);
  return item;
}
/** A pasted link is added at once; words open SoundCloud itself to search. Returns the new item, or null. */
export async function find(text, native) {
  if (isLink(text)) return add(text);
  if (!native) throw new Error('Paste a SoundCloud link here.');
  const link = await native.postMessage({ do: 'browse', q: text });
  return link ? add(link) : null;
}

// ---------- the player: messages to and from SoundCloud's frame ----------
class Player {
  constructor(frame, heard) {
    this.frame = frame; this.waiting = {}; this.heard = heard;
    this.listen = e => {
      if (e.source !== frame.contentWindow || e.origin !== HOME) return;
      let m; try { m = JSON.parse(e.data); } catch { return; }
      const w = this.waiting[m.method]; if (w) { delete this.waiting[m.method]; w(m.value); }
      heard?.(m.method, m.value);
    };
    addEventListener('message', this.listen);
  }
  send(method, value) { this.frame.contentWindow.postMessage(JSON.stringify({ method, value }), HOME); }
  answer(method, ms = 5000) {
    return new Promise((ok, no) => { const t = setTimeout(() => no(new Error('SoundCloud did not answer. Try again.')), ms); this.waiting[method] = v => { clearTimeout(t); ok(v); }; });
  }
  ask(method) { const a = this.answer(method); this.send(method); return a; }
  async load(url) {
    const ready = this.answer('ready', 20000);
    this.frame.src = HOME + '/player/?' + new URLSearchParams({ url, visual: true, show_artwork: true, hide_related: true, show_comments: false, show_reposts: false, show_teaser: false });
    await ready; this.url = url;
    for (const e of ['play', 'pause', 'playProgress', 'finish']) this.send('addEventListener', e);
  }
  close() { removeEventListener('message', this.listen); this.frame.remove(); }
}
const track = s => ({ id: 'sc' + s.id, uri: 'sc' + s.id, title: s.title || 'Song', artist: s.user?.username || '', first: s.publisher_metadata?.artist || s.user?.username || '', album: '',
  ms: s.duration || 0, preview: s.policy === 'SNIP' || (s.full_duration || 0) > (s.duration || 0) + 1000,
  art: (s.artwork_url || s.user?.avatar_url || '').replace('-large', '-t300x300'), thumb: s.artwork_url || s.user?.avatar_url || '', sc: true });

let main = null, cur = null, queue = [], playing = false, pos = 0, at = 0, turn = 0;
const changed = () => dispatchEvent(new Event('scchange'));
const where = () => playing ? pos + Date.now() - at : pos;
async function heard(what, v) {
  if (what === 'playProgress') { pos = v.currentPosition; at = Date.now(); }   // one can still come just after a pause, so it does not mean "playing"
  if (what === 'pause') { pos = where(); playing = false; changed(); }
  if (what === 'finish' && queue.length) return step(1);
  if (what === 'play') {
    at = Date.now(); playing = true;
    // A playlist moves on by itself, so ask which song this is.
    if (!queue.length) { const mine = turn, s = await main.ask('getCurrentSound').catch(() => null); if (mine === turn && s && cur?.id !== 'sc' + s.id) { cur = track(s); pos = 0; at = Date.now(); } }
    changed();
  }
}
async function start(t) {
  const mine = ++turn; main ||= new Player(document.querySelector('#scframe'), heard);
  if (playing) main.send('pause');
  await main.load(t.uri); const s = await main.ask('getCurrentSound');
  if (mine !== turn) return;
  if (!s || s.policy === 'BLOCK') throw new Error('SoundCloud does not let other apps play this song. Try another upload of it.');
  Object.assign(t, track(s), { id: t.id, uri: t.uri }); keep(saved().map(x => x.url === t.uri ? { ...x, ms: t.ms } : x));
  cur = t; pos = 0; at = Date.now(); playing = true; main.send('play');
}
async function step(by) { const i = queue.indexOf(cur); if (i < 0) return; 
  // Go past songs that will not play.
  for (let k = 1; k <= queue.length; k++) { try { await start(queue[(i + by * k + queue.length * k) % queue.length]); return changed(); } catch {} }
}

export const soundcloud = {
  async lists() { return [{ id: 'songs', name: 'My songs' }, ...saved().filter(s => !s.song).map(s => ({ id: s.url, name: s.title, url: s.url }))]; },
  async tracks(list) {
    if (!list.url) return saved().filter(s => s.song).map(s => ({ id: s.url, uri: s.url, title: s.title, artist: s.by, first: s.by, album: '', ms: s.ms || 0, art: s.art, thumb: s.art, sc: true }));
    // Read the playlist in a second, unseen player, so the music that is on keeps playing.
    const f = document.createElement('iframe'); f.className = 'unseen'; f.title = 'SoundCloud'; document.body.append(f);
    const p = new Player(f);
    try { await p.load(list.url); return (await p.ask('getSounds')).map((s, n) => ({ ...track(s), title: s.title || 'Song ' + (n + 1), n })); }
    finally { p.close(); }
  },
  async play(t, list, all) {
    if (!list?.url) { queue = all.filter(x => x.sc); return start(t); }
    queue = []; const mine = ++turn; main ||= new Player(document.querySelector('#scframe'), heard);
    if (main.url !== list.url) { if (playing) main.send('pause'); await main.load(list.url); }
    if (mine !== turn) return;
    main.send('skip', t.n); main.send('play');
    if (!t.ms) { await new Promise(r => setTimeout(r, 1200)); const s = await main.ask('getCurrentSound'); if (s?.title) Object.assign(t, track(s), { n: t.n }); }
    if (mine !== turn) return;
    cur = t; pos = 0; at = Date.now(); playing = true;
  },
  state: async () => cur && { track: cur, playing, pos: where() },
  async toggle(was) { pos = where(); at = Date.now(); playing = !was; main.send(was ? 'pause' : 'play'); },
  next: async () => queue.length ? step(1) : main.send('next'),
  prev: async () => { if (where() > 3000) { main.send('seekTo', 0); pos = 0; at = Date.now(); } else if (queue.length) await step(-1); else main.send('prev'); },
};
export function hush() { if (main && playing) main.send('pause'); }

// ---------- which song is it? Uploads are often called "Artist - Title (Official Audio)" ----------
const plain = s => (s || '').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const tidy = s => s.replace(/[([][^)\]]*[)\]]/g, ' ').replace(/\b(official|prod\.? by|free (dl|download))\b.*$/i, '').replace(/\s+/g, ' ').trim();
/** Lyrics of the same song: the artist's name must be in the upload and the length must match. Better none than wrong ones. */
export async function lyricsOf(t, get) {
  if (t.preview) return null;
  const [a, ...rest] = tidy(t.title).split(/\s+[-–—]\s+/), name = rest.length ? rest.join(' ') : a, artist = rest.length ? a : t.first;
  const all = ` ${plain(t.title)} ${plain(t.artist)} ${plain(t.first)} `, secs = t.ms / 1000, wanted = plain(name);
  const fits = x => x.syncedLyrics && Math.abs(x.duration - secs) <= 3 && all.includes(` ${plain(x.artistName).split(' feat ')[0]} `) && (n => n && (n.includes(wanted) || ` ${plain(t.title)} `.includes(` ${n} `)))(plain(tidy(x.trackName)));
  for (const q of [{ track_name: name, artist_name: artist }, { q: rest.length ? artist + ' ' + name : name + ' ' + t.first }]) {
    const hit = (await get('search', q) || []).filter(fits).sort((x, y) => Math.abs(x.duration - secs) - Math.abs(y.duration - secs))[0];
    if (hit) return hit;
  }
  return null;
}
