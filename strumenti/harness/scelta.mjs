// Regola a coppie (la stessa di sceglie-greedy-agente.mjs, provata sui file del 15 novembre: 75 cambi buoni, 0 cattivi):
// si parte dalla consegna vecchia; il codice nuovo la sostituisce se la vecchia non passa i visibili (e il nuovo non è vuoto),
// oppure se la vecchia fallisce qualche test del modello e il nuovo passa i visibili, passa tutti i test del modello che passa
// la vecchia e almeno uno in più. Senza test del modello leggibili la vecchia resta.
// La usano cascata2.mjs ed esito-finale.mjs. sceglie-greedy-agente.mjs resta com'è (uscite del 15 da rifare uguali).
import path from 'node:path';
import { prova, falliti } from '../banco/prova.mjs';

let k = 0;
export function esame(dir, codice, mostrati, miei) {
  k++;
  const r = miei ? prova(path.join(dir, 'm' + k), codice, miei) : { ok: true, out: '' };
  return { vis: prova(path.join(dir, 'v' + k), codice, mostrati).ok, ok: r.ok, f: miei ? falliti(r, miei) : new Set() };
}

// restituisce { nuovo: true|false, motivo }
export function scegli(dir, vecchio, nuovo, mostrati, miei) {
  if (!nuovo?.trim()) return { nuovo: false, motivo: 'nuovo vuoto' };
  const g = esame(dir, vecchio, mostrati, miei);
  if (!g.vis) return { nuovo: true, motivo: 'la vecchia non passa i visibili' };
  if (g.ok || g.f === null) return { nuovo: false, motivo: g.ok ? 'la vecchia passa i test del modello' : 'test del modello illeggibili' };
  const a = esame(dir, nuovo, mostrati, miei);
  if (a.vis && (a.ok || (a.f !== null && [...a.f].every(n => g.f.has(n)) && a.f.size < g.f.size))) return { nuovo: true, motivo: 'meglio sui test del modello' };
  return { nuovo: false, motivo: 'non meglio sui test del modello' };
}

// per i controlli che non sono test (input, rilettura): il nuovo vale se passa i visibili, il controllo non scatta più su di lui
// (lo verifica chi chiama) e non peggiora sui test del modello: fallisce al più i test che fallisce già il vecchio.
// Senza test leggibili basta la prima condizione.
export function nonPeggio(dir, vecchio, nuovo, mostrati, miei) {
  if (!nuovo?.trim()) return false;
  const a = esame(dir, nuovo, mostrati, miei);
  if (!a.vis) return false;
  if (!miei || a.ok) return true;
  const g = esame(dir, vecchio, mostrati, miei);
  return a.f !== null && g.f !== null && [...a.f].every(n => g.f.has(n));
}
