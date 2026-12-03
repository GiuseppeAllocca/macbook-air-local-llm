// Lettura a gradini di una notte di cascata (PIANO-2026-11-16.md 5.6; PIANO-2026-11-17.md sezioni 3, 5 e 8), senza GPU.
// Scritta il 17/11 prima della notte V, così la lettura della V è fissata prima di vedere i dati. Non cambia niente: scrive solo
// le cartelle dei profili accanto alla cascata e stampa.
//   gradini: base · strato 0 (sempre la greedy) · leggero (agente se la greedy non passa i visibili) · casa (strati 0 e 1) ·
//            finale senza 27B · finale con 27B (se c'è la passata del 27B)
//   per ognuno: risolti, guadagnati e persi sulla base (con i nomi), McNemar esatto, secondi a compito, rapporto col tempo della base;
//   criterio 5.6 (scritto prima): profilo notte = finale, guadagnati − persi ≥ 10% dei compiti e p < 0,05 e ≤ 420 s a compito;
//   profilo casa = casa, stessa soglia e ≤ 1,5 volte i secondi a compito della base;
//   frasi della sezione 8 (scritte prima): 0 persi e almeno la soglia → «confermato»; 0 persi e meno → «stessa direzione, non
//   dimostrato con N compiti»; qualche perso → si scrive così, con quali. Le frasi sono scritte per 60 compiti: usare per
//   qualunque N la soglia del criterio (10%: 6 su 60, 12 su 120) è una mia estensione (Opus, 17/11), da far confermare.
//   Con 0 guadagnati e 0 persi nessuna frase vale. Se un gradino ha meno compiti della base: «DATO INCOMPLETO», nessun verdetto.
//   Con --pmset e --passate: i compiti toccati da un sonno del Mac (sulla V si rifanno una volta e si riportano tutti e due gli esiti).
// uso: COMPITI=strumenti/banco/nuovi node strumenti/leggi-gradini.mjs --base <cartella o banco.txt>[,...] --cascata <C> [--27b <Q> --elenco27 <ELENCO.txt>]
//        [--pmset <pmset-log.txt> --passate <p1>,<p2>...]
//      node strumenti/leggi-gradini.mjs --prova      (rilegge la notte S2 in una cartella temporanea: deve ridare i numeri del 17/11)
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { leggi, mcnemar } from './confronta.mjs';
import { esitoFinale } from './harness/esito-finale.mjs';
import { leggero } from './harness/leggero.mjs';
import { leggiSicuro } from './banco/prova.mjs';

const unisci = lista => Object.assign({}, ...lista.split(',').map(leggi));   // più passate della base (es. -ts e -py) in una

export function gradini({ base, C, Q, elenco27 }) {
  // con il 27B serve il suo elenco: esito-finale tratta un compito senza consegna del 27B come «27B non preso», quindi una passata
  // parziale darebbe comunque 60 righe e nessun «DATO INCOMPLETO» (buco visto il 17/11 alle 08:25)
  if (Q && !elenco27) throw new Error('con --27b serve --elenco27 <ELENCO.txt del 27B>');
  const manca27 = Q ? fs.readFileSync(elenco27, 'utf8').split('\n').filter(Boolean).filter(n => !fs.existsSync(path.join(Q, n, 'giudizio'))) : [];
  const B = unisci(base), N = Object.keys(B).length, c = C.replace(/\/$/, ''), soglia = Math.ceil(N / 10);
  const sb = Object.values(B).reduce((a, x) => a + x.secondi, 0) / N;
  const misura = (nome, dir) => {
    const P = leggi(dir), comuni = Object.keys(B).filter(k => P[k]);
    const guad = comuni.filter(k => P[k].ok && !B[k].ok), persi = comuni.filter(k => !P[k].ok && B[k].ok);
    const sec = comuni.reduce((a, k) => a + P[k].secondi, 0) / comuni.length;
    return { nome, dir, N: comuni.length, ok: comuni.filter(k => P[k].ok).length, guad, persi, p: mcnemar(guad.length, persi.length), sec, x: sec / sb };
  };
  const righe = [{ nome: 'base', ok: Object.values(B).filter(x => x.ok).length, N, sec: sb }];
  righe.push(misura('strato 0', leggero(C, c + '-strato0', { agente: false }).uscita));
  righe.push(misura('leggero', leggero(C).uscita));
  const e0 = esitoFinale(C, null);   // -casa (non dipende dal 27B) e -finale senza 27B
  righe.push(misura('casa', e0.uscite.casa));
  if (Q) {
    // la finale senza 27B si sposta (mai sovrascritta né cancellata), poi esito-finale riscrive -finale con il 27B
    const senza = c + '-finale-senza27b-lettura';
    if (fs.existsSync(senza)) throw new Error(`${senza} esiste già: spostala a mano prima di rileggere`);
    fs.renameSync(e0.uscite.finale, senza);
    righe.push(misura('finale senza 27B', senza));
    righe.push(misura('finale con 27B', esitoFinale(C, Q).uscite.finale));
  } else righe.push(misura('finale', e0.uscite.finale));
  const g = giudizi(righe, N, sb);
  if (manca27.length) g.unshift(`DATO INCOMPLETO: al 27B mancano ${manca27.length} compiti del suo elenco (${manca27.join(' ')}); nessun verdetto sul profilo notte`);
  return { N, soglia, righe, impronte: impronte(base, C), giudizi: manca27.length ? [g[0], g.at(-1)] : g };
}

// criterio 5.6 e frasi della sezione 8; nessun verdetto se un gradino ha meno compiti della base (riga tagliata = dato incompleto)
export function giudizi(righe, N, sb) {
  const soglia = Math.ceil(N / 10), corte = righe.filter(r => r.N < N);
  if (corte.length) return [`DATO INCOMPLETO: ${corte.map(r => `${r.nome} ${r.N}/${N}`).join(', ')}; nessun verdetto (criterio e frasi valgono solo sui compiti tutti)`];
  const giudica = (r, tetto, cosa) => {
    const netti = r.guad.length - r.persi.length, crit = netti >= soglia && r.p < 0.05 && tetto(r);
    const frase = r.persi.length ? `persi ${r.persi.length}: ${r.persi.join(', ')}` : r.guad.length >= soglia ? '«confermato»'
      : r.guad.length ? `«stessa direzione, non dimostrato con ${N} compiti»` : 'nessuna frase scritta prima vale (0 guadagnati, 0 persi)';
    return `${cosa}: criterio 5.6 ${crit ? 'RIUSCITO' : 'non riuscito'} (netti ${netti} su soglia ${soglia}, p = ${r.p.toFixed(3)}, ${Math.round(r.sec)} s a compito); frase: ${frase}`;
  };
  const casa = righe.find(r => r.nome === 'casa'), fin = righe.at(-1);
  return [giudica(fin, r => r.sec <= 420, 'profilo notte'), giudica(casa, r => r.sec <= 1.5 * sb, 'profilo casa')];
}

// primo passo della lettura S2 (16/11): il primo tentativo della greedy (greedy/g1c1) deve essere identico a quello della base;
// si controlla solo con le passate vere della base (cartelle con i compiti), non con un banco.txt unito
export function impronte(base, C) {
  const dirs = base.split(',').filter(b => fs.statSync(b).isDirectory() && fs.readdirSync(b).some(n => /^\d{3}-/.test(n)));
  if (!dirs.length) return 'impronte g1c1: non controllabili (la base data non ha le cartelle dei compiti)';
  const sol = d => fs.existsSync(d) ? fs.readdirSync(d).find(f => /^soluzione\./.test(f)) : null;
  let n = 0; const diverse = [];
  for (const t of fs.readdirSync(C).filter(n => /^\d{3}-/.test(n))) {
    const g = path.join(C, t, 'greedy', 'g1c1'), b = dirs.map(d => path.join(d, t, 'g1c1')).find(d => sol(d));
    if (!b || !sol(g)) continue;
    // g1c1: cartelle dove ha girato il codice del modello, solo file regolari (2026-12-02)
    n++; if (leggiSicuro(path.join(g, sol(g))) !== leggiSicuro(path.join(b, sol(b)))) diverse.push(t);
  }
  return `impronte g1c1 uguali alla base: ${n - diverse.length}/${n}${diverse.length ? `; DIVERSE (da guardare prima di leggere): ${diverse.join(' ')}` : ''}`;
}

export function stampa({ N, righe, giudizi, impronte }) {
  const out = [`compiti ${N}`];
  for (const r of righe) out.push(r.guad ? `${r.nome}: ${r.ok}/${r.N}, +${r.guad.length} −${r.persi.length}, p = ${r.p.toFixed(3)}, ${Math.round(r.sec)} s a compito (x${r.x.toFixed(2)})` +
    `${r.guad.length ? `; guadagnati ${r.guad.join(' ')}` : ''}${r.persi.length ? `; persi ${r.persi.join(' ')}` : ''}  [${r.dir}]` : `${r.nome}: ${r.ok}/${r.N}, ${Math.round(r.sec)} s a compito`);
  return [...out, impronte, ...giudizi].join('\n');
}

const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
if (process.argv[2] === '--prova') {
  // rilettura della notte S2 dentro una cartella temporanea (collegamenti alle cartelle vere: niente scritto in misure/)
  const assert = (await import('node:assert/strict')).default, R = path.resolve(import.meta.dirname, '..');
  const T = fs.mkdtempSync(path.join(os.tmpdir(), 'gradini-prova-')), C = path.join(T, 's2-cascata');
  fs.symlinkSync(path.join(R, 'misure/1116-2214-s2-cascata'), C);
  process.env.COMPITI ??= path.join(R, 'strumenti/banco/nuovi');
  const g = gradini({ base: ['misure/1115-1916-nuovo-ts-sviluppo', 'misure/1115-2233-nuovo-py-sviluppo'].map(d => path.join(R, d)).join(','), C, Q: path.join(R, 'misure/1117-0131-s2-27b'), elenco27: path.join(R, 'strumenti/elenco-s2-27b-11170128/ELENCO.txt') });
  const n = Object.fromEntries(g.righe.map(r => [r.nome, r.ok]));
  assert.deepEqual(n, { base: 45, 'strato 0': 47, leggero: 49, casa: 49, 'finale senza 27B': 52, 'finale con 27B': 53 });
  assert.match(g.impronte, /uguali alla base: 60\/60$/);
  assert.ok(g.righe.every(r => !r.persi?.length), 'nessun gradino perde compiti sulla notte S2');
  assert.match(g.giudizi[0], /RIUSCITO.*«confermato»/); assert.match(g.giudizi[1], /non riuscito/);
  // giudizi su righe finte: un gradino corto → nessun verdetto; 0 guadagnati e 0 persi → nessuna frase
  const r = (nome, N, guad = [], persi = []) => ({ nome, N, guad, persi, p: mcnemar(guad.length, persi.length), sec: 100 });
  assert.match(giudizi([r('base', 60), r('casa', 60), r('finale', 58, ['a', 'b', 'c', 'd', 'e', 'f', 'g'])], 60, 50)[0], /^DATO INCOMPLETO: finale 58\/60/);
  assert.match(giudizi([r('base', 60), r('casa', 60), r('finale', 60)], 60, 50)[0], /nessuna frase scritta prima vale/);
  assert.match(giudizi([r('base', 60), r('casa', 60, ['a']), r('finale', 60, ['a'], ['b'])], 60, 50)[0], /persi 1: b/);
  // 27B parziale: un compito dell'elenco senza consegna → DATO INCOMPLETO sul profilo notte (cartella nuova: -finale-senza27b-lettura esiste)
  const C2 = path.join(T, 's2b-cascata'), el2 = path.join(T, 'el.txt'); fs.symlinkSync(path.join(R, 'misure/1116-2214-s2-cascata'), C2);
  fs.writeFileSync(el2, fs.readFileSync(path.join(R, 'strumenti/elenco-s2-27b-11170128/ELENCO.txt'), 'utf8') + '999-non-fatto.py\n');
  const g2 = gradini({ base: ['misure/1115-1916-nuovo-ts-sviluppo', 'misure/1115-2233-nuovo-py-sviluppo'].map(d => path.join(R, d)).join(','), C: C2, Q: path.join(R, 'misure/1117-0131-s2-27b'), elenco27: el2 });
  assert.match(g2.giudizi[0], /^DATO INCOMPLETO: al 27B mancano 1 compiti .*999-non-fatto/); assert.match(g2.giudizi[1], /^profilo casa/); assert.equal(g2.giudizi.length, 2);
  assert.throws(() => gradini({ base: 'x', C: C2, Q: 'y' }), /serve --elenco27/);
  console.log(stampa(g)); fs.rmSync(T, { recursive: true });
  console.log('prova di leggi-gradini.mjs: OK');
} else if (arg('--cascata') && arg('--base')) {
  const g = gradini({ base: arg('--base'), C: arg('--cascata'), Q: arg('--27b'), elenco27: arg('--elenco27') });
  console.log(stampa(g));
  if (arg('--pmset') && arg('--passate')) {   // i compiti toccati da un sonno: sulla V si rifanno una volta, e si riportano tutti e due gli esiti
    const { sonni, intervalli, sporchi, leggiPassata } = await import('./sonni.mjs');
    const ss = sonni(fs.readFileSync(arg('--pmset'), 'utf8'));
    const sp = arg('--passate').split(',').flatMap(p => sporchi(intervalli(leggiPassata(p)), ss).filter(x => x.sonni).map(x => `${x.nome} (${p}, dormito ${x.dormitoS} s)`));
    console.log(`compiti toccati da un sonno del Mac: ${sp.length ? sp.join('; ') : 'nessuno'}`);
  }
} else console.error('uso: COMPITI=strumenti/banco/nuovi node strumenti/leggi-gradini.mjs --base <A>[,<A2>] --cascata <C> [--27b <Q>]   …   --prova');
