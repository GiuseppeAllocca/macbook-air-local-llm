// Profilo «leggero» ricostruito dai file di una passata di cascata2.mjs (PIANO-2026-11-17.md, passo 4.1.3), senza GPU.
// Regola: consegna della greedy dello strato 0 (ultimo giro g<n>c1); se non passa i test visibili, la consegna dell'agente
// (agente/lavoro/soluzione.<est>). Tempo: secondi della greedy, più quelli dell'agente solo quando l'agente serve.
// È una ricostruzione, non una passata: nella notte S2 le richieste dei test del modello precedono l'agente e a temperatura 0
// la sequenza delle richieste può cambiare il testo dell'agente.
// Scrive <cascata>-leggero/<compito>/giudizio/<soluzione> e un banco.txt rigiudicato su tutti i test, leggibile da confronta.mjs.
// uso: COMPITI=strumenti/banco/nuovi node strumenti/harness/leggero.mjs <passata cascata>      … leggero.mjs --prova
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { prova, visibili, compiti, py, leggiSicuro } from '../banco/prova.mjs';

// agente: false dà lo strato 0 da solo (sempre la greedy), per la lettura a gradini (leggi-gradini.mjs)
export function leggero(C, uscita = C.replace(/\/$/, '') + '-leggero', { agente: conAgente = true } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'leggero-')), righe = [], conti = { n: 0, ok: 0, agente: 0, secondi: 0, discordi: [] };
  for (const { nome, test, sol } of compiti()) {
    const d = path.join(C, nome); if (!fs.existsSync(path.join(d, 'stadio.json'))) continue;
    conti.n++;
    const st = JSON.parse(fs.readFileSync(path.join(d, 'stadio.json'), 'utf8')), s = st.secondi ?? {};
    const giri = fs.readdirSync(path.join(d, 'greedy')).filter(g => /^g\d+c1$/.test(g)).sort((a, b) => parseInt(a.slice(1)) - parseInt(b.slice(1)));
    // cartelle dove ha girato il codice del modello: solo file regolari (2026-12-02, vedi prova.mjs)
    const greedy = leggiSicuro(path.join(d, 'greedy', giri.at(-1), sol)) ?? '';
    const vis = prova(path.join(tmp, 'v' + nome), greedy, visibili(test)).ok;
    // controllo incrociato con la decisione registrata dalla cascata: deve coincidere
    if (vis === (st.agente === 'la greedy non passa i visibili')) conti.discordi.push(nome);
    const fAg = path.join(d, 'agente', 'lavoro', sol), agente = conAgente && !vis && fs.existsSync(fAg) ? leggiSicuro(fAg) ?? '' : '';
    const codice = agente.trim() ? agente : greedy, sec = (s.greedy ?? 0) + (vis || !conAgente ? 0 : s.agente ?? 0);
    const daAgente = !!agente.trim() && codice === agente;   // non basta codice === agente: greedy e agente vuoti sono uguali
    conti.agente += daAgente ? 1 : 0;
    const ok = prova(path.join(tmp, 't' + nome), codice, test).ok; conti.ok += ok; conti.secondi += sec;
    const g = path.join(uscita, nome, 'giudizio'); fs.mkdirSync(g, { recursive: true }); fs.writeFileSync(path.join(g, sol), codice);
    righe.push(`${nome} ${ok ? 'OK' : 'NO'} - ${sec} 0 - ${daAgente ? 'agente' : 'greedy'}`);
  }
  fs.writeFileSync(path.join(uscita, 'banco.txt'), 'compito esito tentativi secondi token_generati token/s stadio\n' + righe.join('\n') + '\n');
  fs.rmSync(tmp, { recursive: true });
  return { ...conti, uscita };
}

const principale = process.argv[1]?.endsWith('leggero.mjs');   // importato da un altro script: niente riga di comando
if (principale && process.argv[2] === '--prova') {
  // tre compiti finti dai file veri di 243 e 221: la greedy giusta resta anche se l'agente è girato; la greedy sbagliata che passa
  // i visibili resta (il leggero non ha controllo); la greedy che non passa i visibili lascia il posto all'agente, col suo tempo
  const assert = (await import('node:assert/strict')).default;
  const N = path.join(import.meta.dirname, '../banco/nuovi'), T = fs.mkdtempSync(path.join(os.tmpdir(), 'leggero-prova-'));
  const parti = f => fs.readFileSync(path.join(N, f), 'utf8').split(/^--- (?:test|riferimento)\n/m);
  const [, , r221] = parti('221-ordini-di-log-incerti.py.md'), [, , r243] = parti('243-record-utf8-frammentati.py.md');
  const s243 = fs.readFileSync(path.join(N, '243-record-utf8-frammentati.sbagliata1.py'), 'utf8');
  const scrivi = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };
  const C = path.join(T, 'x-cascata'), el = path.join(T, 'el.txt');
  const compito = (nome, giri, agente, st) => {
    giri.forEach((c, i) => scrivi(path.join(C, nome, 'greedy', `g${i + 1}c1`, 'soluzione.py'), c));
    if (agente != null) scrivi(path.join(C, nome, 'agente', 'lavoro', 'soluzione.py'), agente);
    scrivi(path.join(C, nome, 'stadio.json'), JSON.stringify(st));
  };
  // 221: greedy giusta al giro 2 (il giro 1 è vuoto), l'agente è girato per sospetto: non conta né il suo codice né il suo tempo
  compito('221-ordini-di-log-incerti.py', ['', r221], 'x = 1\n', { stadio: 'agente', agente: 'meglio sui test del modello', secondi: { greedy: 10, controllo: 5, agente: 50 } });
  // 243: greedy sbagliata che passa i visibili, agente giusto girato per sospetto: il leggero consegna la greedy e sbaglia
  compito('243-record-utf8-frammentati.py', [s243], r243, { stadio: 'agente', agente: 'meglio sui test del modello', secondi: { greedy: 7, controllo: 3, agente: 40 } });
  fs.writeFileSync(el, '221-ordini-di-log-incerti.py\n243-record-utf8-frammentati.py\n');
  process.env.COMPITI = N; process.env.ELENCO = el;
  let r = leggero(C);
  assert.equal(r.n, 2); assert.equal(r.ok, 1); assert.equal(r.agente, 0); assert.equal(r.secondi, 17); assert.deepEqual(r.discordi, []);
  // 243 con una greedy che non passa i visibili (vuota): entra l'agente, col tempo della greedy più quello dell'agente
  compito('243-record-utf8-frammentati.py', [''], r243, { stadio: 'agente', agente: 'la greedy non passa i visibili', secondi: { greedy: 7, controllo: 0, agente: 40 } });
  r = leggero(C);
  assert.equal(r.ok, 2); assert.equal(r.agente, 1); assert.equal(r.secondi, 10 + 47); assert.deepEqual(r.discordi, []);
  assert.match(fs.readFileSync(path.join(r.uscita, 'banco.txt'), 'utf8'), /^243-record-utf8-frammentati\.py OK - 47 0 - agente$/m);
  // strato 0 da solo: sempre la greedy, senza il tempo dell'agente
  r = leggero(C, path.join(T, 'x-strato0'), { agente: false });
  assert.equal(r.ok, 1); assert.equal(r.agente, 0); assert.equal(r.secondi, 10 + 7);
  fs.rmSync(T, { recursive: true });
  console.log('prova di leggero.mjs: OK');
} else if (process.argv[1]?.endsWith('leggero.mjs') && process.argv[2]) {
  const r = leggero(process.argv[2]);
  console.log(`compiti ${r.n}: leggero ${r.ok}/${r.n}; consegna dell'agente in ${r.agente}; secondi ${r.secondi} (${Math.round(r.secondi / 60)} min)` +
    `${r.discordi.length ? `\nATTENZIONE: visibili ricalcolati diversi dalla decisione della cascata in ${r.discordi.join(', ')}` : ''}\n${r.uscita}`);
}
