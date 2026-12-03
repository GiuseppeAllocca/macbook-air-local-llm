// Banco dei segnali (PIANO-2026-11-16.md, sezione 5.3): controlli che dicono se una consegna che passa i test visibili è sospetta.
// Le richieste e gli esecutori stanno qui e li importa anche cascata2.mjs, così la passata dal vivo usa gli stessi testi misurati qui.
// Tre segnali:
//   test      il modello scrive test dalla sola consegna (TypeScript: testo di test-indipendenti.mjs; Python: lo stesso con unittest);
//             scatta se la soluzione ne fallisce qualcuno;
//   input     il modello scrive solo genera(seme), 50 input validi; scatta se la soluzione va in errore su uno di essi (a), oppure,
//             nei compiti di modifica, se dà su tutti lo stesso risultato del codice di partenza (b, correzione nulla);
//             (c) disaccordo con una seconda soluzione: solo riportato;
//   rilettura il modello rilegge consegna e soluzione e dà un controesempio {input, atteso}; scatta solo se il codice, eseguito,
//             non dà «atteso».
// Ogni esito è 'scatta', 'no' oppure 'nv' (non valutabile: risposta troncata, file che non gira, JSON illeggibile).
// Tutto si esegue nella sandbox del giudice (prova() di prova.mjs) con un file di test costruito qui: i confronti stanno dentro
// quel file, e si leggono solo i nomi dei test falliti.
// uso (server acceso, da una riga ESEGUI della coda; si ferma da solo con strumenti/coda.ferma o dopo MINUTI, riprende dai file già scritti):
//   COMPITI=strumenti/banco/nuovi ELENCO=<file> node strumenti/harness/segnali.mjs test|input <uscita>
//   ... CONSEGNE=<passata>:<passata> node strumenti/harness/segnali.mjs rilettura <uscita>
//   ... node strumenti/harness/segnali.mjs valuta <uscita test> <uscita input> <uscita rilettura> <passata>[:<passata>...] [<passate 27B>]
//   node strumenti/harness/prova-segnali.mjs      prova senza modello e senza porta
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { prova, estrai, visibili, compiti, falliti, py, scriviSicuro, leggiSicuro } from '../banco/prova.mjs';
import { scegli, nonPeggio } from './scelta.mjs';

const RADICE = path.resolve(import.meta.dirname, '../..');
export const nomeFunzione = test => (test.match(/import \{([^}]*)\} from '\.\/soluzione\.ts'/)?.[1] ?? test.match(/^from soluzione import (\w+)/m)?.[1] ?? '').trim();
// compito di modifica: la consegna contiene il codice di partenza (vale per tutti e due i lotti, che hanno numeri diversi)
export const modifica = testo => /^## Codice da modificare/m.test(testo);
// codice di partenza dei compiti di modifica: il blocco di codice dopo «## Codice da modificare» nella consegna
export const partenza = testo => testo.split(/^## Codice da modificare/m)[1]?.match(/```\w*\n([\s\S]*?)```/)?.[1] ?? null;
const ling = test => py(test) ? 'Python' : 'TypeScript';

// --- richieste ---
// test: TypeScript identico a test-indipendenti.mjs (misurato il 15: 12/21 scoperte); ragionamento acceso come lì (nessun interruttore)
// mostrati = test visibili (visibili(test)): le richieste non vedono mai i blocchi nascosti
export function richiestaTest(testo, mostrati) {
  const corpo = py(mostrati)
    ? 'Questa è la consegna di un compito di programmazione in Python. La soluzione non la vedi.\n' +
      'Scrivi il file di test che una soluzione giusta deve passare: un test breve per ogni regola della consegna, una decina in tutto. ' +
      'Usa lo stesso formato dei test di esempio qui sotto: import unittest, from soluzione import ..., una sola classe unittest.TestCase con soli metodi test_..., e in fondo if __name__ == "__main__": unittest.main(). Rispondi solo con il file, in un unico blocco ```python.\n\n' +
      `Consegna:\n\n${testo.trim()}\n\nTest di esempio:\n\n\`\`\`python\n${mostrati.trim()}\n\`\`\``
    : 'Questa è la consegna di un compito di programmazione in TypeScript. La soluzione non la vedi.\n' +
      'Scrivi il file miei.test.ts con i test che una soluzione giusta deve passare: un test breve per ogni regola della consegna, una decina in tutto. ' +
      'Usa lo stesso formato dei test di esempio qui sotto (node:test, node:assert/strict, import da \'./soluzione.ts\'). Rispondi solo con il file, in un unico blocco ```ts.\n\n' +
      `Consegna:\n\n${testo.trim()}\n\nTest di esempio:\n\n\`\`\`ts\n${mostrati.trim()}\n\`\`\``;
  return { messages: [{ role: 'user', content: corpo }], temperature: 0, max_tokens: 6000 };
}

export function richiestaInput(testo, mostrati) {
  const nome = nomeFunzione(mostrati), p = py(mostrati);
  const firma = p ? 'def genera(seme)' : 'export function genera(seme: number)';
  const corpo = `Questa è la consegna di un compito di programmazione in ${ling(mostrati)}. Non scrivere la soluzione.\n` +
    `Scrivi solo la funzione \`${firma}\`, che restituisce una lista di 50 input validi per ${nome}: ogni elemento è l'unico argomento da passare a ${nome}. ` +
    'Rispetta tutti i vincoli della consegna sugli input. Input piccoli, come quelli dei test di esempio. Mescola casi normali e casi limite: vuoti, minimi, massimi, pareggi, valori ripetuti, e i casi particolari che la consegna nomina. ' +
    `Usa solo il seme per la casualità (un generatore lineare congruenziale scritto da te), niente librerie esterne. Rispondi solo con il codice, in un unico blocco \`\`\`${p ? 'python' : 'ts'}.\n\n` +
    `Consegna:\n\n${testo.trim()}\n\nTest di esempio (per il formato degli input):\n\n\`\`\`${p ? 'python' : 'ts'}\n${mostrati.trim()}\n\`\`\``;
  return { messages: [{ role: 'user', content: corpo }], temperature: 0, max_tokens: 3000, chat_template_kwargs: { enable_thinking: false } };
}

export function richiestaRilettura(testo, mostrati, codice) {
  const nome = nomeFunzione(mostrati), p = py(mostrati);
  const corpo = 'Ecco la consegna di un compito di programmazione e una soluzione proposta. Controlla con cura se la soluzione rispetta ogni regola della consegna, soprattutto i casi limite che la consegna nomina.\n' +
    `Se trovi un input su cui la soluzione sbaglia, rispondi solo con un blocco \`\`\`json con {"input": <l'unico argomento da passare a ${nome}, in JSON>, "atteso": <il risultato giusto secondo la consegna, in JSON>}. Se la soluzione è giusta, rispondi solo: A POSTO.\n\n` +
    `Consegna:\n\n${testo.trim()}\n\nSoluzione proposta (soluzione.${p ? 'py' : 'ts'}):\n\n\`\`\`${p ? 'python' : 'ts'}\n${codice.trim()}\n\`\`\``;
  return { messages: [{ role: 'user', content: corpo }], temperature: 0, max_tokens: 4000 };
}

// --- esecutori: { esito: 'scatta' | 'no' | 'nv', perche } ---
const troncata = j => !j?.choices?.[0] || j.choices[0].finish_reason === 'length';

export function eseguiTest(dir, codice, miei) {
  if (!miei?.trim()) return { esito: 'nv', perche: 'nessun test' };
  const r = prova(dir, codice, miei), f = falliti(r, miei);
  if (r.ok) return { esito: 'no', falliti: 0, totale: r.pass };
  return f === null ? { esito: 'nv', perche: 'i test non girano' } : { esito: 'scatta', perche: [...f].join(', '), falliti: f.size, totale: r.pass + r.fail, out: r.out.slice(-2000) };
}

// file di test per gli input generati: genera e gli altri moduli stanno nella stessa cartella, importati dentro i test
// (un genera rotto fa fallire «genera», non tutto il file). altro = codice da confrontare (partenza o seconda soluzione).
function fileInput(test, altro) {
  const nome = nomeFunzione(test);
  if (py(test)) return `import unittest, copy\nfrom soluzione import ${nome}\n\ndef ingressi():\n    from genera import genera\n    g = genera(1)\n    assert isinstance(g, list) and g\n    return g\n\n` +
    `def esito(f, x):\n    try:\n        return ('ok', f(copy.deepcopy(x)))\n    except Exception as e:\n        return ('errore', type(e).__name__)\n\n` +
    `class Prova(unittest.TestCase):\n    def test_genera(self):\n        ingressi()\n\n    def test_errori(self):\n        for x in ingressi():\n            ${nome}(copy.deepcopy(x))\n` +
    (altro ? `\n    def test_altro(self):\n        from altro import ${nome}\n\n    def test_diverso(self):\n        from altro import ${nome} as a\n        self.assertTrue(any(esito(${nome}, x) != esito(a, x) for x in ingressi()))\n` : '') +
    `\nif __name__ == "__main__":\n    unittest.main()\n`;
  return `import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { isDeepStrictEqual } from 'node:util';\nimport { ${nome} } from './soluzione.ts';\n` +
    `async function ingressi() { const { genera } = await import('./genera.ts'); const g = genera(1); assert.ok(Array.isArray(g) && g.length > 0); return g; }\n` +
    `function esito(f, x) { try { return ['ok', f(structuredClone(x))]; } catch (e) { return ['errore', e?.constructor?.name]; } }\n` +
    `test('genera', async () => { await ingressi(); });\n` +
    `test('errori', async () => { for (const x of await ingressi()) ${nome}(structuredClone(x)); });\n` +
    (altro ? `test('altro', async () => { await import('./altro.ts'); });\ntest('diverso', async () => { const { ${nome}: a } = await import('./altro.ts'); const g = await ingressi(); assert.ok(g.some(x => !isDeepStrictEqual(esito(${nome}, x), esito(a, x)))); });\n` : '');
}

// genera: codice del generatore; altro: codice da confrontare oppure null. Restituisce gli esiti di errori e (se c'è altro) diverso.
export function eseguiInput(dir, codice, test, genera, altro = null) {
  if (!genera?.trim()) return { errori: { esito: 'nv', perche: 'nessun generatore' }, diverso: null };
  const est = py(test) ? '.py' : '.ts';
  fs.mkdirSync(dir, { recursive: true });
  // cartella della prova, dove scrive il codice del modello: vedi scriviSicuro in prova.mjs (2026-12-02)
  scriviSicuro(path.join(dir, 'genera' + est), genera);
  if (altro !== null) scriviSicuro(path.join(dir, 'altro' + est), altro);
  const t = fileInput(test, altro !== null), r = prova(dir, codice, t), f = falliti(r, t);
  const k = n => py(test) ? 'test_' + n : n;
  if (f === null) return { errori: { esito: 'nv', perche: 'il file non gira' }, diverso: altro === null ? null : { esito: 'nv' } };
  if (f.has(k('genera'))) return { errori: { esito: 'nv', perche: 'genera non va' }, diverso: altro === null ? null : { esito: 'nv' } };
  const diverso = altro === null ? null : f.has(k('altro')) ? { esito: 'nv', perche: 'il codice da confrontare non si importa' } : { esito: f.has(k('diverso')) ? 'uguale' : 'diverso' };
  return { errori: { esito: f.has(k('errori')) ? 'scatta' : 'no', out: f.has(k('errori')) ? r.out.slice(-2000) : '' }, diverso };
}

// risposta della rilettura: 'A POSTO' oppure un blocco json { input, atteso }
export function leggiRilettura(testo) {
  const b = [...(testo ?? '').matchAll(/```json\s*\n([\s\S]*?)```/g)].at(-1)?.[1];
  if (!b) return /A POSTO/.test(testo ?? '') ? { aPosto: true } : null;
  try { const j = JSON.parse(b); return 'input' in j && 'atteso' in j ? j : null; } catch { return null; }
}

export function eseguiRilettura(dir, codice, test, risposta) {
  const c = leggiRilettura(risposta);
  if (!c) return { esito: 'nv', perche: 'risposta illeggibile' };
  if (c.aPosto) return { esito: 'no' };
  const nome = nomeFunzione(test), dati = JSON.stringify(JSON.stringify(c));
  const t = py(test)
    ? `import unittest, copy, json\nfrom soluzione import ${nome}\nC = json.loads(${dati})\n\nclass Prova(unittest.TestCase):\n    def test_controesempio(self):\n        self.assertEqual(${nome}(copy.deepcopy(C["input"])), C["atteso"])\n\nif __name__ == "__main__":\n    unittest.main()\n`
    : `import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { ${nome} } from './soluzione.ts';\nconst C = JSON.parse(${dati});\ntest('controesempio', () => { assert.deepEqual(${nome}(structuredClone(C.input)), C.atteso); });\n`;
  const r = prova(dir, codice, t), f = falliti(r, t);
  if (r.ok) return { esito: 'no', perche: 'il controesempio non regge' };
  return f === null ? { esito: 'nv', perche: 'il file non gira' } : { esito: 'scatta', out: r.out.slice(-2000) };
}

// --- generazione (server acceso) ---
export function chiedi(corpo) {
  const r = spawnSync('curl', ['-s', '--max-time', '900', 'http://127.0.0.1:8080/v1/chat/completions', '-H', 'Content-Type: application/json', '-d', '@-'],
    { input: JSON.stringify(corpo), encoding: 'utf8', maxBuffer: 1 << 26 });
  try { const j = JSON.parse(r.stdout); return j.choices ? j : null; } catch { return null; }
}

function consegna(nome, sol) {
  for (const P of (process.env.CONSEGNE ?? '').split(':').filter(Boolean)) {
    const f = path.join(P, nome, 'giudizio', sol);
    if (fs.existsSync(f)) return { codice: leggiSicuro(f) ?? '', giusta: (fs.readFileSync(path.join(P, 'banco.txt'), 'utf8').split('\n').find(r => r.startsWith(nome + ' ')) ?? '').split(' ')[1] === 'OK' };   // la seconda colonna: «visibili=OK» in fondo alla riga non conta   // 2026-12-02: senza seguire collegamenti
  }
  return null;
}

function genera(tipo, out) {
  const lista = compiti();
  if (!process.env.VERIFICA && lista.some(c => parseInt(c.nome) % 2 === 0)) { console.log('elenco con compiti pari (metà di verifica): mi fermo. Serve VERIFICA=1.'); process.exit(1); }
  fs.mkdirSync(out, { recursive: true });
  const minuti = Number(process.env.MINUTI ?? (tipo === 'rilettura' ? 95 : 70)), fine = Date.now() + minuti * 60000   // sotto i massimi delle righe (75 e 100)
  // di notte non si va oltre le 06:55: la coda si chiude alle 07:00 e il suo sorvegliante non ferma questo script
  const ora = new Date(), alle655 = new Date(ora); alle655.setHours(6, 55, 0, 0);
  const limite = ora.getHours() < 7 ? Math.min(fine, alle655.getTime()) : fine;
  const ferma = path.join(RADICE, 'strumenti/coda.ferma');
  // rilettura: prima le 60 consegne del MoE, poi i riferimenti, poi sbagliata1 (180 richieste possono superare il tempo)
  const lavori = tipo === 'rilettura'
    ? ['moe', 'rif', 'sbagliata1'].flatMap(chi => lista.map(c => ({ c, chi })))
    : lista.map(c => ({ c, chi: tipo }));
  let fatti = 0, saltati = 0;
  for (const { c, chi } of lavori) {
    const f = path.join(out, `${c.nome}.${chi}.json`);
    if (fs.existsSync(f)) { saltati++; continue; }
    if (fs.existsSync(ferma)) { console.log('coda.ferma: mi fermo'); break; }
    if (Date.now() > limite) { console.log(`tempo finito (${minuti} minuti): mi fermo`); break; }
    let corpo;
    if (tipo === 'test') corpo = richiestaTest(c.testo, visibili(c.test));
    else if (tipo === 'input') corpo = richiestaInput(c.testo, visibili(c.test));
    else {
      const codice = chi === 'rif' ? c.rif : chi === 'moe' ? consegna(c.nome, c.sol)?.codice
        : fs.readFileSync(path.join(process.env.COMPITI, `${c.nome.replace(/\.(ts|py)$/, '')}.sbagliata1.${py(c.test) ? 'py' : 'ts'}`), 'utf8');
      if (codice == null) { console.log(`${c.nome}: consegna del MoE non trovata in CONSEGNE`); continue; }
      corpo = richiestaRilettura(c.testo, visibili(c.test), codice);
    }
    const t0 = Date.now(), j = chiedi(corpo);
    // server spento (per esempio dalla guardia): non si scrive niente, così una ripresa rifà questo compito e i successivi
    if (!j) { console.log(`${c.nome} ${chi}: il server non risponde, mi fermo`); process.exit(1); }
    fs.writeFileSync(f, JSON.stringify(j));
    // i test anche come file, con il nome che cercano compiti(), sceglie-greedy-agente.mjs ed elenco-cascata.mjs (<compito>.test.ts|py)
    if (tipo === 'test' && testo(j)) fs.writeFileSync(path.join(out, c.miei), testo(j));
    fatti++;
    console.log(`${c.nome} ${chi} ${j?.timings?.predicted_n ?? 0} token ${j?.choices?.[0]?.finish_reason ?? 'errore'} ${Math.round((Date.now() - t0) / 1000)} s`);
  }
  console.log(`fatte ${fatti} richieste, già presenti ${saltati}, in tutto ${lavori.length}`);
}

// --- valutazione (senza GPU) ---
export function testo(j) { return troncata(j) ? null : estrai(j.choices[0].message.content ?? ''); }

function valuta([T, I, R, consegne, ventisette]) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'segnali-'));
  const lista = compiti(), leggiJ = (d, n) => { const f = d && path.join(d, n); return f && fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null; };
  process.env.CONSEGNE = consegne;
  const righe = []; let k = 0;
  const nuovo = () => path.join(tmp, String(k++));
  for (const c of lista) {
    const est = py(c.test) ? 'py' : 'ts', base = c.nome.replace(/\.(ts|py)$/, ''), mostrati = visibili(c.test);
    const sol = [{ chi: 'rif', codice: c.rif, giusta: true }];
    for (const s of ['sbagliata1', 'sbagliata2', 'sbagliata3']) sol.push({ chi: s, codice: fs.readFileSync(path.join(process.env.COMPITI, `${base}.${s}.${est}`), 'utf8'), giusta: false });
    const m = consegna(c.nome, c.sol); if (m) sol.push({ chi: 'moe', ...m });
    // seconde soluzioni dagli stadi dopo (27B, agente): la prima trovata serve al disaccordo, tutte dicono se il compito è recuperabile
    // nell'ordine degli stadi della cascata (agente, poi 27B): servono anche al conto da capo a fondo
    let q27 = null, recuperabile = false; const dopo = [];
    for (const P of (ventisette ?? '').split(':').filter(Boolean)) { const f = path.join(P, c.nome, 'giudizio', c.sol); if (fs.existsSync(f)) { const q = leggiSicuro(f) ?? ''; q27 ??= q; const ok = prova(nuovo(), q, c.test).ok; recuperabile ||= ok; dopo.push({ da: path.basename(P), codice: q, giusta: ok }); } }   // 2026-12-02: senza seguire collegamenti
    const jT = leggiJ(T, `${c.nome}.test.json`), jI = leggiJ(I, `${c.nome}.input.json`), jR = leggiJ(R, `${c.nome}.moe.json`);
    const miei = testo(jT), gen = testo(jI);
    // secondi di generazione per compito (lettura del prompt più scrittura), come li vedrebbe la cascata
    const sec = j => j?.timings ? ((j.timings.prompt_ms ?? 0) + (j.timings.predicted_ms ?? 0)) / 1000 : null;
    const part = modifica(c.testo) ? partenza(c.testo) : null;
    for (const s of sol) {
      s.vis = prova(nuovo(), s.codice, mostrati).ok;
      const et = eseguiTest(nuovo(), s.codice, miei); s.test = et.esito; s.testFalliti = et.falliti ?? null; s.testTotale = et.totale ?? null;
      const ei = eseguiInput(nuovo(), s.codice, c.test, gen, part);
      s.errori = ei.errori.esito; s.partenza = ei.diverso?.esito ?? null;
      if (q27 !== null && s.chi === 'moe') s.disaccordo27 = eseguiInput(nuovo(), s.codice, c.test, gen, q27).diverso?.esito ?? null;
      const rr = ['moe', 'rif', 'sbagliata1'].includes(s.chi) ? leggiJ(R, `${c.nome}.${s.chi}.json`) : null;
      s.rilettura = rr ? (troncata(rr) ? 'nv' : eseguiRilettura(nuovo(), s.codice, c.test, rr.choices[0].message.content)) .esito ?? 'nv' : null;
    }
    // potere del generatore: separa il riferimento dalle sbagliate che passano i visibili?
    const separa = gen ? sol.filter(s => s.chi.startsWith('sbagliata') && s.vis).map(s => eseguiInput(nuovo(), c.rif, c.test, gen, s.codice).diverso?.esito) : [];
    const ctx = { mostrati, miei, gen, part, rilettura: jR && !troncata(jR) ? jR.choices[0].message.content : null, test: c.test };
    righe.push({ nome: c.nome, recuperabile, dopo, ctx, secondi: { test: sec(jT), input: sec(jI), rilettura: sec(jR) }, sol, separa, partenzaUguale1: part !== null ? part.trim() === sol[1].codice.trim() : null });
  }
  fs.rmSync(tmp, { recursive: true });
  // tabella per segnale
  const ab = s => [s.errori, s.partenza === 'uguale' ? 'scatta' : s.partenza === 'diverso' ? 'no' : s.partenza];
  const segnali = { test: s => s.test,
    'test, almeno 2 falliti': s => s.test === 'scatta' ? (s.testFalliti >= 2 ? 'scatta' : 'no') : s.test,
    'input (a o b)': s => { const v = ab(s).filter(x => x !== null); return v.includes('scatta') ? 'scatta' : v.includes('nv') ? 'nv' : 'no'; },
    'input-errori': s => s.errori, 'input-partenza': s => s.partenza === null ? null : s.partenza === 'uguale' ? 'scatta' : s.partenza === 'nv' ? 'nv' : 'no', rilettura: s => s.rilettura };
  const gruppi = {
    'falliti veri (consegna MoE sbagliata che passa i visibili)': x => x.chi === 'moe' && !x.giusta && x.vis,
    'falliti veri che uno stadio dopo risolve': (x, r) => x.chi === 'moe' && !x.giusta && x.vis && r.recuperabile,
    'sbagliate del banco che passano i visibili': x => x.chi.startsWith('sbagliata') && x.vis,
    'riferimenti': x => x.chi === 'rif',
    'consegne MoE giuste': x => x.chi === 'moe' && x.giusta,
  };
  const out = [];
  for (const [nomeS, f] of Object.entries(segnali)) {
    out.push(`\n== ${nomeS}`);
    for (const [g, filtro] of Object.entries(gruppi)) {
      const v = righe.flatMap(r => r.sol.filter(x => filtro(x, r)).map(s => ({ r: r.nome, e: f(s) }))).filter(x => x.e !== null);
      const n = e => v.filter(x => x.e === e).length;
      out.push(`  ${g}: scatta ${n('scatta')}/${v.length}, nv ${n('nv')}${g.startsWith('falliti') ? ' — ' + v.filter(x => x.e === 'scatta').map(x => parseInt(x.r)).join(' ') : ''}`);
    }
  }
  // da capo a fondo: la consegna del MoE passa allo stadio dopo se non passa i visibili o se il segnale scatta; ogni stadio
  // (agente, poi 27B) la sostituisce solo con la regola a coppie (test) o con «il controllo non scatta più e non peggiora» (input, rilettura).
  // Si contano i cambi buoni (finale giusta, MoE sbagliata) e cattivi (il contrario).
  const tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), 'segnali-fine-')); let q = 0;
  const scatta = (nomeS, r, codice) => {
    const d = path.join(tmp2, String(q++)), x = r.ctx;
    if (nomeS.startsWith('test')) { const e = eseguiTest(d, codice, x.miei); return e.esito === 'scatta' && (nomeS === 'test' || e.falliti >= 2); }
    if (nomeS.startsWith('input')) { const e = eseguiInput(d, codice, x.test, x.gen, nomeS === 'input-errori' ? null : x.part);
      return e.errori.esito === 'scatta' || (nomeS !== 'input-errori' && e.diverso?.esito === 'uguale'); }
    if (nomeS === 'rilettura') return x.rilettura ? eseguiRilettura(d, codice, x.test, x.rilettura).esito === 'scatta' : false;
    return false;
  };
  const daCapo = {};
  for (const nomeS of ['test', 'test, almeno 2 falliti', 'input (a o b)', 'rilettura']) {
    const ns = nomeS === 'test, almeno 2 falliti' ? 'test2' : nomeS === 'input (a o b)' ? 'input' : nomeS;
    let buoni = [], cattivi = [], buoniVis = [];
    for (const r of righe) {
      const m = r.sol.find(s => s.chi === 'moe'); if (!m) continue;
      let cur = { codice: m.codice, giusta: m.giusta, vis: m.vis };
      for (const cand of r.dopo) {
        if (cur.vis && !scatta(ns, r, cur.codice)) break;
        const d = path.join(tmp2, String(q++));
        const ok = ns.startsWith('test') || !cur.vis ? scegli(d, cur.codice, cand.codice, r.ctx.mostrati, r.ctx.miei).nuovo
          : !scatta(ns, r, cand.codice) && nonPeggio(d, cur.codice, cand.codice, r.ctx.mostrati, r.ctx.miei);
        if (ok) cur = { codice: cand.codice, giusta: cand.giusta, vis: prova(path.join(tmp2, String(q++)), cand.codice, r.ctx.mostrati).ok };
      }
      if (cur.giusta && !m.giusta) { buoni.push(parseInt(r.nome)); if (m.vis) buoniVis.push(parseInt(r.nome)); } if (!cur.giusta && m.giusta) cattivi.push(parseInt(r.nome));
    }
    daCapo[nomeS] = { buoni, cattivi, buoniVis };
  }
  // coppie del banco, senza GPU: vecchia = riferimento, nuova = una sbagliata che passa i visibili (un cambio accettato è cattivo),
  // e il contrario (un cambio accettato è buono). Il cambio si considera solo se il segnale scatta sulla vecchia.
  const coppie = {};
  for (const nomeS of Object.keys(daCapo)) {
    const ns = nomeS === 'test, almeno 2 falliti' ? 'test2' : nomeS === 'input (a o b)' ? 'input' : nomeS;
    let buoni = 0, cattivi = 0, provate = 0; const quali = [];
    const accetta = (r, vecchio, nuovo) => { const d = path.join(tmp2, String(q++));
      return ns.startsWith('test') ? scegli(d, vecchio, nuovo, r.ctx.mostrati, r.ctx.miei).nuovo : !scatta(ns, r, nuovo) && nonPeggio(d, vecchio, nuovo, r.ctx.mostrati, r.ctx.miei); };
    for (const r of righe) {
      const rif = r.sol.find(x => x.chi === 'rif'), sb = r.sol.filter(x => x.chi.startsWith('sbagliata') && x.vis);
      const sulRif = scatta(ns, r, rif.codice);
      for (const x of sb) {
        provate++;
        if (sulRif && accetta(r, rif.codice, x.codice)) { cattivi++; quali.push(`${parseInt(r.nome)} ${x.chi}`); }
        if (scatta(ns, r, x.codice) && accetta(r, x.codice, rif.codice)) buoni++;
      }
    }
    coppie[nomeS] = { buoni, cattivi, provate, quali };
  }
  fs.rmSync(tmp2, { recursive: true });
  out.push('\ncoppie del banco, senza GPU (riferimento contro sbagliate che passano i visibili, nei due sensi):');
  for (const [k, v] of Object.entries(coppie)) out.push(`  ${k}: cambi buoni ${v.buoni}/${v.provate}, cambi cattivi ${v.cattivi}/${v.provate}${v.quali.length ? ' (' + v.quali.join(', ') + ')' : ''}`);
  out.push('\nda capo a fondo, con le consegne degli stadi dopo date (cambi buoni / cattivi rispetto al MoE):');
  // i compiti in cui il MoE fallisce i visibili passano allo stadio dopo comunque: conta per il controllo solo «buoni con visibili ok»
  for (const [k, v] of Object.entries(daCapo)) out.push(`  ${k}: buoni con visibili ok ${v.buoniVis.length} (${v.buoniVis.join(' ')}), buoni in tutto ${v.buoni.length} (${v.buoni.join(' ')}), cattivi ${v.cattivi.length} (${v.cattivi.join(' ')})`);
  const media = k => { const v = righe.map(r => r.secondi[k]).filter(x => x !== null); return v.length ? `${(v.reduce((a, b) => a + b, 0) / v.length).toFixed(1)} s su ${v.length}` : '-'; };
  out.push(`secondi di generazione a compito: test ${media('test')}, input ${media('input')}, rilettura (consegna MoE) ${media('rilettura')}`);
  const rich = righe.length * 3, pres = righe.flatMap(r => r.sol.filter(s => s.rilettura !== null)).length;
  out.push(`\nrilettura: risposte presenti ${pres} su ${rich} richieste (consegna MoE, riferimento, sbagliata1)`);
  const sep = righe.flatMap(r => r.separa);
  out.push(`\npotere del generatore: separa il riferimento da ${sep.filter(e => e === 'diverso').length} sbagliate su ${sep.length} che passano i visibili (nv ${sep.filter(e => e === 'nv').length})`);
  const pu = righe.filter(r => r.partenzaUguale1 !== null);
  out.push(`codice di partenza estratto dalla consegna = sbagliata1 in ${pu.filter(r => r.partenzaUguale1).length}/${pu.length} compiti di modifica`);
  const d27 = righe.flatMap(r => r.sol.filter(s => s.disaccordo27 != null).map(s => ({ r: r.nome, giusta: s.giusta, vis: s.vis, e: s.disaccordo27 })));
  if (d27.length) out.push(`disaccordo con il 27B (solo riportato): consegne MoE sbagliate con visibili ok ${d27.filter(x => !x.giusta && x.vis && x.e === 'diverso').length}/${d27.filter(x => !x.giusta && x.vis).length}, giuste ${d27.filter(x => x.giusta && x.e === 'diverso').length}/${d27.filter(x => x.giusta).length}`);
  return { righe, testo: out.join('\n') };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, ...arg] = process.argv.slice(2);
  if (['test', 'input', 'rilettura'].includes(cmd) && arg[0]) genera(cmd, arg[0]);
  else if (cmd === 'valuta' && arg.length >= 4) { const v = valuta(arg); console.log(v.testo); if (arg[5]) fs.writeFileSync(arg[5], JSON.stringify(v.righe, null, 1)); }
  else console.log('uso: node strumenti/harness/segnali.mjs test|input|rilettura <uscita> | valuta <test> <input> <rilettura> <passate MoE> [<passate 27B>] [<file json>]');
}
