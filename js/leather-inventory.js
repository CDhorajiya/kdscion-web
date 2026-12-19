/**
 * ============================================================
 *  leather-inventory.js  —  Leather hide stock: data + analytics
 * ============================================================
 *
 *  Path the admin works in:  Leather › Tannery › Article › Colour
 *
 *  Firebase RTDB, one tree at  inventory/leather :
 *
 *    tanneries/{id} : { name, country, leadWeeks, createdAt, archived? }
 *    articles/{id}  : { tannery, name, spec, createdAt, archived? }
 *    colours/{id}   : { article, name, hex, packed, opened, received, seq,
 *                       createdAt, archived? }
 *    events/{id}    : { colour, type, qty, at, hide?, note?, void? }
 *                     type  open     qty −1, hide = serial for that colour
 *                           receive  qty +n (packed hides arriving)
 *                           adjust   qty ±n (stock count correction)
 *                     void  set on an `open` that was undone (time it was undone)
 *    reports/{YYYY-MM} : frozen month summary (names copied in, so a later
 *                        rename never rewrites history)
 *
 *  `packed` lives on the colour and only ever changes inside a transaction,
 *  so two admins opening the last hide at the same moment cannot both succeed.
 *  The events ledger is append-only; every number on the dashboard can be
 *  recomputed from it.
 *
 *  Needs this entry in the RTDB rules (next to fabricSettings):
 *      "inventory": { ".read": true, ".write": true }
 *  Until it exists the store runs on this device only (localStorage) and
 *  reports mode 'local'; the first time Firebase accepts writes and the remote
 *  tree is empty, the local tree is uploaded so nothing entered is lost.
 */

import { FIREBASE_CONFIG } from './firebase-config.js';

const ROOT      = globalThis.KD_INVENTORY_ROOT || 'inventory/leather';
const LOCAL_KEY = 'kd_inventory_leather';
export const UNDO_WINDOW_MS = 15 * 60 * 1000;   // an opening can be undone for 15 minutes
const DAY  = 86400000;
const WEEK = 7 * DAY;

// ── Ids ──────────────────────────────────────────────────────────────────────
// Sortable by time, unique enough across a handful of admins.
export function newId(prefix = '') {
  return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

const empty = () => ({ tanneries: {}, articles: {}, colours: {}, events: {}, reports: {} });
const norm  = (t) => Object.assign(empty(), t || {});

// ══════════════════════════════════════════════════════════════════════════════
//  Store — Firebase when allowed, this device otherwise
// ══════════════════════════════════════════════════════════════════════════════

let fb = null;          // { db, mod }
let mode = 'connecting'; // 'firebase' | 'local' | 'connecting'
let tree = empty();
const listeners = new Set();

function emit() { listeners.forEach(cb => cb(tree, mode)); }
function saveLocal() { try { localStorage.setItem(LOCAL_KEY, JSON.stringify(tree)); } catch {} }
function loadLocal() { try { return norm(JSON.parse(localStorage.getItem(LOCAL_KEY) || 'null')); } catch { return empty(); } }

async function connect() {
  const [{ initializeApp, getApps, getApp }, mod] = await Promise.all([
    import('https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js'),
    import('https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js'),
  ]);
  // The default app, shared with the House sign-in (js/admin-auth.js): the
  // database rules only accept inventory writes from the signed-in House account.
  const app = getApps().length ? getApp() : initializeApp(FIREBASE_CONFIG);
  return { db: mod.getDatabase(app), mod };
}

let started = null;
export function startInventory() {
  if (started) return started;
  tree = loadLocal();
  started = (async () => {
    try {
      fb = await connect();
      const ref = fb.mod.ref(fb.db, ROOT);
      const first = await fb.mod.get(ref);              // throws on permission denied
      const local = loadLocal();
      if (!first.exists() && Object.keys(local.colours).length) {
        await fb.mod.set(ref, local);                   // carry device-only data up
      }
      mode = 'firebase';
      tree = first.exists() ? norm(first.val()) : local;
      fb.mod.onValue(ref, snap => { tree = norm(snap.val()); saveLocal(); emit(); },
        err => { console.warn('[inventory] live sync stopped:', err); mode = 'local'; emit(); });
    } catch (err) {
      console.warn('[inventory] Firebase unavailable, using this device only:', err?.message || err);
      fb = null; mode = 'local'; emit();
    }
  })();
  return started;
}

export function subscribeInventory(cb) {
  listeners.add(cb);
  startInventory();
  cb(tree, mode);
  return () => listeners.delete(cb);
}
export const getInventory = () => tree;
export const getMode = () => mode;

// Multi-path update, paths relative to ROOT ('colours/x/name': 'Cognac').
async function write(paths) {
  if (mode === 'firebase') return fb.mod.update(fb.mod.ref(fb.db, ROOT), paths);
  for (const [p, v] of Object.entries(paths)) {
    const keys = p.split('/'); let o = tree;
    keys.slice(0, -1).forEach(k => { o = o[k] = o[k] || {}; });
    if (v === null) delete o[keys.at(-1)]; else o[keys.at(-1)] = v;
  }
  saveLocal(); emit();
}

// Atomic read-modify-write of one colour. fn returns the new node or undefined to abort.
async function transactColour(id, fn) {
  if (mode === 'firebase') {
    const r = await fb.mod.runTransaction(fb.mod.ref(fb.db, `${ROOT}/colours/${id}`), cur => (cur ? fn({ ...cur }) : cur));
    return r.committed ? r.snapshot.val() : null;
  }
  const cur = tree.colours[id]; if (!cur) return null;
  const next = fn({ ...cur }); if (!next) return null;
  tree.colours[id] = next; saveLocal(); emit();
  return next;
}

// ══════════════════════════════════════════════════════════════════════════════
//  Catalogue — tanneries, articles, colours
// ══════════════════════════════════════════════════════════════════════════════

const clean = (s, n = 80) => String(s || '').trim().replace(/\s+/g, ' ').slice(0, n);

export async function addTannery({ name, country = '', leadWeeks = 6 }) {
  const id = newId('t');
  await write({ [`tanneries/${id}`]: { name: clean(name), country: clean(country, 60), leadWeeks: +leadWeeks || 6, createdAt: Date.now() } });
  return id;
}
export async function addArticle({ tannery, name, spec = '' }) {
  const id = newId('a');
  await write({ [`articles/${id}`]: { tannery, name: clean(name), spec: clean(spec, 120), createdAt: Date.now() } });
  return id;
}
export async function addColour({ article, name, hex = '#8a5a3a', packed = 0 }) {
  const id = newId('c'), at = Date.now(), n = Math.max(0, Math.floor(+packed || 0));
  const paths = { [`colours/${id}`]: { article, name: clean(name), hex, packed: n, opened: 0, received: n, seq: 0, createdAt: at } };
  if (n) paths[`events/${newId('e')}`] = { colour: id, type: 'receive', qty: n, at, note: 'Opening stock' };
  await write(paths);
  return id;
}

/** Rename / retune any node. kind: 'tanneries' | 'articles' | 'colours'. Never touches stock. */
export async function editNode(kind, id, fields) {
  const allowed = { tanneries: ['name', 'country', 'leadWeeks'], articles: ['name', 'spec'], colours: ['name', 'hex'] }[kind];
  const paths = {};
  for (const k of allowed) if (k in fields) paths[`${kind}/${id}/${k}`] = k === 'leadWeeks' ? (+fields[k] || 6) : (k === 'hex' ? fields[k] : clean(fields[k], k === 'spec' ? 120 : 80));
  await write(paths);
}

/** Archive hides a node from the lists but keeps its history; delete only when it has none. */
export async function archiveNode(kind, id, archived = true) {
  await write({ [`${kind}/${id}/archived`]: archived ? Date.now() : null });
}
export function canDelete(t, kind, id) {
  if (kind === 'colours') return !Object.values(t.events).some(e => e.colour === id);
  if (kind === 'articles') return !Object.values(t.colours).some(c => c.article === id);
  return !Object.values(t.articles).some(a => a.tannery === id);
}
export async function deleteNode(kind, id) {
  if (!canDelete(tree, kind, id)) throw new Error('Has history — archive it instead.');
  await write({ [`${kind}/${id}`]: null });
}

// ══════════════════════════════════════════════════════════════════════════════
//  Stock movements
// ══════════════════════════════════════════════════════════════════════════════

/** Opens one packed hide. Resolves to { hide, packed } or throws if none are packed. */
export async function openHide(colourId, note = '') {
  const next = await transactColour(colourId, c => {
    if ((c.packed || 0) < 1) return undefined;
    return { ...c, packed: c.packed - 1, opened: (c.opened || 0) + 1, seq: (c.seq || 0) + 1 };
  });
  if (!next) throw new Error('No packed hide left for this colour.');
  await write({ [`events/${newId('e')}`]: { colour: colourId, type: 'open', qty: -1, hide: next.seq, at: Date.now(), note: clean(note, 140) } });
  return { hide: next.seq, packed: next.packed };
}

export async function receiveHides(colourId, qty, note = '') {
  const n = Math.floor(+qty);
  if (!(n >= 1 && n <= 999)) throw new Error('Enter between 1 and 999 hides.');
  const next = await transactColour(colourId, c => ({ ...c, packed: (c.packed || 0) + n, received: (c.received || 0) + n }));
  if (!next) throw new Error('Colour not found.');
  await write({ [`events/${newId('e')}`]: { colour: colourId, type: 'receive', qty: n, at: Date.now(), note: clean(note, 140) } });
  return next.packed;
}

/** Stock count: sets packed to what is physically on the shelf and logs the difference. */
export async function countStock(colourId, counted, note = '') {
  const n = Math.floor(+counted);
  if (!(n >= 0 && n <= 9999)) throw new Error('Enter the packed hides counted (0 or more).');
  let delta = 0;
  const next = await transactColour(colourId, c => { delta = n - (c.packed || 0); return delta ? { ...c, packed: n } : undefined; });
  if (!next) return 0;
  await write({ [`events/${newId('e')}`]: { colour: colourId, type: 'adjust', qty: delta, at: Date.now(), note: clean(note, 140) || 'Stock count' } });
  return delta;
}

/** The newest opening of a colour, if it can still be undone. */
export function undoableOpen(t, colourId, now = Date.now()) {
  const last = Object.entries(t.events)
    .filter(([, e]) => e.colour === colourId && e.type === 'open')
    .sort((a, b) => b[1].at - a[1].at)[0];
  if (!last || last[1].void || now - last[1].at > UNDO_WINDOW_MS) return null;
  return { id: last[0], ...last[1] };
}

export async function undoOpen(colourId) {
  const ev = undoableOpen(tree, colourId);
  if (!ev) throw new Error('Nothing to undo — openings can be undone for 15 minutes.');
  const next = await transactColour(colourId, c => ({ ...c, packed: (c.packed || 0) + 1, opened: Math.max(0, (c.opened || 0) - 1) }));
  if (!next) throw new Error('Colour not found.');
  await write({ [`events/${ev.id}/void`]: Date.now() });
}

// ══════════════════════════════════════════════════════════════════════════════
//  Analytics — pure functions over a tree (no I/O)
// ══════════════════════════════════════════════════════════════════════════════

const liveOpen = e => e.type === 'open' && !e.void;
export const delta = e => (e.type === 'open' ? (e.void ? 0 : -1) : (e.qty || 0));

/** Monday 00:00 local of the week containing t. */
export function weekStart(t) {
  const d = new Date(t); d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

export function colourEvents(t, colourId) {
  return Object.entries(t.events).filter(([, e]) => e.colour === colourId)
    .map(([id, e]) => ({ id, ...e })).sort((a, b) => b.at - a.at);
}

/**
 * pace(t, colourId) — how fast hides of one colour are being opened.
 *   weeks    : last 12 calendar weeks, oldest first: [{ start, count }]
 *   thisWeek : hides opened since Monday
 *   avg4 / avg12 : hides per week over the trailing 28 / 84 days
 *   lifetime : hides per week since the first opening
 *   perWeek  : the pace used for forecasting (avg4, else avg12, else lifetime)
 *   coverWeeks, runOut : how long the packed hides last at that pace
 */
export function pace(t, colourId, now = Date.now()) {
  const opens = Object.values(t.events).filter(e => e.colour === colourId && liveOpen(e)).map(e => e.at);
  const ws = weekStart(now);
  const weeks = Array.from({ length: 12 }, (_, i) => {
    const s = new Date(ws); s.setDate(s.getDate() - 7 * (11 - i));
    const start = s.getTime(), end = new Date(start).setDate(new Date(start).getDate() + 7);
    return { start, count: opens.filter(a => a >= start && a < end).length };
  });
  const since = d => opens.filter(a => a > now - d * DAY).length;
  const avg4 = since(28) / 4, avg12 = since(84) / 12;
  const first = opens.length ? Math.min(...opens) : null;
  const lifetime = first ? opens.length / Math.max(1, (now - first) / WEEK) : 0;
  const perWeek = avg4 || avg12 || lifetime;
  const packed = t.colours[colourId]?.packed || 0;
  const coverWeeks = perWeek ? packed / perWeek : null;
  return {
    weeks, thisWeek: weeks[11].count, avg4, avg12, lifetime, perWeek, total: opens.length,
    lastOpened: opens.length ? Math.max(...opens) : null,
    coverWeeks, runOut: coverWeeks != null ? now + coverWeeks * WEEK : null,
  };
}

/** Full path names for a colour. */
export function pathOf(t, colourId) {
  const c = t.colours[colourId] || {}, a = t.articles[c.article] || {}, tn = t.tanneries[a.tannery] || {};
  return { colour: c, article: a, tannery: tn, articleId: c.article, tanneryId: a.tannery };
}

/** Colours at or below the warning line (one packed hide or none). Archived ones are ignored. */
export function lowStock(t, threshold = 1) {
  return Object.entries(t.colours)
    .filter(([id, c]) => !c.archived && (c.packed || 0) <= threshold && !isArchivedUp(t, id))
    .map(([id, c]) => ({ id, packed: c.packed || 0, ...pathOf(t, id) }))
    .sort((a, b) => a.packed - b.packed);
}
function isArchivedUp(t, colourId) {
  const { article, tannery } = pathOf(t, colourId);
  return !!(article.archived || tannery.archived);
}

// ── Monthly summary ──────────────────────────────────────────────────────────

export const monthKey = t => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
export const monthBounds = key => { const [y, m] = key.split('-').map(Number); return [new Date(y, m - 1, 1).getTime(), new Date(y, m, 1).getTime()]; };
export const monthLabel = key => { const [y, m] = key.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }); };

/**
 * buildMonthReport(t, 'YYYY-MM') — hides opened and received per colour in that
 * month, with the packed stock at the month's close (current stock minus every
 * movement made after the month ended, so it is exact even if built late).
 */
export function buildMonthReport(t, key, now = Date.now()) {
  const [from, to] = monthBounds(key);
  const rows = {};
  let totalOpened = 0, totalReceived = 0;
  for (const [id, c] of Object.entries(t.colours)) {
    const evs = Object.values(t.events).filter(e => e.colour === id);
    const inMonth = evs.filter(e => e.at >= from && e.at < to);
    const opened = inMonth.filter(liveOpen).length;
    const received = inMonth.filter(e => e.type === 'receive').reduce((s, e) => s + e.qty, 0);
    const after = evs.filter(e => e.at >= to).reduce((s, e) => s + delta(e), 0);
    const closing = (c.packed || 0) - after;
    if (!opened && !received && c.createdAt >= to) continue;    // didn't exist yet
    if (!opened && !received && c.archived && c.archived < from) continue;
    const p = pathOf(t, id);
    rows[id] = { tannery: p.tannery.name || '—', article: p.article.name || '—', colour: c.name, hex: c.hex || '#999',
                 opened, received, closing };
    totalOpened += opened; totalReceived += received;
  }
  return { month: key, generatedAt: now, totalOpened, totalReceived, rows };
}

/**
 * Months that have ended but have no frozen report yet, from the month of the
 * first recorded movement up to last month. On the 1st of a month this is
 * exactly the month that just closed.
 */
export function missingReports(t, now = Date.now()) {
  const ats = Object.values(t.events).map(e => e.at);
  if (!ats.length) return [];
  const out = [], cur = monthKey(now);
  const d = new Date(Math.min(...ats)); d.setDate(1); d.setHours(0, 0, 0, 0);
  while (monthKey(d) < cur) {
    const k = monthKey(d);
    if (!t.reports[k]) out.push(k);
    d.setMonth(d.getMonth() + 1);
  }
  return out;
}

/** Freezes every month that has closed. Returns the keys written. */
export async function closeMonths(now = Date.now()) {
  const keys = missingReports(tree, now);
  if (!keys.length) return [];
  const paths = {};
  keys.forEach(k => { paths[`reports/${k}`] = buildMonthReport(tree, k, now); });
  await write(paths);
  return keys;
}
