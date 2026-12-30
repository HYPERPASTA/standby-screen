import { source, player, mode, choose, playSong, onSoundCloud, connected, connect, disconnect, finishSignIn, redirect, lyricsFor, native } from './music.js';
import { saved, find, remove } from './soundcloud.js';
const $ = s => document.querySelector(s), app = $('#app');
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const pref = (k, v) => v === undefined ? localStorage.getItem(k) : localStorage.setItem(k, v);

let toastTimer;
function toast(text, openSpotify) {
  const t = $('#toast'); t.textContent = text;
  if (openSpotify) { const a = el('a', '', 'Open Spotify'); a.href = 'spotify:'; t.append(a); }
  t.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), openSpotify ? 9000 : 4000);
}

// ---------- picture direction ----------
let turned = false;
function fit() {
  const w = innerWidth, h = innerHeight;
  // Settings stay upright, because typing sideways is no fun.
  const typing = document.activeElement?.tagName === 'INPUT';
  if (typing && app.dataset.screen === 'spotify') return;
  turned = h > w && app.dataset.screen !== 'settings';
  app.classList.toggle('turned', turned);
  app.style.setProperty('--w', (turned ? h : w) + 'px'); app.style.setProperty('--h', (turned ? w : h) + 'px');
  layLines();
}
addEventListener('resize', fit);

function show(screen) {
  if (app.dataset.screen === screen) return;
  document.activeElement?.blur();
  app.dataset.screen = screen; fit();
  if (screen === 'spotify') openSpotify();
  if (screen === 'settings') drawSettings();
  if (screen === 'home') { const r = $('#row'); r.scrollLeft = 0; }
  if (screen === 'lyrics') { lineIndex = -2; tick(); }
}

// ---------- swipes ----------
let start = null, swiped = 0;
app.addEventListener('pointerdown', e => {
  const s = app.dataset.screen;
  start = (s === 'clock' || s === 'lyrics' || e.target.closest('#handle')) ? { x: e.clientX, y: e.clientY, at: Date.now(), handle: !!e.target.closest('#handle') } : null;
  if (s === 'home') start = { x: e.clientX, y: e.clientY, at: Date.now(), home: true };
});
addEventListener('pointercancel', () => start = null);
addEventListener('pointerup', e => {
  if (!start) return;
  const sx = e.clientX - start.x, sy = e.clientY - start.y, g = start; start = null;
  const dx = turned ? sy : sx, dy = turned ? -sx : sy, s = app.dataset.screen;
  if (Date.now() - g.at > 900) return;
  if (dy < -35 && -dy > Math.abs(dx) && s !== 'home') { swiped = Date.now(); return show('home'); }
  if (dy > 45 && dy > Math.abs(dx)) { swiped = Date.now(); return show('clock'); }
  if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy)) {
    if (s === 'clock') face(1 - (+pref('face') || 0));
    if (s === 'lyrics') act(dx < 0 ? 'next' : 'prev');
  }
});
$('#handle').addEventListener('click', () => Date.now() - swiped > 400 && show(app.dataset.screen === 'home' ? 'clock' : 'home'));

// ---------- clock ----------
const TINTS = ['#ffb35c', '#ffffff', '#7fd4ff', '#8df0a8', '#ff8fa8', '#c9a7ff'];
function tint(c) { pref('tint', c); document.documentElement.style.setProperty('--tint', c); }
function face(n) { pref('face', n); $('#face-digits').hidden = n === 1; $('#face-dial').hidden = n !== 1; }
const ticks = Array.from({ length: 60 }, (_, i) => `<line y1="-94" y2="${i % 5 ? -91 : -84}" transform="rotate(${i * 6})" stroke-width="${i % 5 ? 1 : 2.6}" opacity="${i % 5 ? .4 : 1}"/>`).join('');
$('#dial').innerHTML = ticks + '<line id="hh" y1="6" y2="-48" stroke="#fff" stroke-width="7"/><line id="mh" y1="6" y2="-76" stroke="#fff" stroke-width="4.5"/><line id="sh" y1="14" y2="-82" stroke-width="1.6"/><circle r="4" fill="currentColor"/>';
let shownMinute = '', shownDay = '';
function clock() {
  const n = new Date(), m = n.getMinutes(), mins = n.getHours() * 60 + m;
  const turn = (id, deg) => $(id).setAttribute('transform', `rotate(${deg})`);
  turn('#hh', mins / 2); turn('#mh', m * 6 + n.getSeconds() / 10); turn('#sh', n.getSeconds() * 6);
  if (shownMinute === mins) return; shownMinute = mins;
  $('#time').textContent = n.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?[AP]M/i, '');
  $('#date').textContent = n.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
  app.classList.toggle('night', pref('night') !== 'off' && (mins >= 1350 || mins < 390));
  // Move the clock a little every minute so it cannot burn into the screen.
  $('.drift').style.transform = `translate(${Math.round(Math.sin(mins) * 12)}px,${Math.round(Math.cos(mins * 1.7) * 7)}px)`;
  if (shownDay === n.toDateString()) return; shownDay = n.toDateString();
  const box = $('#month'); box.replaceChildren(el('b', '', n.toLocaleDateString([], { month: 'long' })));
  for (let i = 0; i < 7; i++) box.append(el('span', 'wd', new Date(2024, 0, 1 + i).toLocaleDateString([], { weekday: 'narrow' })));
  const first = (new Date(n.getFullYear(), n.getMonth(), 1).getDay() + 6) % 7, days = new Date(n.getFullYear(), n.getMonth() + 1, 0).getDate();
  for (let i = 1; i <= days; i++) { const c = el('span', i === n.getDate() ? 'on' : '', i); if (i === 1) c.style.gridColumnStart = first + 1; box.append(c); }
}

// ---------- home row ----------
const letter = (c, color = '#fff') => `<text x="66" y="90" text-anchor="middle" font-size="68" font-weight="700" fill="${color}" stroke="none">${c.replace(/[<&]/g, '')}</text>`;
const ICONS = [
  ['Spotify', '#3ddc74', '<path d="M28 48q34-12 68 6M32 66q29-9 57 6M36 83q23-7 45 5" stroke="#04210e" stroke-width="8"/>', () => { choose(false); show('spotify'); }],
  ['SoundCloud', '#ff5a1f', '<path d="M44 88h46a14 14 0 000-28 22 22 0 00-42-5 17 17 0 00-4 33z" fill="#fff" stroke="none"/><path d="M28 70v18" stroke="#fff" stroke-width="6"/>', () => { choose(true); show('spotify'); }],
  ['Lyrics', '#ffb35c', '<path d="M34 42h64M34 62h48M34 82h30" stroke="#2c1700" stroke-width="9"/>', () => show('lyrics')],
  ['Clock', '#f4f4f4', '<circle cx="66" cy="66" r="36" stroke="#111" stroke-width="7"/><path d="M66 46v20l14 9" stroke="#111" stroke-width="7"/>', () => show('clock')],
  ['YouTube', '#e8372c', '<path d="M54 44v44l36-22z" fill="#fff" stroke="none"/>', 'youtube://'],
  ['Messages', '#42cf5c', '<path d="M34 40h64v42H60L44 96V82H34z" fill="#fff" stroke="#fff" stroke-width="5"/>', 'sms:'],
  ['WhatsApp', '#1f9d63', '<path d="M50 44q-8 10 6 26t28 14l6-10-13-8-6 5q-9-4-13-14l5-6-6-10z" fill="#fff" stroke="#fff" stroke-width="3"/>', 'whatsapp://'],
  ['Maps', '#4d9bf5', '<path d="M66 100Q38 70 38 56a28 28 0 0156 0q0 14-28 44z" fill="#fff" stroke="none"/><circle cx="66" cy="56" r="10" fill="#4d9bf5" stroke="none"/>', 'maps://'],
  ['Settings', '#4a4a4e', '<path d="M32 48h68M32 84h68" stroke="#fff" stroke-width="6"/><circle cx="54" cy="48" r="10" fill="#fff" stroke="none"/><circle cx="80" cy="84" r="10" fill="#fff" stroke="none"/>', () => show('settings')],
  ['Mail', '#3b8df0', '<path d="M34 44h64v44H34zM34 46l32 26 32-26" stroke="#fff" stroke-width="6"/>', 'message://'],
  ['Photos', '#f4f4f4', '<circle cx="54" cy="54" r="15" fill="#f5a524" stroke="none"/><circle cx="78" cy="54" r="15" fill="#e8554d" stroke="none"/><circle cx="54" cy="78" r="15" fill="#4cc26a" stroke="none"/><circle cx="78" cy="78" r="15" fill="#4d8ff0" stroke="none"/>', 'photos-redirect://'],
  ['Calendar', '#f4f4f4', '<path d="M36 38h60v14H36z" fill="#e8372c" stroke="none"/><path d="M36 38h60v58H36zM50 68h6M76 68h6M50 82h6M76 82h6" stroke="#222" stroke-width="5"/>', 'calshow:'],
  ['Notes', '#f7ce46', '<path d="M40 48h52M40 66h52M40 84h30" stroke="#3b2f00" stroke-width="6"/>', 'mobilenotes://'],
  ['Discord', '#5865f2', letter('D'), 'discord://'],
  ['Instagram', '#d6337c', '<rect x="38" y="38" width="56" height="56" rx="16" stroke="#fff" stroke-width="6"/><circle cx="66" cy="66" r="13" stroke="#fff" stroke-width="6"/>', 'instagram://'],
  ['TikTok', '#151515', letter('T'), 'tiktok://'],
  ['Snapchat', '#f5e52e', letter('S', '#111'), 'snapchat://'],
  ['Telegram', '#2ea3dd', '<path d="M36 66l60-26-12 54-20-14-10 12-2-20z" fill="#fff" stroke="none"/>', 'tg://'],
  ['App Store', '#2f7cf6', letter('A'), 'itms-apps://'],
];
const mine = () => { try { return JSON.parse(pref('apps')) || []; } catch { return []; } };
// Pages of ten, laid out sideways like on an iPad.
function drawHome() {
  const own = mine().map(a => [a.name, '#4a4a4e', letter([...a.name][0].toUpperCase()), a.link || 'shortcuts://run-shortcut?name=' + encodeURIComponent(a.name)]);
  const all = [...ICONS, ...own], row = $('#row'); row.replaceChildren(); $('#dots').replaceChildren();
  for (let i = 0; i < all.length; i += 10) {
    const page = el('div', 'page'); row.append(page); $('#dots').append(el('i', i ? '' : 'on'));
    for (const [name, color, art, go] of all.slice(i, i + 10)) {
      const b = el('button', 'appicon');
      b.innerHTML = `<svg viewBox="0 0 132 132" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="132" height="132" fill="${color}"/>${art}</svg>`;
      b.append(el('span', '', name)); b.onclick = () => typeof go === 'string' ? location.href = go : go(); page.append(b);
    }
  }
}
$('#row').addEventListener('scroll', () => { const r = $('#row'), n = Math.round(r.scrollLeft / r.clientWidth); [...$('#dots').children].forEach((d, i) => d.classList.toggle('on', i === n)); });
drawHome();

// ---------- spotify ----------
let listsFor = null, request = 0;
const mmss = ms => Math.floor(ms / 60000) + ':' + String(Math.floor(ms / 1000) % 60).padStart(2, '0');
function note(text, label, fn) { const n = el('div', 'note', text); if (label) { const b = el('button', '', label); b.onclick = fn; n.append(b); } return n; }
async function openSpotify() {
  const from = mode(); $('#q').placeholder = from === 'sc' ? 'Search SoundCloud, or paste a link' : 'Search songs';
  if (listsFor === from) return;
  $('#lists').replaceChildren(); $('#tracks').replaceChildren(note('Loading…'));
  try {
    const lists = await source().lists(); if (from !== mode()) return; listsFor = from;
    lists.forEach((l, i) => { const b = el('button', '', l.name); b.onclick = () => openList(l, b); $('#lists').append(b); if (!i) openList(l, b); });
  } catch (e) { $('#tracks').replaceChildren(note(e.message || 'No connection.', 'Try again', openSpotify)); }
}
async function openList(list, button) {
  for (const b of $('#lists').children) b.classList.toggle('on', b === button);
  await fill(() => source().tracks(list), list);
}
async function fill(load, list) {
  const mine = ++request, box = $('#tracks'); box.replaceChildren(note('Loading…')); box.scrollTop = 0;
  try {
    const songs = await load(); if (mine !== request) return;
    box.replaceChildren();
    if (mode() === 'demo') box.append(note('These songs are silent and only show how it looks.', 'Connect Spotify', () => show('settings')));
    if (!songs.length) box.append(note(mode() === 'sc' ? 'Search for a song above, open it, and tap Add. It is saved here.' : 'No songs here.'));
    for (const t of songs) {
      const b = el('button', 'track' + (now?.track.uri === t.uri ? ' on' : '')), img = el('img'), d = el('div'); b.dataset.uri = t.uri;
      img.alt = ''; img.loading = 'lazy'; if (t.thumb) img.src = t.thumb;
      d.append(el('b', '', t.title), el('span', '', t.artist)); b.append(img, d, el('time', '', t.ms ? mmss(t.ms) : ''));
      b.onclick = () => play(t, list, songs); box.append(b);
    }
  } catch (e) { if (mine === request) box.replaceChildren(note(e.message || 'No connection.', 'Try again', () => fill(load, list))); }
}
async function play(t, list, songs) {
  try {
    if (mode() === 'sc') toast('Loading from SoundCloud…');
    await playSong(t, list, songs); app.classList.toggle('sc', onSoundCloud());
    setNow({ track: t, playing: true, pos: 0 }); show('lyrics'); poll(1200);
  } catch (e) { toast(e.message, e.open); }
}
$('#search').onsubmit = e => {
  e.preventDefault(); const q = $('#q').value.trim(); $('#q').blur(); setTimeout(fit, 50); if (!q) return;
  if (mode() === 'sc') return addSong(q);
  for (const b of $('#lists').children) b.classList.remove('on');
  fill(() => source().search(q), null);
};
async function addSong(text) {
  try {
    const item = await find(text, native); if (!item) return;
    $('#q').value = ''; listsFor = null; await openSpotify(); toast(item.title + ' is added.');
  } catch (e) { toast(e.message || String(e)); }
}
addEventListener('scchange', () => onSoundCloud() && poll(0));
$('#q').addEventListener('blur', () => setTimeout(fit, 50));

// ---------- what is playing ----------
let now = null, nowAt = 0, lines = null, lineIndex = -2, pollTimer, pausedAt = 0;
const position = () => now ? Math.min(now.track.ms, now.pos + (now.playing ? Date.now() - nowAt : 0)) : 0;
function setNow(s) {
  const before = now, changed = s?.track.id !== before?.track.id;
  // Ignore tiny differences, so the lyrics do not twitch when Spotify reports a slightly old time.
  if (s && !changed && s.playing && before.playing && Math.abs(position() - s.pos) < 400) s.pos = position();
  now = s; nowAt = Date.now();
  if (s && !s.playing) pausedAt ||= Date.now(); else pausedAt = 0;
  $('#ppath').setAttribute('d', s?.playing ? 'M6 4h4.2v16H6zM13.8 4H18v16h-4.2z' : 'M7 4v16l13-8z');
  if (changed) {
    const t = s?.track; $('#title').textContent = t?.title || 'Nothing playing'; $('#artist').textContent = t?.artist || '';
    $('#cover').style.visibility = t?.art ? '' : 'hidden'; if (t?.art) $('#cover').src = t.art;
    $('#wash').style.backgroundImage = t?.thumb ? `url("${t.thumb}")` : '';
    for (const b of document.querySelectorAll('.track')) b.classList.toggle('on', b.dataset.uri === t?.uri);
    lines = null; lineIndex = -2; $('#fall').replaceChildren(); if (t) loadLyrics(t);
  }
  // Music starts while the clock is up: turn to the lyrics by itself.
  if (s?.playing && (!before?.playing || changed) && app.dataset.screen === 'clock') show('lyrics');
  tick();
}
async function loadLyrics(t) {
  let got; try { got = await lyricsFor(t); } catch { got = 'error'; }
  if (now?.track.id !== t.id) return;
  lines = got; lineIndex = -2; tick();
  if (got.guessed) $('#artist').textContent = t.artist + ' · lyrics timed by guess';
  if (got === 'error') setTimeout(() => now?.track.id === t.id && lines === 'error' && loadLyrics(t), 45000);
}
function poll(delay) { clearTimeout(pollTimer); pollTimer = setTimeout(update, delay); }
async function update() {
  if (document.hidden) return;
  let wait = 3500;
  const asked = Date.now();
  try {
    const s = await player().state();
    if (s?.playing) { s.pos += (Date.now() - asked) / 2; wait = Math.min(wait, Math.max(700, s.track.ms - s.pos + 400)); } else wait = 6000;
    setNow(s);
  } catch { wait = 10000; }
  if (pausedAt && Date.now() - pausedAt > 60000 && app.dataset.screen === 'lyrics') show('clock');
  poll(wait);
}
async function act(a) {
  if (!now) return show('spotify');
  try {
    if (a === 'toggle') { const was = now.playing; await player().toggle(was); setNow({ ...now, pos: position(), playing: !was }); }
    else await player()[a]();
    poll(a === 'toggle' ? 1200 : connected() ? 500 : 0);
  } catch (e) { toast(e.message, e.status === 404); }
}
$('#controls').onclick = e => { const b = e.target.closest('button'); if (b) act(b.dataset.act); };

// ---------- falling lyrics ----------
// A line comes in from the right side at the top; the older ones drop down, get smaller and fade.
const SLOTS = [{ s: 1, o: 1 }, { s: .72, o: .5 }, { s: .58, o: .32 }, { s: .5, o: .2 }, { s: .46, o: .1 }];
function layLines() {
  let y = parseFloat(getComputedStyle(app).getPropertyValue('--h')) * .13;
  [...$('#fall').children].filter(l => !l.dataset.out).reverse().forEach((l, i) => {
    const slot = SLOTS[Math.min(i, SLOTS.length - 1)];
    l.style.transform = `translate(0,${y}px) scale(${slot.s})`; l.style.opacity = i < SLOTS.length ? slot.o : 0;
    y += l.offsetHeight * slot.s + (i ? 9 : 16);
    if (i >= SLOTS.length) { l.dataset.out = 1; setTimeout(() => l.remove(), 900); }
  });
}
function drop(text, msg) {
  const l = el('div', 'line' + (msg ? ' msg' : ''), text); l.style.opacity = 0;
  l.style.transform = `translate(75%,${parseFloat(getComputedStyle(app).getPropertyValue('--h')) * .13}px)`;
  $('#fall').append(l); l.offsetWidth; layLines();
}
function tick() {
  if (app.dataset.screen !== 'lyrics') return;
  const p = position(); $('#bar i').style.transform = `scaleX(${now?.track.ms ? p / now.track.ms : 0})`;
  const say = t => { if (lineIndex !== t) { lineIndex = t; $('#fall').replaceChildren(); drop(t, true); } };
  if (!now) return say('Flick up and choose a song.');
  if (lines === null) return;
  if (lines === 'error') return say('Lyrics could not be loaded. Trying again soon.');
  if (now.track.preview) return say('SoundCloud only gives a short preview of this song.');
  if (!lines.length) return say('Nobody has written down the lyrics of this song yet.');
  let i = -1; while (i + 1 < lines.length && lines[i + 1].t <= p + 250) i++;
  if (i === lineIndex) return;
  const step = i === lineIndex + 1 && lineIndex >= -1; lineIndex = i;
  if (step) { drop(lines[i].text || '♪'); return; }
  $('#fall').replaceChildren(); // the song was skipped forward or back
  for (let k = Math.max(0, i - 3); k <= i; k++) drop(lines[k].text || '♪');
}

// ---------- settings ----------
function drawSettings() {
  const on = connected(); drawApps(); drawSaved();
  $('#spstate').textContent = on ? 'Connected.' : 'Not connected. You need Spotify Premium.';
  $('#connectbox').hidden = on; $('#disconnect').hidden = !on;
  $('#redir').textContent = redirect(); $('#cid').value = pref('sp_client') || ''; $('#night').checked = pref('night') !== 'off';
  $('#tints').replaceChildren(...TINTS.map((c, i) => { const b = el('button', c === (pref('tint') || TINTS[0]) ? 'on' : ''); b.style.setProperty('--c', c);
    b.setAttribute('aria-label', 'Colour ' + (i + 1)); b.onclick = () => { tint(c); drawSettings(); }; return b; }));
}
function drawSaved() {
  $('#scsaved').replaceChildren(...saved().map(s => { const d = el('div', 'own', s.title), b = el('button', '', 'Remove');
    b.onclick = () => { remove(s.url); listsFor = null; drawSaved(); }; d.append(b); return d; }));
}
function drawApps() {
  $('#myapps').replaceChildren(...mine().map((a, i) => { const d = el('div', 'own', a.name), b = el('button', '', 'Remove');
    b.onclick = () => { pref('apps', JSON.stringify(mine().filter((_, k) => k !== i))); drawApps(); drawHome(); }; d.append(b); return d; }));
}
$('#addapp').onsubmit = e => {
  e.preventDefault(); const name = $('#aname').value.trim(), link = $('#alink').value.trim();
  if (!name) return toast('Type a name first.');
  if (link && (!/^[a-z][a-z0-9+.-]*:/i.test(link) || /^(javascript|data):/i.test(link))) return toast('The link must look like name://');
  pref('apps', JSON.stringify([...mine(), { name, link }])); e.target.reset(); document.activeElement?.blur(); drawApps(); drawHome(); toast(name + ' is on the home screen.');
};
$('#done').onclick = () => show('clock');
$('#copy').onclick = () => navigator.clipboard.writeText(redirect()).then(() => toast('Copied.'), () => toast('Hold the address to copy it.'));
$('#connect').onclick = () => { const id = $('#cid').value.trim(); /^[0-9a-f]{32}$/i.test(id) ? connect(id).then(() => { if (native) { toast('Spotify is connected.'); drawSettings(); poll(0); } }, e => toast(String(e.message || e))) : toast('A Client ID has 32 letters and numbers.'); };
$('#disconnect').onclick = () => { disconnect(); listsFor = null; setNow(null); drawSettings(); };
$('#night').onchange = e => { pref('night', e.target.checked ? 'on' : 'off'); shownMinute = ''; clock(); };

// ---------- keep the screen on ----------
let lock = null;
async function awake() {
  if (native) { $('#awake').textContent = 'The screen stays on while this is open.'; return; }
  if (document.hidden || (lock && !lock.released)) return;
  try { lock = await navigator.wakeLock.request('screen'); $('#awake').textContent = 'The screen stays on while this is open.'; }
  catch { $('#awake').textContent = 'The screen could not be kept on. Set Auto-Lock to Never, or update iOS to 18.4 or newer.'; }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) { awake(); shownMinute = ''; clock(); poll(0); } });
addEventListener('pointerup', awake);

tint(pref('tint') || TINTS[0]); face(+pref('face') || 0); fit(); clock(); awake();
setInterval(clock, 1000); setInterval(tick, 120);
$('#title').textContent = 'Nothing playing'; $('#cover').style.visibility = 'hidden';
finishSignIn().then(m => { if (m) { toast(m); if (connected()) show('spotify'); else show('settings'); } poll(0); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
