import { soundcloud, hush, lyricsOf } from './soundcloud.js';
// Where songs come from: SoundCloud, the user's Spotify, or three try-out songs when it is not connected.
const API = 'https://api.spotify.com/v1', ACC = 'https://accounts.spotify.com';
const SCOPES = 'user-read-playback-state user-modify-playback-state user-library-read playlist-read-private playlist-read-collaborative user-read-recently-played';
const store = localStorage;
// Inside the real iPhone app the app itself signs in and keeps the keys.
export const native = window.webkit?.messageHandlers?.native;
export const redirect = () => native ? 'standby-login://callback' : location.origin + '/';
export const connected = () => native ? !!window.nativeConnected : !!store.getItem('sp_refresh');

const b64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => b64(crypto.getRandomValues(new Uint8Array(48)));

export async function connect(clientId) {
  if (native) { await native.postMessage({ do: 'connect', id: clientId }); store.setItem('sp_client', clientId); window.nativeConnected = true; return; }
  const verifier = random(), state = random();
  store.setItem('sp_client', clientId); store.setItem('sp_verifier', verifier); store.setItem('sp_state', state);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  location.href = ACC + '/authorize?' + new URLSearchParams({ client_id: clientId, response_type: 'code', redirect_uri: redirect(),
    scope: SCOPES, state, code_challenge_method: 'S256', code_challenge: b64(hash) });
}
export function disconnect() {
  if (native) { window.nativeConnected = false; native.postMessage({ do: 'disconnect' }); return; }
  for (const k of ['sp_refresh', 'sp_access', 'sp_expires']) store.removeItem(k); }

async function tokens(params) {
  const r = await fetch(ACC + '/api/token', { method: 'POST', body: new URLSearchParams({ client_id: store.getItem('sp_client'), ...params }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (params.grant_type === 'refresh_token' && j.error === 'invalid_grant') disconnect();
    throw new Error(j.error_description || 'Spotify sign-in failed.');
  }
  store.setItem('sp_access', j.access_token);
  store.setItem('sp_expires', Date.now() + (j.expires_in - 60) * 1000);
  if (j.refresh_token) store.setItem('sp_refresh', j.refresh_token);
  return j.access_token;
}
/** Finishes a sign-in when Spotify sends the user back. Returns a message, or null if this was a normal start. */
export async function finishSignIn() {
  const p = new URLSearchParams(location.search);
  if (!p.has('state')) return null;
  history.replaceState(null, '', '/');
  const ok = p.get('state') === store.getItem('sp_state'), verifier = store.getItem('sp_verifier');
  store.removeItem('sp_state'); store.removeItem('sp_verifier');
  if (!ok) return 'That sign-in did not start here. Try Connect again.';
  if (!p.has('code')) return 'Spotify was not connected.';
  try { await tokens({ grant_type: 'authorization_code', code: p.get('code'), redirect_uri: redirect(), code_verifier: verifier }); return 'Spotify is connected.'; }
  catch (e) { return e.message; }
}

let refreshing = null, waitUntil = 0;
async function call(path, method = 'GET', body, retried) {
  if (Date.now() < waitUntil) throw new Error('Spotify asked for a short pause. Try again soon.');
  let token = store.getItem('sp_access');
  if (native) token = await native.postMessage({ do: 'token', fresh: !!retried });
  else if (Date.now() > +store.getItem('sp_expires')) {
    refreshing ||= tokens({ grant_type: 'refresh_token', refresh_token: store.getItem('sp_refresh') }).finally(() => refreshing = null);
    token = await refreshing;
  }
  const r = await fetch(API + path, { method, headers: { Authorization: 'Bearer ' + token, ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) });
  if (r.status === 401 && !retried) { store.setItem('sp_expires', 0); return call(path, method, body, true); }
  if (r.status === 429) { waitUntil = Date.now() + (+r.headers.get('Retry-After') || 10) * 1000; throw new Error('Spotify asked for a short pause. Try again soon.'); }
  const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch {}
  if (!r.ok) { const e = new Error(j?.error?.message || 'Spotify error ' + r.status); e.status = r.status; e.reason = j?.error?.reason; throw e; }
  return j;
}
const track = t => t && t.uri && t.type !== 'episode' ? { id: t.id || t.uri, uri: t.uri, title: t.name, artist: (t.artists || []).map(a => a.name).join(', '), first: t.artists?.[0]?.name || '',
  album: t.album?.name || '', ms: t.duration_ms, art: t.album?.images?.[0]?.url || '', thumb: t.album?.images?.at(-1)?.url || '' } : null;

const spotify = {
  async lists() {
    const out = [{ id: 'liked', name: 'Liked songs' }, { id: 'recent', name: 'Recently played' }];
    const j = await call('/me/playlists?limit=50');
    for (const p of j.items) if (p) out.push({ id: p.id, name: p.name, uri: p.uri });
    return out;
  },
  async tracks(list) {
    const path = list.id === 'liked' ? '/me/tracks?limit=50' : list.id === 'recent' ? '/me/player/recently-played?limit=50' : `/playlists/${list.id}/items?limit=50`;
    const seen = new Set();
    return (await call(path)).items.map(i => track(i.item || i.track)).filter(t => t && !seen.has(t.uri) && seen.add(t.uri));
  },
  async search(q) { return (await call('/search?' + new URLSearchParams({ q, type: 'track', limit: 10 }))).tracks.items.map(track).filter(Boolean); },
  async play(t, list, all) {
    const body = list?.uri ? { context_uri: list.uri, offset: { uri: t.uri } } : { uris: all.slice(all.indexOf(t)).map(x => x.uri) };
    try { await call('/me/player/play', 'PUT', body); }
    catch (e) {
      if (e.status !== 404) throw e;
      // Nothing is active: wake the phone's own Spotify first, then any other player.
      const devices = (await call('/me/player/devices')).devices.filter(d => d.id && !d.is_restricted);
      const d = devices.find(d => d.type === 'Smartphone') || devices[0];
      if (!d) { const n = new Error('Open the Spotify app once, then come back.'); n.open = true; throw n; }
      await call('/me/player/play?device_id=' + encodeURIComponent(d.id), 'PUT', body);
    }
  },
  async state() {
    const j = await call('/me/player'), t = track(j?.item);
    return t && { track: t, playing: j.is_playing, pos: j.progress_ms || 0 };
  },
  toggle: playing => call('/me/player/' + (playing ? 'pause' : 'play'), 'PUT'),
  next: () => call('/me/player/next', 'POST'),
  prev: () => call('/me/player/previous', 'POST'),
};

// Try-out songs (own words, no sound) so the screen can be seen before Spotify is connected.
const art = (a, b, c) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300"><rect width="300" height="300" fill="${a}"/><circle cx="205" cy="105" r="70" fill="${b}"/><path d="M0 215q75-45 150 0t150 0v85H0z" fill="${c}"/></svg>`);
const demoSongs = [
  ['Desk Light', 'Try-out song', art('#27348b', '#ffb35c', '#0d1440'), ['The city hums below my window', 'One small lamp is still awake', 'I turned the phone upon its side', 'And let the evening take its shape', '', 'Every word comes in from nowhere', 'Finds its place and starts to fall', 'Slow as snow along the glass', 'Soft as headlights on the wall']],
  ['Low Tide', 'Try-out song', art('#0f5e5a', '#f4e3b2', '#06302f'), ['Walk me where the water left', 'Silver lines across the sand', 'All the noise went out with it', 'Half a shell is in my hand', '', 'Come back in, come back slow', 'Bring the colour with the cold']],
  ['Last Train North', 'Try-out song', art('#8d2f23', '#ffd9c2', '#3a0f0a'), ['Platform lights go two by two', 'Someone laughs and someone sleeps', 'I have got a seat for you', 'And a promise I can keep', '', 'North until the map runs out', 'North until the morning starts']],
].map(([title, artist, a, words], n) => ({ id: 'demo' + n, uri: 'demo' + n, title, artist, first: artist, album: '', art: a, thumb: a, ms: (words.length * 4 + 5) * 1000, demo: words.map((text, i) => ({ t: 1500 + i * 4000, text })) }));
let d = { i: 0, at: 0, pos: 0, playing: false, used: false };
const dpos = () => d.playing ? d.pos + Date.now() - d.at : d.pos;
const dset = (i, pos, playing) => { d = { i: (i + demoSongs.length) % demoSongs.length, pos, at: Date.now(), playing, used: true }; };
const demo = {
  lists: async () => [{ id: 'demo', name: 'Try-out songs' }],
  tracks: async () => demoSongs,
  search: async q => demoSongs.filter(t => t.title.toLowerCase().includes(q.toLowerCase())),
  play: async t => dset(demoSongs.indexOf(t), 0, true),
  state: async () => { if (!d.used) return null; if (dpos() > demoSongs[d.i].ms) dset(d.i + 1, 0, true); return { track: demoSongs[d.i], playing: d.playing, pos: dpos() }; },
  toggle: async p => dset(d.i, dpos(), !p),
  next: async () => dset(d.i + 1, 0, true),
  prev: async () => dset(dpos() > 3000 ? d.i : d.i - 1, 0, true),
};
const other = () => connected() ? spotify : demo;
let browsing = store.getItem('from') === 'sc', heard = false;   // what the list shows, and what is playing
export const choose = sc => { browsing = sc; store.setItem('from', sc ? 'sc' : 'sp'); };
export const mode = () => browsing ? 'sc' : connected() ? 'spotify' : 'demo';
export const source = () => browsing ? soundcloud : other();
export const player = () => heard ? soundcloud : other();
export const onSoundCloud = () => heard;
export async function playSong(t, list, all) {
  if (browsing && !heard && connected()) spotify.state().then(s => s?.playing && spotify.toggle(true)).catch(() => {});
  if (!browsing) hush();
  await source().play(t, list, all); heard = browsing;
}

// Timed lyrics from lrclib.net
export function parseLrc(text) {
  const out = [];
  for (const row of text.split('\n')) {
    const stamps = [...row.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    const words = row.replace(/\[[^\]]*\]/g, '').trim();
    for (const s of stamps) out.push({ t: (+s[1] * 60 + +s[2]) * 1000, text: words });
  }
  return out.sort((a, b) => a.t - b.t);
}
const cache = new Map(); let lrcWait = 0;
/** Timed lines, [] when the song has none. Throws when the service could not be reached. */
export async function lyricsFor(t) {
  if (t.demo) return t.demo;
  if (cache.has(t.id)) return cache.get(t.id);
  if (Date.now() < lrcWait) throw new Error('busy');
  const get = async (path, q) => {
    const r = await fetch('https://lrclib.net/api/' + path + '?' + new URLSearchParams(q), { headers: { 'Lrclib-Client': 'StandBy-Screen v1.0' } });
    if (r.status === 429) lrcWait = Date.now() + (+r.headers.get('Retry-After') || 30) * 1300;
    if (r.status === 404) return null;
    if (!r.ok) throw new Error('lyrics ' + r.status);
    return r.json();
  };
  const secs = Math.round(t.ms / 1000);
  let hit = t.sc ? await lyricsOf(t, get) : await get('get', { track_name: t.title, artist_name: t.first, album_name: t.album, duration: secs });
  if (!t.sc && !hit?.syncedLyrics) {
    const name = t.title.replace(/\s*[-(\[].*(remaster|feat|with|version|edit).*$/i, '');
    hit = (await get('search', { track_name: name, artist_name: t.first }) || []).filter(x => x.syncedLyrics && Math.abs(x.duration - secs) <= 3)
      .sort((a, b) => Math.abs(a.duration - secs) - Math.abs(b.duration - secs))[0];
  }
  const lines = hit?.syncedLyrics ? parseLrc(hit.syncedLyrics) : [];
  if (cache.size > 100) cache.clear();
  cache.set(t.id, lines);
  return lines;
}
