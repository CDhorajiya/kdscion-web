/**
 * inventory-seed.js — one-time sample leather stock.
 * Run by opening  admin-dashboard.html?seed=leather  (after the PIN).
 * Goes through the normal add functions, so it works on this device or in
 * Firebase alike. A tannery that already exists by name is skipped, so
 * running it twice adds nothing.
 */
import { getInventory, addTannery, addArticle, addColour } from './leather-inventory.js';

const SEED = [
  { name: 'Conceria Walpier', country: 'Italy', leadWeeks: 6, articles: [
    { name: 'Dollaro', spec: '1.2–1.4 mm · vegetable tanned, drummed grain', colours: [
      { name: 'Cognac',        hex: '#9a5b2e', packed: 11 },
      { name: 'Testa di Moro', hex: '#3e2a20', packed: 4 },
      { name: 'Nero',          hex: '#1b1a19', packed: 1 } ] },
    { name: 'Hatch', spec: '1.4–1.6 mm · vegetable tanned, waxed', colours: [
      { name: 'Tabacco',       hex: '#7a4e2c', packed: 7 },
      { name: 'Oliva',         hex: '#5d5a35', packed: 2 },
      { name: 'Bordeaux',      hex: '#5b1f24', packed: 9 } ] },
    { name: 'Museum', spec: '1.2–1.4 mm · vegetable tanned, hand-buffed', colours: [
      { name: 'Natural',       hex: '#c49a6c', packed: 14 },
      { name: 'Burgundy',      hex: '#6a2230', packed: 3 },
      { name: 'Blu',           hex: '#23324a', packed: 0 } ] },
  ] },
  { name: 'Badalassi Carlo', country: 'Italy', leadWeeks: 8, articles: [
    { name: 'Pueblo', spec: '1.2–1.4 mm · vegetable tanned, rough-buffed', colours: [
      { name: 'Cognac',        hex: '#a0612f', packed: 8 },
      { name: 'Olivastro',     hex: '#5f5a3a', packed: 5 },
      { name: 'Ortensia',      hex: '#3a4256', packed: 1 } ] },
    { name: 'Minerva Box', spec: '1.2–1.4 mm · vegetable tanned, boarded grain', colours: [
      { name: 'Tabacco',       hex: '#6b4528', packed: 12 },
      { name: 'Grigio',        hex: '#6e6a66', packed: 6 },
      { name: 'Nero',          hex: '#1d1c1b', packed: 3 } ] },
    { name: 'Wax', spec: '1.2–1.4 mm · vegetable tanned, waxed finish', colours: [
      { name: 'Castagno',      hex: '#5a3824', packed: 10 },
      { name: 'Navy',          hex: '#1f2a3d', packed: 2 },
      { name: 'Ambra',         hex: '#b0702e', packed: 7 } ] },
  ] },
];

export async function seedLeather() {
  const have = new Set(Object.values(getInventory().tanneries).map(t => t.name.toLowerCase()));
  const added = [];
  for (const t of SEED) {
    if (have.has(t.name.toLowerCase())) continue;
    const tid = await addTannery(t);
    for (const a of t.articles) {
      const aid = await addArticle({ ...a, tannery: tid });
      for (const c of a.colours) await addColour({ ...c, article: aid });
    }
    added.push(t.name);
  }
  return added;
}
