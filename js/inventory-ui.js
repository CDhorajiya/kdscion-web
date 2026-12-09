/**
 * ============================================================
 *  inventory-ui.js  —  Inventory tab of the Workshop Dashboard
 * ============================================================
 *  Leather › Tannery › Article › Colour, with:
 *    · packed hides per colour (drawn as hides, not just a number)
 *    · Open new hide → confirm (undo for 15 minutes)
 *    · Receive hides · Stock count
 *    · pace: hides opened per week, 12-week chart, stock cover, reorder hint
 *    · monthly summaries, frozen on the first day of each new month
 *    · warnings when the dashboard opens: last packed hide / none left
 *  Threads, metal accessories and fabric are shown as coming next.
 *
 *  Data and maths live in js/leather-inventory.js. This file is the view only.
 *  Expects <div id="inventory-panel"> inside #pane-inventory, and the
 *  dashboard's global switchTab().
 */
import * as inv from './leather-inventory.js';

const panel = document.getElementById('inventory-panel');
const SEL_KEY = 'kd_inv_sel';
const SEEN_REPORT_KEY = 'kd_inv_report_seen';

let T = inv.getInventory();
let mode = 'connecting';
let sel = JSON.parse(sessionStorage.getItem(SEL_KEY) || '{}');
let ui = { form: null, flash: null, month: null };
let pending = false;
let lastFocusKey = null;
let prevPacked = null;   // colourId → packed, to notice a colour dropping to its last hide live

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt1 = n => (Math.round(n * 10) / 10).toLocaleString('en-GB', { maximumFractionDigits: 1 });
const dShort = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const dLong = t => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const live = obj => Object.entries(obj).filter(([, v]) => !v.archived);
const byName = (a, b) => a[1].name.localeCompare(b[1].name);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const saveSel = () => sessionStorage.setItem(SEL_KEY, JSON.stringify(sel));

// Stylised hide silhouette, 24×24.
const HIDE = 'M12 2C13.5 2 14.5 3 15 4L17.5 3.2C18 4.5 17.5 5.5 17 6C18.5 7.5 19 9 19 11L21.5 11.5C21 13 20 13.5 19 13.8C19 16 18 18 16.5 19L17.5 21.5C16 21.8 15 21 14.5 20.3C13 20.8 11 20.8 9.5 20.3C9 21 8 21.8 6.5 21.5L7.5 19C6 18 5 16 5 13.8C4 13.5 3 13 2.5 11.5L5 11C5 9 5.5 7.5 7 6C6.5 5.5 6 4.5 6.5 3.2L9 4C9.5 3 10.5 2 12 2Z';
const hideSvg = (fill, cls = '') => `<svg class="inv-hide ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${HIDE}" fill="${fill}"/></svg>`;

function packedUnder(kind, id) {
  const cols = live(T.colours).filter(([cid, c]) =>
    kind === 'tannery' ? T.articles[c.article]?.tannery === id && !T.articles[c.article]?.archived : c.article === id);
  return { packed: cols.reduce((s, [, c]) => s + (c.packed || 0), 0), low: cols.filter(([, c]) => (c.packed || 0) <= 1).length, n: cols.length };
}
const status = p => p === 0 ? { key: 'out', label: 'None packed' } : p === 1 ? { key: 'last', label: 'Last hide' } : null;

// ══════════════════════════════════════════════════════════════════════════════
//  Styles
// ══════════════════════════════════════════════════════════════════════════════
const css = document.createElement('style');
css.textContent = `
.inv{--ink:#111;--muted:#4d4840;--line:#e6e2da;--hair:#efebe4;--gold:#7a5a12;--gold-soft:#d8c9a3;--ivory:#fbf9f4;--warn:#8a6100;--crit:#8a1a1a;
  font-family:"Times New Roman",serif;color:var(--ink);display:flex;flex-direction:column;gap:2rem}
.inv button{font-family:inherit;cursor:pointer}
.inv-hide{width:2.4rem;height:2.4rem;flex:none}
.inv-confirm .inv-hide{width:4rem;height:4rem}
.inv-card{background:#fff;border:1px solid #e0e0e0;border-radius:3px;padding:2rem 2.4rem}
.inv-eyebrow{font-size:var(--ds-sm);letter-spacing:4px;text-transform:uppercase;color:var(--muted);margin:0}
.inv-h{font-size:var(--ds-base);letter-spacing:5px;text-transform:uppercase;font-weight:400;margin:0}

/* top row */
.inv-top{display:flex;align-items:center;justify-content:space-between;gap:1.6rem;flex-wrap:wrap}
.inv-mats{display:flex;gap:0;border:1px solid #d8d4cc;border-radius:2px;overflow:hidden;background:#fff}
.inv-mat{font-size:var(--ds-sm);letter-spacing:3px;text-transform:uppercase;padding:0.8rem 1.6rem;border:0;background:none;color:#5e5850;border-right:1px solid #e8e4dc}
.inv-mat:last-child{border-right:0}
.inv-mat.on{background:#111;color:#fff}
.inv-mat[disabled]{cursor:default}
.inv-mat small{display:block;font-size:var(--ds-sm);letter-spacing:2px;color:#6e675c;text-transform:none;font-style:italic}
.inv-sync{display:flex;align-items:center;gap:0.7rem;font-size:var(--ds-sm);letter-spacing:2px;text-transform:uppercase;color:#1a4a1a}
.inv-sync i{width:8px;height:8px;border-radius:50%;background:#2a8a2a}
.inv-sync.local{color:var(--warn)} .inv-sync.local i{background:#c99a2e}
.inv-sync.connecting{color:#5e5850} .inv-sync.connecting i{background:#ccc}
.inv-note{background:var(--ivory);border:1px solid var(--gold-soft);border-radius:3px;padding:1.2rem 1.6rem;font-size:var(--ds-base);line-height:1.7;color:#2e2a25}
.inv-note code{font-family:"Courier New",monospace;background:#f3ecdc;padding:0.1rem 0.4rem;border-radius:2px}

/* stats */
.inv-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:1.4rem}
.inv-stat{background:#fff;border:1px solid #e0e0e0;border-radius:3px;padding:1.4rem 1.8rem}
.inv-stat b{display:block;font-family:"Courier New",monospace;font-size:var(--ds-xxl);font-weight:700;line-height:1.1}
.inv-stat span{font-size:var(--ds-sm);letter-spacing:3px;text-transform:uppercase;color:var(--muted)}
.inv-stat.alert b{color:var(--crit)}

/* attention strip */
.inv-attn{display:flex;flex-wrap:wrap;gap:0.8rem;align-items:center}
.inv-chip{display:inline-flex;align-items:center;gap:0.7rem;border:1px solid var(--line);background:#fff;border-radius:20px;padding:0.5rem 1.2rem 0.5rem 0.6rem;font-size:var(--ds-sm);color:var(--ink)}
.inv-chip:hover{border-color:var(--gold)}
.inv-chip .inv-hide{width:2rem;height:2rem}
.inv-chip em{font-style:normal;letter-spacing:2px;text-transform:uppercase;font-size:var(--ds-sm)}
.inv-chip.last em{color:var(--warn)} .inv-chip.out em{color:var(--crit)}

/* breadcrumb */
.inv-crumbs{display:flex;flex-wrap:wrap;align-items:center;gap:0.6rem;font-size:var(--ds-sm);letter-spacing:3px;text-transform:uppercase}
.inv-crumbs button{background:none;border:0;padding:0.2rem 0;color:var(--muted);letter-spacing:3px;text-transform:uppercase;font-size:var(--ds-sm)}
.inv-crumbs button:hover{color:var(--ink)}
.inv-crumbs b{font-weight:400;color:var(--ink)}
.inv-crumbs span{color:var(--gold-soft)}

/* column browser */
.inv-browser{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));border:1px solid #e0e0e0;border-radius:3px;background:#fff;overflow:hidden}
.inv-col{border-right:1px solid var(--hair);display:flex;flex-direction:column;min-height:30rem;max-height:46rem}
.inv-col:last-child{border-right:0}
.inv-col-h{display:flex;justify-content:space-between;align-items:baseline;padding:1.3rem 1.6rem 1rem;border-bottom:1px solid var(--hair)}
.inv-col-h .inv-eyebrow{color:var(--ink)}
.inv-col-h small{font-family:"Courier New",monospace;font-size:var(--ds-sm);color:#5e5850}
.inv-list{flex:1;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:var(--gold-soft) transparent}
.inv-list::-webkit-scrollbar{width:6px}.inv-list::-webkit-scrollbar-thumb{background:var(--gold-soft);border-radius:6px}
.inv-item{display:flex;align-items:center;gap:1rem;width:100%;text-align:left;background:none;border:0;border-left:2px solid transparent;
  border-bottom:1px solid #f6f3ee;padding:1.1rem 1.4rem 1.1rem 1.4rem;transition:background .15s}
.inv-item:hover{background:#fbf9f5}
.inv-item.on{background:var(--ivory);border-left-color:var(--gold)}
.inv-item-main{flex:1;min-width:0}
.inv-item-name{display:block;font-size:var(--ds-md);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.inv-item-sub{display:block;font-size:var(--ds-base);color:#5e5850;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.inv-item-n{font-family:"Courier New",monospace;font-size:var(--ds-base);color:var(--ink);text-align:right;white-space:nowrap}
.inv-item-n small{display:block;font-family:"Times New Roman",serif;font-size:var(--ds-sm);letter-spacing:1.5px;text-transform:uppercase;color:#5e5850}
.inv-dot{width:2.2rem;height:2.2rem;border-radius:50%;flex:none;border:1px solid rgba(0,0,0,.15);box-shadow:inset 0 -3px 6px rgba(0,0,0,.18)}
.inv-flag{font-size:var(--ds-sm);letter-spacing:1.5px;text-transform:uppercase;padding:0.1rem 0.6rem;border-radius:10px;white-space:nowrap}
.inv-flag.last{color:var(--warn);background:#faf2dc}.inv-flag.out{color:var(--crit);background:#f7e6e6}
.inv-empty{padding:2.4rem 1.6rem;font-size:var(--ds-base);color:#5e5850;letter-spacing:1px;line-height:1.7}
.inv-add{border:0;border-top:1px solid var(--hair);background:none;padding:1.1rem 1.6rem;text-align:left;font-size:var(--ds-sm);letter-spacing:3px;text-transform:uppercase;color:var(--gold)}
.inv-add:hover{background:var(--ivory)}
.inv-add[disabled]{color:#9a9488;cursor:default;background:none}

/* inline forms */
.inv-form{border-top:1px solid var(--hair);padding:1.4rem 1.6rem;background:var(--ivory);display:flex;flex-direction:column;gap:1rem;animation:invUp .25s ease both}
.inv-form label{display:flex;flex-direction:column;gap:0.3rem;font-size:var(--ds-sm);letter-spacing:2px;text-transform:uppercase;color:var(--muted)}
.inv-form input,.inv-form select{font-family:"Times New Roman",serif;font-size:var(--ds-base);border:0;border-bottom:1px solid #cfc8b8;background:transparent;padding:0.5rem 0;color:var(--ink);outline:none;letter-spacing:0;text-transform:none}
.inv-form input:focus{border-bottom-color:var(--gold)}
.inv-form input[type=color]{width:5rem;height:3rem;padding:0;border:1px solid #cfc8b8;border-radius:2px;cursor:pointer}
.inv-form-row{display:flex;gap:1rem}.inv-form-row>*{flex:1}
.inv-form-err{color:var(--crit);font-size:var(--ds-sm);margin:0;min-height:0}

.inv-btn{font-size:var(--ds-sm);letter-spacing:3px;text-transform:uppercase;padding:0.9rem 1.8rem;border:1px solid #111;background:#111;color:#fff;border-radius:2px;transition:background .2s,color .2s,border-color .2s}
.inv-btn:hover{background:#333}
.inv-btn.ghost{background:transparent;color:var(--ink);border-color:#cfc8b8}
.inv-btn.ghost:hover{border-color:#111}
.inv-btn.gold{background:var(--gold);border-color:var(--gold)}
.inv-btn.gold:hover{background:#5f460d}
.inv-btn[disabled]{opacity:.35;cursor:not-allowed}
.inv-link{background:none;border:0;padding:0;font-size:var(--ds-sm);letter-spacing:2px;text-transform:uppercase;color:var(--muted);border-bottom:1px solid transparent}
.inv-link:hover{color:var(--ink);border-bottom-color:var(--ink)}

/* detail */
.inv-detail{display:flex;flex-direction:column;gap:2.2rem;animation:invUp .3s ease both}
.inv-dhead{display:flex;gap:2rem;align-items:center}
.inv-swatch{width:7.2rem;height:7.2rem;border-radius:3px;flex:none;position:relative;overflow:hidden;border:1px solid rgba(0,0,0,.15)}
.inv-swatch::after{content:"";position:absolute;inset:0;background:radial-gradient(circle at 30% 25%,rgba(255,255,255,.28),transparent 55%),
  repeating-radial-gradient(circle at 60% 70%,rgba(0,0,0,.05) 0 1px,transparent 1px 3px)}
.inv-dhead h3{font-size:var(--ds-xl);font-weight:400;letter-spacing:4px;margin:0.2rem 0}
.inv-dhead p.spec{margin:0;font-size:var(--ds-base);color:#5e5850;letter-spacing:1px}
.inv-dhead-acts{margin-left:auto;display:flex;gap:1.6rem;align-self:flex-start}

.inv-stock{display:grid;grid-template-columns:auto 1fr;gap:2.8rem;align-items:center;padding:2rem 0;border-top:1px solid var(--hair);border-bottom:1px solid var(--hair)}
.inv-count b{display:block;font-family:"Courier New",monospace;font-size:7.2rem;line-height:1;font-weight:700;letter-spacing:-2px}
.inv-count span{font-size:var(--ds-sm);letter-spacing:4px;text-transform:uppercase;color:var(--muted)}
.inv-count .inv-flag{display:inline-block;margin-top:0.8rem;font-size:var(--ds-sm)}
.inv-hides{display:flex;flex-wrap:wrap;gap:0.6rem;align-items:center}
.inv-hides .inv-hide{width:3.4rem;height:3.4rem;filter:drop-shadow(0 1px 1px rgba(0,0,0,.18));animation:invPop .35s ease both}
.inv-hides .inv-hide.ghost path{fill:none;stroke:#d8d2c4;stroke-dasharray:2 2}
.inv-hides small{font-family:"Courier New",monospace;font-size:var(--ds-sm);color:var(--muted);margin-left:0.6rem}

.inv-acts{display:flex;flex-wrap:wrap;gap:1rem;align-items:center}
.inv-confirm{display:flex;flex-wrap:wrap;align-items:center;gap:1.6rem;padding:1.6rem 2rem;border:1px solid var(--gold-soft);background:var(--ivory);border-radius:3px;animation:invUp .25s ease both}
.inv-confirm .q{flex:1;min-width:24rem}
.inv-confirm .q b{display:block;font-size:var(--ds-md);font-weight:400;letter-spacing:1px}
.inv-confirm .q span{font-size:var(--ds-base);color:var(--muted)}
.inv-confirm input{font-family:"Times New Roman",serif;font-size:var(--ds-base);border:0;border-bottom:1px solid #cfc8b8;background:transparent;padding:0.4rem 0;outline:none;min-width:22rem}
.inv-confirm input[type=number]{min-width:0;width:8rem;font-family:"Courier New",monospace}
.inv-flash{display:flex;align-items:center;gap:1.2rem;font-size:var(--ds-base);color:#1a4a1a;animation:invUp .25s ease both}
.inv-flash.err{color:var(--crit)}

.inv-pace{display:grid;grid-template-columns:repeat(4,1fr);gap:0}
.inv-pace>div{padding:0 1.6rem;border-left:1px solid var(--hair)}
.inv-pace>div:first-child{padding-left:0;border-left:0}
.inv-pace b{display:block;font-family:"Courier New",monospace;font-size:var(--ds-xl);font-weight:700}
.inv-pace span{font-size:var(--ds-sm);letter-spacing:2.5px;text-transform:uppercase;color:var(--muted)}
.inv-pace em{display:block;font-style:normal;font-size:var(--ds-base);color:#5e5850;margin-top:0.2rem}
.inv-pace .reorder{color:var(--warn)}
.inv-chart{position:relative}
.inv-chart svg{width:100%;height:auto;display:block;overflow:visible}
.inv-chart text{font-family:"Times New Roman",serif;font-size:14px;fill:#4d4840}
.inv-tip{position:absolute;pointer-events:none;background:#111;color:#fff;font-size:var(--ds-sm);padding:0.6rem 1rem;border-radius:2px;white-space:nowrap;
  transform:translate(-50%,-110%);opacity:0;transition:opacity .12s}
.inv-tip.on{opacity:1}

.inv-ledger{display:flex;flex-direction:column}
.inv-ev{display:grid;grid-template-columns:9rem 1fr auto;gap:1.4rem;align-items:baseline;padding:0.9rem 0;border-bottom:1px solid #f4f1ec;font-size:var(--ds-base)}
.inv-ev code{font-family:"Courier New",monospace;font-size:var(--ds-sm);color:var(--gold)}
.inv-ev .n{font-family:"Courier New",monospace;font-size:var(--ds-sm);color:#5e5850;white-space:nowrap}
.inv-ev.void{color:#8a847a;text-decoration:line-through}
.inv-ev small{color:#5e5850;font-size:var(--ds-base)}

/* months */
.inv-mhead{display:flex;align-items:center;gap:1.6rem;flex-wrap:wrap;margin-bottom:1.6rem}
.inv-mhead select{font-family:"Times New Roman",serif;font-size:var(--ds-base);border:1px solid #d8d4cc;background:#fff;padding:0.5rem 1rem;border-radius:2px}
.inv-mtable{width:100%;border-collapse:collapse}
.inv-mtable th{font-size:var(--ds-sm);letter-spacing:3px;text-transform:uppercase;color:#5e5850;font-weight:400;text-align:left;padding:0.6rem 0.8rem;border-bottom:1px solid var(--hair)}
.inv-mtable td{font-size:var(--ds-base);padding:0.7rem 0.8rem;border-bottom:1px solid #f6f3ee}
.inv-mtable td.n,.inv-mtable th.n{text-align:right;font-family:"Courier New",monospace}
.inv-mtable tr.grp td{font-size:var(--ds-sm);letter-spacing:3px;text-transform:uppercase;color:var(--gold);padding-top:1.4rem;border-bottom:1px solid var(--hair)}
.inv-mtable tr.tot td{border-top:2px solid #111;border-bottom:0;font-weight:700}
.inv-mtable .sw{display:inline-block;width:1.4rem;height:1.4rem;border-radius:50%;vertical-align:-2px;margin-right:0.8rem;border:1px solid rgba(0,0,0,.15)}

@keyframes invUp{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
@keyframes invPop{from{opacity:0;transform:scale(.6)}to{opacity:1;transform:none}}

/* toasts */
.inv-toasts{position:fixed;top:2rem;right:2rem;z-index:9000;display:flex;flex-direction:column;gap:1rem;width:min(40rem,calc(100vw - 3rem));pointer-events:none}
.inv-toast{pointer-events:auto;position:relative;overflow:hidden;display:grid;grid-template-columns:auto 1fr auto;gap:1.2rem;align-items:start;
  background:#fffdf8;border:1px solid var(--gold-soft,#d8c9a3);border-left:3px solid #b08a2e;border-radius:3px;padding:1.4rem 1.4rem 1.6rem 1.4rem;
  box-shadow:0 10px 30px rgba(40,30,10,.12),0 1px 3px rgba(0,0,0,.06);font-family:"Times New Roman",serif;color:#111;
  opacity:0;transform:translateX(24px);transition:opacity .45s cubic-bezier(.2,.7,.2,1),transform .45s cubic-bezier(.2,.7,.2,1)}
.inv-toast.in{opacity:1;transform:none}
.inv-toast.out{opacity:0;transform:translateX(24px)}
.inv-toast.crit{border-left-color:#8a1a1a}
.inv-toast.info{border-left-color:#111}
.inv-toast .inv-hide{width:3rem;height:3rem}
.inv-toast h5{margin:0;font-size:var(--ds-sm);letter-spacing:3px;text-transform:uppercase;font-weight:400;color:#8a6100}
.inv-toast.crit h5{color:#8a1a1a}.inv-toast.info h5{color:#111}
.inv-toast p{margin:0.3rem 0 0;font-size:var(--ds-base);line-height:1.4}
.inv-toast p small{display:block;font-size:var(--ds-base);color:#4d4840;margin-top:0.2rem}
.inv-toast .acts{display:flex;gap:1.4rem;margin-top:0.9rem}
.inv-toast .acts button{background:none;border:0;padding:0;font-family:inherit;font-size:var(--ds-sm);letter-spacing:2.5px;text-transform:uppercase;color:#7a5a12;cursor:pointer;border-bottom:1px solid transparent}
.inv-toast .acts button:hover{border-bottom-color:#7a5a12}
.inv-toast .x{background:none;border:0;font-size:2rem;line-height:1;color:#5e5850;cursor:pointer;padding:0 0.2rem}
.inv-toast .x:hover{color:#111}
.inv-toast .bar{position:absolute;left:0;bottom:0;height:2px;background:#d8c9a3;width:100%;transform-origin:left;animation:invBar linear forwards}
.inv-toast:hover .bar{animation-play-state:paused}
@keyframes invBar{from{transform:scaleX(1)}to{transform:scaleX(0)}}

.dash-tab .inv-badge{display:inline-block;min-width:1.9rem;height:1.9rem;line-height:1.9rem;border-radius:1rem;background:#8a1a1a;color:#fff;
  font-family:"Courier New",monospace;font-size:1.2rem;letter-spacing:0;text-align:center;margin-left:0.6rem;vertical-align:2px;padding:0 0.4rem}

@media (max-width:820px){
  .inv-stats{grid-template-columns:1fr 1fr}
  .inv-browser{grid-template-columns:1fr}
  .inv-col{border-right:0;border-bottom:1px solid var(--hair);min-height:0;max-height:32rem}
  .inv-stock{grid-template-columns:1fr;gap:1.4rem}
  .inv-pace{grid-template-columns:1fr 1fr;gap:1.6rem 0}
  .inv-pace>div:nth-child(3){padding-left:0;border-left:0}
  .inv-dhead{flex-wrap:wrap}.inv-dhead-acts{margin-left:0}
  .inv-card{padding:1.6rem}
  .inv-stat span{letter-spacing:2px}
  .inv-chart text{font-size:28px}
  .inv-chip{width:100%;border-radius:3px;text-align:left;flex-wrap:wrap;gap:0.4rem 0.7rem;padding:0.8rem 1.2rem}
  .inv-chip em{margin-left:auto}
  .inv-mtable th{letter-spacing:1.5px}
  .inv-toasts{top:auto;bottom:1.2rem;right:1.2rem;left:1.2rem;width:auto}
}
@media (prefers-reduced-motion:reduce){.inv *,.inv-toast{animation:none!important;transition:none!important}}
`;
document.head.appendChild(css);

// ══════════════════════════════════════════════════════════════════════════════
//  Render
// ══════════════════════════════════════════════════════════════════════════════

function render() {
  if (!panel) return;
  // Never wipe a half-typed form: wait until focus leaves it.
  const a = document.activeElement;
  if (a && panel.contains(a) && /INPUT|SELECT|TEXTAREA/.test(a.tagName)) { pending = true; return; }
  pending = false;
  // Drop a selection that no longer exists (deleted elsewhere).
  if (sel.tannery && !T.tanneries[sel.tannery]) sel = {};
  if (sel.article && !T.articles[sel.article]) { delete sel.article; delete sel.colour; }
  if (sel.colour && !T.colours[sel.colour]) delete sel.colour;

  panel.innerHTML = `<div class="inv">
    ${topRow()}
    ${mode === 'local' ? localNote() : ''}
    ${stats()}
    ${attention()}
    ${crumbs()}
    ${browser()}
    ${sel.colour ? `<section class="inv-card inv-detail" id="inv-detail">${detail()}</section>` : emptyDetail()}
    <section class="inv-card" id="inv-months">${months()}</section>
  </div>`;
  wireChart();
  // Focus a form's first field once, when it opens — never on later refreshes,
  // or a data update arriving mid-save would pull focus back into it.
  const key = ui.form ? `${ui.form.kind}:${ui.form.id || ui.form.colour || ''}` : null;
  if (key && key !== lastFocusKey) panel.querySelector('[data-autofocus]')?.focus();
  lastFocusKey = key;
  updateBadge();
}

function topRow() {
  const label = { firebase: 'Live · synced', local: 'This device only', connecting: 'Connecting…' }[mode];
  return `<div class="inv-top">
    <div class="inv-mats" role="tablist" aria-label="Material">
      <button class="inv-mat on" role="tab" aria-selected="true">Leather</button>
      <button class="inv-mat" disabled title="Being defined">Threads<small>in preparation</small></button>
      <button class="inv-mat" disabled title="Being defined">Metal Accessories<small>in preparation</small></button>
      <button class="inv-mat" disabled title="Being defined">Fabric<small>in preparation</small></button>
    </div>
    <span class="inv-sync ${mode}"><i></i>${label}</span>
  </div>`;
}

function localNote() {
  return `<p class="inv-note">Stock is being saved <b>on this device only</b>. To share it across every admin, add
    <code>"inventory": { ".read": true, ".write": true }</code> to the Realtime Database rules, next to <code>fabricSettings</code>.
    Whatever is entered here is uploaded the first time the database accepts it.</p>`;
}

function stats() {
  const cols = live(T.colours).filter(([id]) => !archivedUp(id));
  const packed = cols.reduce((s, [, c]) => s + (c.packed || 0), 0);
  const week = inv.weekStart(Date.now());
  const openedWeek = Object.values(T.events).filter(e => e.type === 'open' && !e.void && e.at >= week).length;
  const low = inv.lowStock(T).length;
  return `<div class="inv-stats">
    <div class="inv-stat"><b>${packed}</b><span>Packed hides</span></div>
    <div class="inv-stat"><b>${cols.length}</b><span>Colours held</span></div>
    <div class="inv-stat"><b>${openedWeek}</b><span>Opened this week</span></div>
    <div class="inv-stat ${low ? 'alert' : ''}"><b>${low}</b><span>Need attention</span></div>
  </div>`;
}
const archivedUp = id => { const p = inv.pathOf(T, id); return p.article.archived || p.tannery.archived; };

function attention() {
  const low = inv.lowStock(T);
  if (!low.length) return '';
  return `<div class="inv-attn"><span class="inv-eyebrow">Needs attention</span>${low.map(l => `
    <button class="inv-chip ${l.packed ? 'last' : 'out'}" data-act="goto" data-id="${l.id}">
      ${hideSvg(l.colour.hex || '#8a5a3a')}${esc(l.tannery.name)} · ${esc(l.article.name)} · <b>${esc(l.colour.name)}</b>
      <em>${l.packed ? 'last hide' : 'none packed'}</em></button>`).join('')}</div>`;
}

function crumbs() {
  const t = T.tanneries[sel.tannery], a = T.articles[sel.article], c = T.colours[sel.colour];
  const parts = [`<button data-act="crumb" data-lvl="root">Leather</button>`];
  if (t) parts.push(`<button data-act="crumb" data-lvl="tannery">${esc(t.name)}</button>`);
  if (a) parts.push(`<button data-act="crumb" data-lvl="article">${esc(a.name)}</button>`);
  if (c) parts.push(`<b>${esc(c.name)}</b>`);
  return `<nav class="inv-crumbs" aria-label="Path">${parts.join('<span>›</span>')}</nav>`;
}

function browser() {
  const tans = live(T.tanneries).sort(byName);
  const arts = sel.tannery ? live(T.articles).filter(([, a]) => a.tannery === sel.tannery).sort(byName) : [];
  const cols = sel.article ? live(T.colours).filter(([, c]) => c.article === sel.article).sort(byName) : [];
  const col = (title, count, body, addKind, addLabel, enabled, editId) => `
    <div class="inv-col">
      <div class="inv-col-h"><span class="inv-eyebrow">${title}</span>
        <span>${editId && ui.form?.kind !== addKind ? `<button class="inv-link" data-act="edit" data-kind="${addKind}" data-id="${editId}" style="margin-right:1rem">Edit</button>` : ''}<small>${count}</small></span></div>
      <div class="inv-list">${body}</div>
      ${ui.form?.kind === addKind ? addForm(addKind) : `<button class="inv-add" data-act="add" data-kind="${addKind}" ${enabled ? '' : 'disabled'}>+ ${addLabel}</button>`}
    </div>`;
  const item = (lvl, id, name, sub, right, on, dot = '') => `
    <button class="inv-item ${on ? 'on' : ''}" data-act="pick" data-lvl="${lvl}" data-id="${id}">
      ${dot}<span class="inv-item-main"><span class="inv-item-name">${esc(name)}</span>${sub ? `<span class="inv-item-sub">${esc(sub)}</span>` : ''}</span>${right}</button>`;
  const lowFlag = n => n ? `<span class="inv-flag last">${n} low</span>` : '';

  const tBody = tans.length ? tans.map(([id, t]) => { const u = packedUnder('tannery', id);
      return item('tannery', id, t.name, [t.country, `lead ${t.leadWeeks || 6} wk`].filter(Boolean).join(' · '),
        `${lowFlag(u.low)}<span class="inv-item-n">${u.packed}<small>packed</small></span>`, id === sel.tannery); }).join('')
    : `<p class="inv-empty">No tanneries yet.<br>Start by adding the tannery you buy from.</p>`;
  const aBody = !sel.tannery ? `<p class="inv-empty">Choose a tannery.</p>` : arts.length ? arts.map(([id, a]) => { const u = packedUnder('article', id);
      return item('article', id, a.name, a.spec || plural(u.n, 'colour'), `${lowFlag(u.low)}<span class="inv-item-n">${u.packed}<small>packed</small></span>`, id === sel.article); }).join('')
    : `<p class="inv-empty">No articles under this tannery yet.</p>`;
  const cBody = !sel.article ? `<p class="inv-empty">Choose an article.</p>` : cols.length ? cols.map(([id, c]) => { const s = status(c.packed || 0);
      return item('colour', id, c.name, c.hex, `${s ? `<span class="inv-flag ${s.key}">${s.label}</span>` : ''}<span class="inv-item-n">${c.packed || 0}<small>packed</small></span>`,
        id === sel.colour, `<span class="inv-dot" style="background:${esc(c.hex)}"></span>`); }).join('')
    : `<p class="inv-empty">No colours in this article yet.</p>`;

  return `<div class="inv-browser">
    ${col('Tannery', tans.length, tBody, 'tanneries', 'Tannery', true, sel.tannery)}
    ${col('Article', arts.length, aBody, 'articles', 'Article', !!sel.tannery, sel.article)}
    ${col('Colour', cols.length, cBody, 'colours', 'Colour', !!sel.article)}
  </div>`;
}

function addForm(kind) {
  const v = ui.form.values || {}, err = ui.form.err ? `<p class="inv-form-err">${esc(ui.form.err)}</p>` : '';
  const edit = ui.form.id ? 'Save' : 'Add';
  const rm = ui.form.id && kind !== 'colours'
    ? (inv.canDelete(T, kind, ui.form.id) ? `<button class="inv-link" data-act="delete" data-kind="${kind}" data-id="${ui.form.id}" style="margin-left:auto">Delete</button>`
                                          : `<button class="inv-link" data-act="archive" data-kind="${kind}" data-id="${ui.form.id}" style="margin-left:auto">Archive</button>`) : '';
  const btns = `<div class="inv-acts"><button class="inv-btn" data-act="submit">${edit}</button><button class="inv-link" data-act="cancel">Cancel</button>${rm}</div>`;
  if (kind === 'tanneries') return `<form class="inv-form" data-form="tanneries">
    <label>Tannery<input name="name" required maxlength="80" value="${esc(v.name)}" placeholder="e.g. Conceria Walpier" data-autofocus></label>
    <div class="inv-form-row"><label>Country<input name="country" maxlength="60" value="${esc(v.country)}" placeholder="Italy"></label>
    <label>Lead time (weeks)<input name="leadWeeks" type="number" min="1" max="52" value="${esc(v.leadWeeks ?? 6)}"></label></div>${err}${btns}</form>`;
  if (kind === 'articles') return `<form class="inv-form" data-form="articles">
    <label>Article<input name="name" required maxlength="80" value="${esc(v.name)}" placeholder="e.g. Buttero" data-autofocus></label>
    <label>Specification<input name="spec" maxlength="120" value="${esc(v.spec)}" placeholder="1.2–1.4 mm · vegetable tanned"></label>${err}${btns}</form>`;
  return `<form class="inv-form" data-form="colours">
    <div class="inv-form-row"><label>Colour<input name="name" required maxlength="80" value="${esc(v.name)}" placeholder="e.g. Cognac" data-autofocus></label>
    <label style="flex:0 0 auto">Shade<input name="hex" type="color" value="${esc(v.hex || '#8a5a3a')}"></label></div>
    ${ui.form.id ? '' : `<label>Packed hides in stock now<input name="packed" type="number" min="0" max="999" value="${esc(v.packed ?? 0)}"></label>`}${err}${btns}</form>`;
}

function emptyDetail() {
  const any = Object.keys(T.colours).length;
  return `<section class="inv-card" style="text-align:center;padding:3.6rem 2rem;">
    <svg viewBox="0 0 24 24" style="width:5rem;height:5rem;opacity:.25"><path d="${HIDE}" fill="#7a5a12"/></svg>
    <p class="inv-eyebrow" style="margin-top:1.2rem;">${any ? 'Choose a colour to see its hides' : 'Tannery › Article › Colour'}</p>
    ${any ? '' : `<p style="font-size:var(--ds-base);color:#4d4840;margin:0.8rem auto 0;max-width:52rem;line-height:1.7;">Add a tannery, then the article you buy from it, then each colour with the packed hides on the shelf. Every hide opened is counted from there.</p>`}
  </section>`;
}

function detail() {
  const id = sel.colour, c = T.colours[id], { article: a, tannery: t } = inv.pathOf(T, id);
  const packed = c.packed || 0, s = status(packed), p = inv.pace(T, id);
  const f = ui.form?.colour === id ? ui.form : null;

  // Hides on the shelf, drawn. Above 30, draw 30 and say how many more.
  const shown = Math.min(packed, 30);
  const hides = packed
    ? Array.from({ length: shown }, (_, i) => hideSvg(c.hex || '#8a5a3a').replace('class="inv-hide ', `style="animation-delay:${i * 18}ms" class="inv-hide `)).join('') + (packed > shown ? `<small>+${packed - shown} more</small>` : '')
    : hideSvg('none', 'ghost') + `<small>none packed</small>`;

  let action;
  if (f?.kind === 'open') {
    action = `<div class="inv-confirm" role="alertdialog" aria-label="Confirm opening">
      ${hideSvg(c.hex || '#8a5a3a')}
      <div class="q"><b>Open hide No. ${(c.seq || 0) + 1} of ${esc(c.name)}?</b>
        <span>${packed - 1 === 0 ? 'This is the last packed hide — none will remain.' : `${plural(packed - 1, 'packed hide')} will remain.`}</span></div>
      <input name="note" maxlength="140" placeholder="For (optional) — order, design, cutter" data-autofocus>
      <button class="inv-btn gold" data-act="confirm-open">Confirm opening</button>
      <button class="inv-link" data-act="cancel">Cancel</button>
      ${f.err ? `<p class="inv-form-err" style="flex-basis:100%">${esc(f.err)}</p>` : ''}</div>`;
  } else if (f?.kind === 'receive') {
    action = `<div class="inv-confirm"><div class="q"><b>Receive packed hides of ${esc(c.name)}</b><span>Adds to the shelf count.</span></div>
      <input name="qty" type="number" min="1" max="999" value="1" data-autofocus>
      <input name="note" maxlength="140" placeholder="Invoice / lot (optional)">
      <button class="inv-btn" data-act="confirm-receive">Add to stock</button><button class="inv-link" data-act="cancel">Cancel</button>
      ${f.err ? `<p class="inv-form-err" style="flex-basis:100%">${esc(f.err)}</p>` : ''}</div>`;
  } else if (f?.kind === 'count') {
    action = `<div class="inv-confirm"><div class="q"><b>Stock count</b><span>Enter the packed hides physically on the shelf. The difference is logged.</span></div>
      <input name="qty" type="number" min="0" max="9999" value="${packed}" data-autofocus>
      <input name="note" maxlength="140" placeholder="Reason (optional)">
      <button class="inv-btn" data-act="confirm-count">Set count</button><button class="inv-link" data-act="cancel">Cancel</button>
      ${f.err ? `<p class="inv-form-err" style="flex-basis:100%">${esc(f.err)}</p>` : ''}</div>`;
  } else if (f?.kind === 'edit') {
    action = `<div style="max-width:52rem;">${addForm('colours')}</div>`;
  } else {
    const undo = inv.undoableOpen(T, id);
    action = `<div class="inv-acts">
      <button class="inv-btn gold" data-act="open" ${packed ? '' : 'disabled title="No packed hide to open"'}>Open new hide</button>
      <button class="inv-btn ghost" data-act="receive">Receive hides</button>
      <button class="inv-btn ghost" data-act="count">Stock count</button>
      ${undo ? `<button class="inv-link" data-act="undo" style="margin-left:auto">Undo hide No. ${undo.hide} · ${Math.max(1, Math.ceil((inv.UNDO_WINDOW_MS - (Date.now() - undo.at)) / 60000))} min left</button>` : ''}
    </div>`;
  }
  const flash = ui.flash?.colour === id ? `<p class="inv-flash ${ui.flash.err ? 'err' : ''}">${ui.flash.err ? '' : '✓'} ${esc(ui.flash.text)}</p>` : '';

  // Pace
  const lead = t.leadWeeks || 6;
  const cover = p.coverWeeks == null ? '—' : p.coverWeeks >= 99 ? '99+' : fmt1(p.coverWeeks);
  const reorder = p.coverWeeks != null && p.coverWeeks < lead && packed > 0;
  const coverNote = !packed ? 'nothing packed — receive hides' : p.coverWeeks == null ? (packed ? 'no openings yet to judge pace' : 'nothing packed')
    : reorder ? `<span class="reorder">⚠ under the ${lead}-week lead time — reorder</span>` : `runs out around ${dShort(p.runOut)}`;

  return `
    <div class="inv-dhead">
      <span class="inv-swatch" style="background:${esc(c.hex || '#8a5a3a')}"></span>
      <div><p class="inv-eyebrow">${esc(t.name)} · ${esc(a.name)}</p><h3>${esc(c.name)}</h3>
        <p class="spec">${esc([a.spec, t.country].filter(Boolean).join(' · '))}</p></div>
      <div class="inv-dhead-acts"><button class="inv-link" data-act="edit-colour">Edit</button>
        <button class="inv-link" data-act="${inv.canDelete(T, 'colours', id) ? 'delete' : 'archive'}" data-kind="colours" data-id="${id}">${inv.canDelete(T, 'colours', id) ? 'Delete' : 'Archive'}</button></div>
    </div>
    <div class="inv-stock">
      <div class="inv-count"><b>${packed}</b><span>packed ${packed === 1 ? 'hide' : 'hides'}</span>${s ? `<br><span class="inv-flag ${s.key}">${s.key === 'last' ? '⚠ ' : '✕ '}${s.label}</span>` : ''}</div>
      <div class="inv-hides" aria-label="${plural(packed, 'packed hide')}">${hides}</div>
    </div>
    ${action}${flash}
    <div>
      <p class="inv-h" style="margin-bottom:1.6rem;">Rate of opening</p>
      <div class="inv-pace">
        <div><b>${p.thisWeek}</b><span>This week</span><em>since Monday</em></div>
        <div><b>${fmt1(p.avg4)}</b><span>Hides / week</span><em>last 4 weeks</em></div>
        <div><b>${fmt1(p.avg12)}</b><span>Hides / week</span><em>last 12 weeks · ${p.total} opened in all</em></div>
        <div><b>${cover}</b><span>Weeks of stock</span><em>${coverNote}</em></div>
      </div>
    </div>
    <div class="inv-chart" id="inv-chart">${chart(p.weeks)}<div class="inv-tip" id="inv-tip"></div></div>
    <div>
      <p class="inv-h" style="margin-bottom:0.6rem;">Ledger</p>
      <div class="inv-ledger">${ledger(id)}</div>
    </div>`;
}

// 12 weekly bars, current week in gold. One series: no legend; numbers are in the tiles above.
function chart(weeks) {
  const W = 720, H = 150, padL = 24, padB = 22, padT = 14;
  const max = Math.max(2, ...weeks.map(w => w.count));
  const slot = (W - padL) / weeks.length, bw = Math.min(34, slot - 8);
  const y = v => padT + (H - padT - padB) * (1 - v / max);
  const base = H - padB;
  const bars = weeks.map((w, i) => {
    const x = padL + i * slot + (slot - bw) / 2, top = y(w.count), r = Math.min(4, base - top);
    const fill = i === weeks.length - 1 ? '#b08a2e' : '#2a2622';
    const d = w.count ? `M${x},${base}V${top + r}Q${x},${top} ${x + r},${top}H${x + bw - r}Q${x + bw},${top} ${x + bw},${top + r}V${base}Z` : '';
    const lbl = i % 2 === 1 || i === weeks.length - 1 ? `<text x="${x + bw / 2}" y="${H - 6}" text-anchor="middle">${i === weeks.length - 1 ? 'this wk' : dShort(w.start)}</text>` : '';
    return `${d ? `<path d="${d}" fill="${fill}"/>` : `<rect x="${x}" y="${base - 1.5}" width="${bw}" height="1.5" fill="#ddd"/>`}${lbl}
      <rect class="hit" x="${padL + i * slot}" y="${padT}" width="${slot}" height="${base - padT}" fill="transparent"
        data-tip="${dShort(w.start)} – ${dShort(w.start + 6 * 864e5)}: ${plural(w.count, 'hide')} opened" data-x="${x + bw / 2}" data-y="${top}"/>`;
  }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Hides opened per week, last 12 weeks: ${weeks.map(w => w.count).join(', ')}">
    <line x1="${padL}" x2="${W}" y1="${y(max)}" y2="${y(max)}" stroke="#f0ece4"/>
    <text x="0" y="${y(max) + 4}">${max}</text>
    <line x1="${padL}" x2="${W}" y1="${base}" y2="${base}" stroke="#d8d2c4"/>
    <text x="0" y="${base + 4}">0</text>${bars}</svg>`;
}

function wireChart() {
  const box = panel.querySelector('#inv-chart'); if (!box) return;
  const tip = box.querySelector('#inv-tip'), svg = box.querySelector('svg');
  box.querySelectorAll('.hit').forEach(h => {
    h.addEventListener('mouseenter', () => {
      const k = svg.getBoundingClientRect().width / 720;
      tip.textContent = h.dataset.tip;
      tip.style.left = `${h.dataset.x * k}px`; tip.style.top = `${h.dataset.y * k}px`;
      tip.classList.add('on');
    });
    h.addEventListener('mouseleave', () => tip.classList.remove('on'));
  });
}

function ledger(id) {
  const evs = inv.colourEvents(T, id).slice(0, 40);
  if (!evs.length) return `<p class="inv-empty" style="padding:1rem 0">No movements yet.</p>`;
  return evs.map(e => {
    const what = e.type === 'open' ? `Opened hide <code>No. ${e.hide}</code>${e.void ? ' — undone' : ''}`
      : e.type === 'receive' ? `Received ${plural(e.qty, 'packed hide')}`
      : `Stock count ${e.qty > 0 ? '+' : '−'}${Math.abs(e.qty)}`;
    const n = e.type === 'open' ? (e.void ? '0' : '−1') : (e.qty > 0 ? `+${e.qty}` : `−${Math.abs(e.qty)}`);
    return `<div class="inv-ev ${e.void ? 'void' : ''}"><span class="n">${dShort(e.at)}</span>
      <span>${what}${e.note ? ` <small>· ${esc(e.note)}</small>` : ''}</span><span class="n" title="${dLong(e.at)}">${n}</span></div>`;
  }).join('');
}

// ── Monthly summaries ────────────────────────────────────────────────────────
function monthsAvailable() {
  const cur = inv.monthKey(Date.now());
  return [cur, ...Object.keys(T.reports).sort().reverse().filter(k => k !== cur)];
}
function reportFor(key) {
  return key === inv.monthKey(Date.now()) ? inv.buildMonthReport(T, key) : T.reports[key];
}
function months() {
  const keys = monthsAvailable();
  if (!ui.month || !keys.includes(ui.month)) ui.month = keys[1] || keys[0];
  const r = reportFor(ui.month), current = ui.month === inv.monthKey(Date.now());
  const rows = Object.values(r?.rows || {}).sort((a, b) => a.tannery.localeCompare(b.tannery) || a.article.localeCompare(b.article) || b.opened - a.opened || a.colour.localeCompare(b.colour));
  let last = '', body = '';
  rows.forEach(x => {
    const g = `${x.tannery} · ${x.article}`;
    if (g !== last) { body += `<tr class="grp"><td colspan="4">${esc(g)}</td></tr>`; last = g; }
    body += `<tr><td><span class="sw" style="background:${esc(x.hex)}"></span>${esc(x.colour)}</td>
      <td class="n">${x.opened || '·'}</td><td class="n">${x.received || '·'}</td><td class="n">${x.closing}</td></tr>`;
  });
  return `<div class="inv-mhead">
      <p class="inv-h">Monthly summary</p>
      <select data-act="month">${keys.map(k => `<option value="${k}" ${k === ui.month ? 'selected' : ''}>${inv.monthLabel(k)}${k === keys[0] ? ' — so far' : ''}</option>`).join('')}</select>
      <span class="inv-eyebrow" style="margin-left:auto;">${current ? 'In progress · closes on the 1st' : `Closed ${r ? dShort(r.generatedAt) : ''}`}</span>
      <button class="inv-link" data-act="csv">CSV</button><button class="inv-link" data-act="print">Print</button>
    </div>
    ${rows.length ? `<table class="inv-mtable"><thead><tr><th>Colour</th><th class="n">Hides opened</th><th class="n">Received</th><th class="n">${current ? 'Packed now' : 'Packed at close'}</th></tr></thead>
      <tbody>${body}<tr class="tot"><td>Total</td><td class="n">${r.totalOpened}</td><td class="n">${r.totalReceived}</td><td class="n">${rows.reduce((s, x) => s + x.closing, 0)}</td></tr></tbody></table>`
      : `<p class="inv-empty" style="padding:1rem 0">Nothing recorded for ${inv.monthLabel(ui.month)}.</p>`}`;
}

function exportCsv() {
  const r = reportFor(ui.month); if (!r) return;
  const q = s => `"${String(s).replace(/"/g, '""')}"`;
  const lines = [['Tannery', 'Article', 'Colour', 'Hex', 'Hides opened', 'Received', 'Packed at close'].join(',')]
    .concat(Object.values(r.rows).map(x => [q(x.tannery), q(x.article), q(x.colour), x.hex, x.opened, x.received, x.closing].join(',')));
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' })), download: `KD leather hides ${ui.month}.csv` });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function printReport() {
  const w = window.open('', '_blank'); if (!w) return;
  w.document.write(`<!DOCTYPE html><title>Leather hides — ${inv.monthLabel(ui.month)}</title>
    <style>body{font-family:"Times New Roman",serif;padding:40px;color:#111}h1{font-weight:400;letter-spacing:6px;text-transform:uppercase;font-size:20px}
    p{letter-spacing:3px;text-transform:uppercase;font-size:12px;color:#7a5a12}table{width:100%;border-collapse:collapse;font-size:14px}
    th{font-weight:400;letter-spacing:2px;text-transform:uppercase;font-size:12px;color:#444;text-align:left;border-bottom:1px solid #999;padding:6px}
    td{padding:6px;border-bottom:1px solid #eee}.n{text-align:right;font-family:"Courier New",monospace}tr.grp td{color:#7a5a12;letter-spacing:2px;text-transform:uppercase;font-size:11px;padding-top:14px}
    tr.tot td{border-top:2px solid #111;font-weight:700}.sw{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:6px;border:1px solid #0002}</style>
    <h1>King Dhorajiya · Leather hides</h1><p>${inv.monthLabel(ui.month)}</p>${panel.querySelector('.inv-mtable')?.outerHTML || '<p>Nothing recorded.</p>'}`);
  w.document.close(); w.focus(); w.print();
}

// ══════════════════════════════════════════════════════════════════════════════
//  Actions
// ══════════════════════════════════════════════════════════════════════════════

function select(lvl, id) {
  if (lvl === 'tannery') sel = { tannery: id };
  else if (lvl === 'article') sel = { tannery: sel.tannery, article: id };
  else sel = { ...sel, colour: id };
  ui.form = null; ui.flash = null; saveSel(); render();
  if (lvl === 'colour') requestAnimationFrame(() => panel.querySelector('#inv-detail')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
}

export function gotoColour(id) {
  const p = inv.pathOf(T, id);
  sel = { tannery: p.tanneryId, article: p.articleId, colour: id }; ui.form = null; saveSel();
  if (typeof window.switchTab === 'function') window.switchTab('inventory');
  render();
  requestAnimationFrame(() => panel.querySelector('#inv-detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
}
window.kdInventoryGoto = gotoColour;

const formVals = el => Object.fromEntries(new FormData(el).entries());
const fieldVals = () => Object.fromEntries([...panel.querySelectorAll('.inv-confirm input')].map(i => [i.name, i.value]));
const flash = (text, err = false) => { ui.flash = { colour: sel.colour, text, err }; };

async function run(fn) {
  try { await fn(); } catch (e) { if (ui.form) ui.form.err = e.message; else flash(e.message, true); }
  render();
}

panel?.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b || b.tagName === 'SELECT') return;
  const act = b.dataset.act;
  if (b.tagName === 'BUTTON' && b.closest('form')) e.preventDefault();
  switch (act) {
    case 'pick': return select(b.dataset.lvl, b.dataset.id);
    case 'goto': return gotoColour(b.dataset.id);
    case 'crumb':
      sel = b.dataset.lvl === 'root' ? {} : b.dataset.lvl === 'tannery' ? { tannery: sel.tannery } : { tannery: sel.tannery, article: sel.article };
      ui.form = null; saveSel(); return render();
    case 'add': ui.form = { kind: b.dataset.kind }; ui.flash = null; return render();
    case 'edit': { const k = b.dataset.kind, n = T[k][b.dataset.id]; ui.form = { kind: k, id: b.dataset.id, values: { ...n } }; return render(); }
    case 'cancel': ui.form = null; return render();
    case 'submit': return submitForm(b.closest('form'));
    case 'edit-colour': { const c = T.colours[sel.colour]; ui.form = { kind: 'edit', colour: sel.colour, id: sel.colour, values: { name: c.name, hex: c.hex } }; return render(); }
    case 'open': case 'receive': case 'count': ui.form = { kind: act, colour: sel.colour }; ui.flash = null; return render();
    case 'confirm-open': {
      const { note } = fieldVals(), colour = sel.colour;
      b.disabled = true;
      return run(async () => {
        const r = await inv.openHide(colour, note); ui.form = null;
        flash(`Hide No. ${r.hide} opened. ${r.packed ? plural(r.packed, 'packed hide') + ' left.' : 'No packed hides left.'}`);
      });
    }
    case 'confirm-receive': { const { qty, note } = fieldVals();
      return run(async () => { const n = await inv.receiveHides(sel.colour, qty, note); ui.form = null; flash(`Received ${plural(+qty, 'hide')}. ${n} packed now.`); }); }
    case 'confirm-count': { const { qty, note } = fieldVals();
      return run(async () => { const d = await inv.countStock(sel.colour, qty, note); ui.form = null; flash(d ? `Count set to ${qty} (${d > 0 ? '+' : '−'}${Math.abs(d)}).` : 'Count matches — nothing changed.'); }); }
    case 'undo': return run(async () => { await inv.undoOpen(sel.colour); flash('Opening undone — the hide is back on the shelf.'); });
    case 'archive': case 'delete': {
      const kind = b.dataset.kind, id = b.dataset.id, name = T[kind][id]?.name;
      if (!confirm(act === 'delete' ? `Delete ${name}? It has no history.` : `Archive ${name}? It leaves the lists and warnings; its history and monthly summaries stay.`)) return;
      return run(async () => {
        act === 'delete' ? await inv.deleteNode(kind, id) : await inv.archiveNode(kind, id);
        ui.form = null;
        sel = kind === 'tanneries' ? {} : kind === 'articles' ? { tannery: sel.tannery } : { tannery: sel.tannery, article: sel.article };
        saveSel();
      });
    }
    case 'csv': return exportCsv();
    case 'print': return printReport();
  }
});
panel?.addEventListener('change', e => { if (e.target.dataset.act === 'month') { ui.month = e.target.value; e.target.blur(); render(); } });
panel?.addEventListener('submit', e => { e.preventDefault(); submitForm(e.target); });
panel?.addEventListener('keydown', e => {
  if (e.key === 'Escape' && ui.form) { ui.form = null; document.activeElement?.blur(); render(); }
  if (e.key === 'Enter' && e.target.closest('.inv-confirm')) { e.preventDefault(); panel.querySelector('.inv-confirm .inv-btn')?.click(); }
});
panel?.addEventListener('focusout', () => setTimeout(() => { if (pending && !panel.contains(document.activeElement)) render(); }, 0));

function submitForm(form) {
  const v = formVals(form), kind = form.dataset.form;
  ui.form.values = v;
  if (!v.name?.trim()) { ui.form.err = 'A name is needed.'; form.querySelector('[name=name]').focus(); return; }
  const editing = ui.form.id;
  document.activeElement?.blur();
  run(async () => {
    if (editing) { await inv.editNode(kind, editing, v); ui.form = null; if (kind === 'colours') flash('Saved.'); return; }
    if (kind === 'tanneries') { const id = await inv.addTannery(v); ui.form = null; sel = { tannery: id }; }
    if (kind === 'articles') { const id = await inv.addArticle({ ...v, tannery: sel.tannery }); ui.form = null; sel = { tannery: sel.tannery, article: id }; }
    if (kind === 'colours') { const id = await inv.addColour({ ...v, article: sel.article }); ui.form = null; sel = { ...sel, colour: id }; }
    saveSel();
  });
}

// ══════════════════════════════════════════════════════════════════════════════
//  Warnings — toasts when the dashboard opens, and live when a colour runs low
// ══════════════════════════════════════════════════════════════════════════════

const stack = document.createElement('div');
stack.className = 'inv-toasts'; stack.setAttribute('aria-live', 'polite');
document.body.appendChild(stack);

function toast({ level = 'warn', icon, title, body, sub, actions = [], ms = 11000, delay = 0 }) {
  setTimeout(() => {
    const el = document.createElement('div');
    el.className = `inv-toast ${level === 'crit' ? 'crit' : level === 'info' ? 'info' : ''}`;
    el.setAttribute('role', level === 'info' ? 'status' : 'alert');
    el.innerHTML = `${icon || ''}<div><h5>${title}</h5><p>${body}${sub ? `<small>${sub}</small>` : ''}</p>
      ${actions.length ? `<div class="acts">${actions.map((a, i) => `<button data-i="${i}">${a.label}</button>`).join('')}</div>` : ''}</div>
      <button class="x" aria-label="Dismiss">×</button><span class="bar" style="animation-duration:${ms}ms"></span>`;
    const close = () => { el.classList.add('out'); el.classList.remove('in'); setTimeout(() => el.remove(), 450); };
    el.querySelector('.x').onclick = close;
    el.querySelectorAll('.acts button').forEach(b => b.onclick = () => { actions[b.dataset.i].run(); close(); });
    el.querySelector('.bar').addEventListener('animationend', close);
    stack.appendChild(el);
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
  }, delay);
}

function lowToast(l, delay) {
  const p = inv.pace(T, l.id);
  toast({
    level: l.packed ? 'warn' : 'crit', delay,
    icon: hideSvg(l.colour.hex || '#8a5a3a'),
    title: l.packed ? 'Last packed hide' : 'No packed hides left',
    body: `${esc(l.tannery.name)} · ${esc(l.article.name)} · <b>${esc(l.colour.name)}</b>`,
    sub: `${l.packed ? 'One hide left on the shelf' : 'Nothing left to open'}${p.perWeek ? ` · opening about ${fmt1(p.perWeek)} a week` : ''} · lead time ${l.tannery.leadWeeks || 6} weeks`,
    actions: [{ label: 'View', run: () => gotoColour(l.id) }],
  });
}

function openingWarnings() {
  const low = inv.lowStock(T);
  low.slice(0, 3).forEach((l, i) => lowToast(l, 500 + i * 180));
  if (low.length > 3) toast({
    level: 'warn', delay: 500 + 3 * 180, title: `${low.length - 3} more colours running out`,
    body: low.slice(3).map(l => esc(l.colour.name)).join(', '),
    actions: [{ label: 'View all', run: () => { window.switchTab?.('inventory'); render(); panel.querySelector('.inv-attn')?.scrollIntoView({ behavior: 'smooth' }); } }],
  });
}

async function monthClose() {
  let keys = [];
  try { keys = await inv.closeMonths(); } catch (e) { console.warn('[inventory] month close failed:', e); }
  // Tell each device once about the newest closed month.
  const newest = Object.keys(T.reports).sort().at(-1);
  if (!newest || localStorage.getItem(SEEN_REPORT_KEY) === newest || newest !== inv.monthKey(new Date(new Date().setDate(0)))) return;
  localStorage.setItem(SEEN_REPORT_KEY, newest);
  const r = T.reports[newest];
  const top = Object.values(r.rows).sort((a, b) => b.opened - a.opened).filter(x => x.opened).slice(0, 3);
  toast({
    level: 'info', delay: 200, ms: 14000,
    icon: `<svg class="inv-hide" viewBox="0 0 24 24"><path d="${HIDE}" fill="#111"/></svg>`,
    title: `${inv.monthLabel(newest)} summary`,
    body: `${plural(r.totalOpened, 'hide')} opened${r.totalReceived ? ` · ${r.totalReceived} received` : ''}`,
    sub: top.length ? 'Most used: ' + top.map(x => `${esc(x.colour)} (${x.opened})`).join(', ') : (keys.length ? 'No hides opened.' : ''),
    actions: [{ label: 'Open summary', run: () => { ui.month = newest; window.switchTab?.('inventory'); render(); panel.querySelector('#inv-months')?.scrollIntoView({ behavior: 'smooth' }); } }],
  });
}

function updateBadge() {
  const tab = document.querySelector(`.dash-tab[onclick="switchTab('inventory')"]`); if (!tab) return;
  const n = inv.lowStock(T).length;
  let b = tab.querySelector('.inv-badge');
  if (!n) { b?.remove(); return; }
  if (!b) { b = document.createElement('span'); b.className = 'inv-badge'; tab.appendChild(b); }
  b.textContent = n; b.title = `${n} colour${n === 1 ? '' : 's'} at one packed hide or none`;
}

// Live: a colour that drops to one hide or none while the dashboard is open.
function noticeDrops() {
  const now = Object.fromEntries(Object.entries(T.colours).map(([id, c]) => [id, c.packed || 0]));
  if (prevPacked) for (const [id, p] of Object.entries(now))
    if (id in prevPacked && prevPacked[id] > p && p <= 1) {
      const l = inv.lowStock(T).find(x => x.id === id); if (l) lowToast(l, 300);
    }
  prevPacked = now;
}

// ══════════════════════════════════════════════════════════════════════════════
//  Boot
// ══════════════════════════════════════════════════════════════════════════════

let booted = false;
inv.subscribeInventory((tree, m) => {
  T = tree; mode = m;
  if (booted) noticeDrops();
  render();
});

const gate = document.getElementById('pin-gate');
const unlocked = () => !gate || gate.classList.contains('hidden');
const whenUnlocked = () => new Promise(res => {
  if (unlocked()) return res();
  new MutationObserver((_, o) => { if (unlocked()) { o.disconnect(); res(); } }).observe(gate, { attributes: true, attributeFilter: ['class'] });
});

(async () => {
  await inv.startInventory();
  await whenUnlocked();
  T = inv.getInventory(); mode = inv.getMode();
  // ?seed=leather — one-time sample stock (js/inventory-seed.js), then tidy the URL.
  const qs = new URLSearchParams(location.search);
  if (qs.get('seed') === 'leather') {
    try {
      const { seedLeather } = await import('./inventory-seed.js');
      const added = await seedLeather();
      T = inv.getInventory();
      toast({ level: 'info', delay: 100, title: 'Sample stock', body: added.length ? `Added ${added.join(' and ')}` : 'Already there — nothing added' });
    } catch (e) { console.warn('[inventory] seed failed:', e); }
    qs.delete('seed');
    history.replaceState(null, '', location.pathname + (qs.size ? `?${qs}` : '') + location.hash);
  }
  booted = true; prevPacked = null; noticeDrops();
  render();
  await monthClose();
  openingWarnings();
})();
