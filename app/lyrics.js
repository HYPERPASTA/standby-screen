// Finds the words of a song by itself. Best first: timed lyrics, then timed lyrics fitted to a sped-up or slowed
// version, then lyrics without times, spread over the song by guess. Better none than those of another song.
const plain = s => (s || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/['’`]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const SPEED = /\b(super\s*)?(sped|speed|spedup)\s*-?\s*up\b|\bspedup\b|\bnightcore\b|\bslowed\b(\s*(down|(\+|n|and|&)?\s*reverb(ed)?))?|\bdaycore\b/gi;
const JUNK = /\b(official|prod(uced)?\.? ?by|prod\.|free (dl|download)|out now|bass boosted|lyrics?( video)?|full song|visuali[sz]er|music video|8d audio)\b.*$/i;
const FEAT = /\s+(feat\.?|ft\.?|featuring|w\/)\s+.*$/i;
const tidy = s => s.replace(/[([{【][^)\]}】]*[)\]}】]/g, ' ').replace(SPEED, ' ').replace(JUNK, ' ').replace(/\s+/g, ' ').replace(/^[\s\-–—|~]+|[\s\-–—|~]+$/g, '');
const names = s => (s || '').split(/\s*(?:,|&|;|\/|\bfeat\.?|\bft\.?|\bx\b|\band\b|\bwith\b)\s*/i).map(plain).filter(n => n.length > 1);

export function parseLrc(text, stretch = 1) {
  const out = [];
  for (const row of text.split('\n')) {
    const stamps = [...row.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)], words = row.replace(/\[[^\]]*\]/g, '').trim();
    for (const s of stamps) out.push({ t: (+s[1] * 60 + +s[2]) * 1000 * stretch, text: words });
  }
  return out.sort((a, b) => a.t - b.t);
}
/** Words without times: spread over the song, longer lines get more time. */
export function guess(text, ms) {
  const rows = text.split('\n').map(r => r.trim()).filter(r => r && !/^\[.*\]$/.test(r) && !/^paroles de la chanson/i.test(r));
  if (rows.length < 4 || !ms) return [];
  const from = Math.min(ms * .08, 15000), room = ms * .95 - from, all = rows.reduce((n, r) => n + r.length + 12, 0); let done = 0;
  const lines = rows.map(text => { const t = from + room * done / all; done += text.length + 12; return { t, text }; });
  lines.guessed = true; return lines;
}

export async function findLyrics(t, get) {
  const secs = t.ms / 1000, changed = !!t.title.match(SPEED), parts = tidy(t.title).split(/\s+[-–—|:~]+\s*|\s*[-–—|~]+\s+/).map(p => p.replace(FEAT, '').trim()).filter(Boolean);
  if (!parts.length) parts.push(t.title);
  const full = ` ${plain(t.title)} ${plain(t.artist)} ${plain(t.first)} `, wanted = parts.map(plain).filter(Boolean);
  const artistFits = x => names(x.artistName).some(n => full.includes(` ${n} `));
  const titleFits = x => { const n = plain(tidy(x.trackName || '').replace(FEAT, '')); return n && !names(x.artistName).includes(n) && wanted.some(p => p === n || (Math.min(p.length, n.length) / Math.max(p.length, n.length) >= .6 && (` ${p} `.includes(` ${n} `) || ` ${n} `.includes(` ${p} `)))); };
  const alone = x => wanted.includes(plain(x.trackName)) && plain(x.trackName).length >= 10;
  const far = x => Math.abs(x.duration - secs);

  const [a, b] = parts, asks = b ? [{ track_name: b, artist_name: a }, { track_name: a, artist_name: b }, { q: a + ' ' + b }, { q: t.first + ' ' + b }, { q: t.first + ' ' + a }]
    : [{ track_name: a, artist_name: t.first }, { q: a + ' ' + t.first }, { track_name: a }];
  const seen = new Map(); let failed = 0;
  const best = () => {
    const all = [...seen.values()], right = all.filter(x => artistFits(x) && titleFits(x)), timed = right.filter(x => x.syncedLyrics).sort((x, y) => far(x) - far(y));
    // Several people may have sent in the same song. The middle one is neither cut short nor doubled.
    const near = timed.filter(x => far(x) <= 3).map(x => parseLrc(x.syncedLyrics)).sort((x, y) => x.length - y.length);
    if (near.length) return near[near.length >> 1];
    const same = all.filter(x => x.syncedLyrics && alone(x) && far(x) <= 1.2).sort((x, y) => far(x) - far(y))[0];
    if (same) return parseLrc(same.syncedLyrics);
    return null;
  };
  for (let i = 0; i < asks.length; i += 2) {
    for (const r of await Promise.allSettled(asks.slice(i, i + 2).map(q => get('search', q)))) {
      if (r.status === 'rejected') failed++; else for (const x of r.value || []) seen.set(x.id, x);
    }
    const hit = best(); if (hit) return hit;
  }
  const right = [...seen.values()].filter(x => artistFits(x) && titleFits(x)), timed = right.filter(x => x.syncedLyrics).sort((x, y) => far(x) - far(y));
  if (changed && timed[0]) {
    // The usual length of the real song tells how much faster or slower this one is.
    const mid = timed.map(x => x.duration).sort((x, y) => x - y)[timed.length >> 1], song = timed.find(x => x.duration === mid), r = secs / mid;
    if (r > .55 && r < 1.8) return parseLrc(song.syncedLyrics, r);
  }
  if (timed[0] && far(timed[0]) <= 8) return parseLrc(timed[0].syncedLyrics);
  const text = right.find(x => x.plainLyrics)?.plainLyrics;
  if (text) return guess(text, t.ms);
  // A second free service. It has no times.
  for (const [who, what] of b ? [[a, b], [b, a]] : [[t.first, a]]) {
    const r = await fetch(`https://api.lyrics.ovh/v1/${encodeURIComponent(who)}/${encodeURIComponent(what)}`, { signal: AbortSignal.timeout(9000) }).catch(() => null);
    const j = r?.ok ? await r.json().catch(() => null) : null;
    if (j?.lyrics) { const g = guess(j.lyrics, t.ms); if (g.length) return g; }
  }
  if (failed === asks.length) throw new Error('lyrics');
  return [];
}
