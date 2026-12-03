// Contiene parti adattate da Qwen Code 0.26.4 (Apache-2.0, Copyright 2025 Google LLC): vedi THIRD_PARTY_NOTICES.md (aggiunto il 2026-11-30).
// Harness «agente minimo», versione 2: agente.mjs più tre idee prese dal sorgente di Qwen Code 0.26.4 (Apache-2.0),
// vedi diario/studio-qwen-code.md: modifica parziale tollerante, rifiuto delle scritture troncate, stop sui cicli.
// agente.mjs resta com'è: lo usa la serie della sera del 14 novembre.
// Il modello lavora in una cartella con consegna, test visibili e soluzione,
// e usa quattro strumenti: leggere un file, scrivere un file, modificarne un pezzo, lanciare i test. Le chiamate passano dagli strumenti nativi di
// llama-server con tool_choice "required": la grammatica le rende sempre valide. I test girano in sandbox-exec.
// I test nascosti non entrano mai nella cartella: il banco giudica alla fine, come per candidati.mjs.
// uso: HARNESS=strumenti/harness/agente2.mjs BANCO=1 strumenti/prova.sh ...      node strumenti/harness/agente2.mjs --prova
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { estrai, scriviSicuro, leggiSicuro } from '../banco/prova.mjs';

const GREEDY = !!process.env.AGENTE_GREEDY, PASSI = Number(process.env.PASSI ?? 12), CONTESTO = Number(process.env.CONTESTO_MAX ?? 28000), SECONDI = Number(process.env.SECONDI_MAX ?? 900);
const PROFILO = path.join(import.meta.dirname, 'agente.sb');
const campiona = ragiona => ragiona ? { temperature: 0.6, top_p: 0.95, top_k: 20 } : { temperature: 0.7, top_p: 0.8, top_k: 20 };

// comando lanciato in sandbox: rete negata, scritture solo in `lavoro`; 20 s al massimo
export function eseguiChiuso(lavoro, argv) {
  const r = spawnSync('sandbox-exec', ['-f', PROFILO, '-D', `LAVORO=${lavoro}`, '-D', `CASA=${os.homedir()}`, ...argv], { cwd: lavoro, encoding: 'utf8', timeout: 20000 });
  return { ok: r.status === 0, out: r.error ? `Il comando non finisce entro 20 secondi (${r.error.code}).` : (r.stdout + r.stderr) };
}

// nomi di file ammessi: solo file nella cartella di lavoro, niente sottocartelle, niente percorsi assoluti o «..», niente symlink.
// shortcut: niente sottocartelle basta per i compiti del banco; per i repo veri (fase 6) servirà il controllo con realpath sul genitore
function percorso(lavoro, nome) {
  if (typeof nome !== 'string' || !/^[\w][\w.-]*$/.test(nome) || nome.includes('..')) throw new Error(`nome di file non ammesso: ${nome}`);
  const p = path.join(lavoro, nome);
  // lstat senza errore se il file non c'è: vede anche un collegamento pendente, che existsSync darebbe per assente (2026-12-01)
  if (fs.lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`${nome} è un collegamento: non ammesso`);
  return p;
}

// --- modifica parziale (da Qwen Code, utils/editHelper.ts, in piccolo) ---
// Tre passate sempre più tolleranti: uguale; virgolette tipografiche e spazi speciali resi normali; riga per riga
// ignorando gli spazi a fine riga ma mai l'indentazione (cambiarla sposterebbe il codice in un altro blocco).
const EQUIVALENTI = { '\u2018': "'", '\u2019': "'", '\u201C': '"', '\u201D': '"', '\u00A0': ' ', '\u2009': ' ', '\u202F': ' ', '\u2013': '-', '\u2014': '-' };
const normalizza = t => t.replace(/[\u2018\u2019\u201C\u201D\u00A0\u2009\u202F\u2013\u2014]/g, c => EQUIVALENTI[c]);   // un carattere per uno: le posizioni restano
function occorrenze(testo, cerca) { const v = []; for (let i = testo.indexOf(cerca); i !== -1 && cerca; i = testo.indexOf(cerca, i + cerca.length)) v.push([i, i + cerca.length]); return v; }
export function trovaTratti(testo, vecchio) {
  let v = occorrenze(testo, vecchio);
  if (v.length) return v;
  v = occorrenze(normalizza(testo), normalizza(vecchio));
  if (v.length) return v;
  const righe = testo.split('\n'), cerca = vecchio.replace(/\n$/, '').split('\n'), uguale = (a, b) => normalizza(a).trimEnd() === normalizza(b).trimEnd();
  const inizioRiga = []; let pos = 0; for (const r of righe) { inizioRiga.push(pos); pos += r.length + 1; }
  v = [];
  for (let i = 0; i + cerca.length <= righe.length; i++)
    if (cerca.every((c, k) => uguale(righe[i + k], c))) { const ultima = i + cerca.length - 1; v.push([inizioRiga[i], inizioRiga[ultima] + righe[ultima].length]); i = ultima; }
  return v;
}

// --- cicli (da Qwen Code, services/loopDetectionService.ts, in piccolo) ---
// Un contenuto fatto di un blocco ripetuto, come fa Qwen Code (regola del periodo lungo): un pezzo di 50 caratteri che torna
// almeno 5 volte di fila a distanza costante, e un tratto di almeno 1.000 caratteri esattamente periodico con quella distanza.
// Contare le ripetizioni sparse nel file non basta: il codice vero ripete righe di controllo (27-forth: una riga 25 volte)
// e la prima versione dava 15 falsi allarmi su 372 soluzioni salvate il 14 novembre.
export function periodico(testo, lungo = 50, volte = 5, minimo = 1000) {
  const posizioni = new Map();
  for (let i = 0; i + lungo <= testo.length; i++) {
    const pezzo = testo.slice(i, i + lungo);
    if (pezzo.trim()) (posizioni.get(pezzo) ?? posizioni.set(pezzo, []).get(pezzo)).push(i);
  }
  for (const v of posizioni.values()) {
    for (let k = 1, fila = 1; k < v.length; k++) {
      fila = k > 1 && v[k] - v[k - 1] === v[k - 1] - v[k - 2] ? fila + 1 : 2;
      if (fila < volte) continue;
      const d = v[k] - v[k - 1], inizio = v[k - fila + 1], fine = v[k] + lungo;
      if (fine - inizio < minimo) continue;
      let ok = true; for (let x = inizio; x + d < fine && ok; x++) ok = testo[x] === testo[x + d];
      if (ok) return true;
    }
  }
  return false;
}
const RIPETUTE_MAX = 3, TRONCATE_AVVISO = 3;
const MSG_TRONCATA = 'La tua ultima risposta è stata tagliata dal limite di token: la chiamata è stata rifiutata per non scrivere un file a metà. ' +
  'Dividi il lavoro: prima scrivi_file con uno scheletro breve, poi modifica_file per aggiungere un pezzo alla volta.';
const MSG_CICLO = ' ATTENZIONE, CICLO: è già successo più volte. Smetti di mandare lo stesso contenuto lungo: scrivi pezzi più corti.';

const STRUMENTI = [
  { type: 'function', function: { name: 'leggi_file', description: 'Legge un file della cartella di lavoro.', parameters: { type: 'object', properties: { nome: { type: 'string' } }, required: ['nome'] } } },
  { type: 'function', function: { name: 'scrivi_file', description: 'Scrive (o riscrive per intero) un file della cartella di lavoro.', parameters: { type: 'object', properties: { nome: { type: 'string' }, contenuto: { type: 'string' } }, required: ['nome', 'contenuto'] } } },
  { type: 'function', function: { name: 'modifica_file', description: 'Sostituisce un pezzo di un file: vecchio deve comparire una volta sola nel file, copiato così com\'è (spazi e indentazione compresi), con abbastanza righe intorno per essere unico. Leggi il file prima.', parameters: { type: 'object', properties: { nome: { type: 'string' }, vecchio: { type: 'string' }, nuovo: { type: 'string' } }, required: ['nome', 'vecchio', 'nuovo'] } } },
  { type: 'function', function: { name: 'esegui_test', description: 'Lancia i test di prova.test.ts su soluzione.ts e restituisce la fine della loro uscita.', parameters: { type: 'object', properties: {} } } },
  { type: 'function', function: { name: 'fine', description: 'Dichiara il lavoro finito.', parameters: { type: 'object', properties: {} } } },
];
const SISTEMA = `Lavori in una cartella con tre file: consegna.md (il compito), prova.test.ts (i test che vedi; ce ne sono altri nascosti) e soluzione.ts (il file da scrivere).
Usa sempre uno strumento: leggi_file, scrivi_file, modifica_file, esegui_test, fine. prova.test.ts non si può modificare.
scrivi_file vuole il contenuto del file così com'è, senza blocchi \`\`\`. Per correggere un file già scritto usa modifica_file: costa meno che riscriverlo.
Quando i test passano e la soluzione rispetta tutta la consegna, chiama fine.`;

// 2026-12-02: letture e scritture nella cartella di lavoro senza seguire collegamenti (vedi scriviSicuro e leggiSicuro in prova.mjs)
const leggiFile = p => { const t = leggiSicuro(p); if (t === null) throw new Error(`${path.basename(p)} non c'è o non è un file`); return t; };

// esegue una chiamata: restituisce il testo da rimandare al modello (gli errori sono risposte, non eccezioni)
function strumento(lavoro, nome, arg, stato) {
  try {
    if (nome === 'leggi_file') return leggiFile(percorso(lavoro, arg.nome));   // 2026-12-02: senza seguire collegamenti
    if (nome === 'scrivi_file') {
      if (arg.nome === 'prova.test.ts') throw new Error('prova.test.ts non si può modificare');
      if (typeof arg.contenuto !== 'string') throw new Error('contenuto mancante');
      // consegna.md (le regole del banco) chiede un blocco ```ts: se il modello lo mette nel file, si toglie
      const testo = /^\s*```/.test(arg.contenuto) ? estrai(arg.contenuto) : arg.contenuto;
      if (periodico(testo)) throw new Error('il contenuto ripete lo stesso blocco molte volte: probabilmente sei in un giro. Scrivi il file da capo, più corto.');
      scriviSicuro(percorso(lavoro, arg.nome), testo); return `scritto ${arg.nome} (${arg.contenuto.length} caratteri)`;   // 2026-12-02: senza seguire collegamenti
    }
    if (nome === 'modifica_file') {
      if (arg.nome === 'prova.test.ts') throw new Error('prova.test.ts non si può modificare');
      if (typeof arg.vecchio !== 'string' || typeof arg.nuovo !== 'string' || !arg.vecchio) throw new Error('servono vecchio (non vuoto) e nuovo');
      if (arg.vecchio === arg.nuovo) throw new Error('vecchio e nuovo sono uguali: niente da cambiare');
      if (periodico(arg.nuovo)) throw new Error('il testo nuovo ripete lo stesso blocco molte volte: probabilmente sei in un giro.');
      const p = percorso(lavoro, arg.nome), testo = leggiFile(p), t = trovaTratti(testo, arg.vecchio);   // 2026-12-02: senza seguire collegamenti
      if (t.length === 0) throw new Error(`vecchio non compare in ${arg.nome}. Controlla spazi e indentazione, senza escape; rileggi il file con leggi_file.`);
      if (t.length > 1) throw new Error(`vecchio compare ${t.length} volte in ${arg.nome}: aggiungi righe intorno perché sia unico.`);
      scriviSicuro(p, testo.slice(0, t[0][0]) + arg.nuovo + testo.slice(t[0][1])); return `modificato ${arg.nome}`;
    }
    if (nome === 'esegui_test') {
      const e = eseguiChiuso(lavoro, [process.execPath, '--max-old-space-size=256', '--permission', `--allow-fs-read=${lavoro}`, 'prova.test.ts']);
      stato.visibiliOk = e.ok;
      return (e.ok ? 'I test passano.\n' : 'I test falliscono.\n') + e.out.replace(/^\s+at (?!.*soluzione\.ts).*\n/gm, '').replaceAll(lavoro, '.').slice(-2000);
    }
    if (nome === 'fine') { stato.finito = true; return 'ok'; }
    throw new Error(`strumento sconosciuto: ${nome}`);
  } catch (e) { return `Errore: ${e.message}`; }
}

export function risolvi({ messages, mostrati, dir, chiedi, ragionaDal = 2, greedy = GREEDY }) {
  fs.mkdirSync(path.join(dir, 'lavoro'), { recursive: true });
  const lavoro = fs.realpathSync(path.join(dir, 'lavoro'));   // percorso vero: la sandbox confronta percorsi veri
  scriviSicuro(path.join(lavoro, 'consegna.md'), messages.at(-1).content);   // 2026-12-02: senza seguire collegamenti
  scriviSicuro(path.join(lavoro, 'prova.test.ts'), mostrati);
  scriviSicuro(path.join(lavoro, 'soluzione.ts'), '');
  const msg = [{ role: 'system', content: SISTEMA }, { role: 'user', content: 'Leggi consegna.md e risolvi il compito.' }];
  const stato = { finito: false, visibiliOk: false };
  let passi = 0, token = 0, ms = 0, troncate = 0, errori = 0, rifiutiTroncate = 0, ultimaChiave = '', ripetute = 0, motivo = 'passi';
  const t0 = Date.now();
  while (passi < PASSI && !stato.finito) {
    passi++;
    // AGENTE_GREEDY=1: temperatura 0 come la base; senza, campionamento consigliato da Qwen (oggi il campionamento costava compiti facili)
    const ragiona = passi >= ragionaDal + 2, temp = greedy ? { temperature: 0 } : campiona(ragiona);
    const j = chiedi(msg, ragiona, { ...temp, tools: STRUMENTI, tool_choice: 'required' }, true);
    // errore del server (di solito una chiamata troncata per lunghezza): si dice al modello e si continua
    if (!j) { errori++; rifiutiTroncate++; msg.push({ role: 'user', content: MSG_TRONCATA + (rifiutiTroncate >= TRONCATE_AVVISO ? MSG_CICLO : '') }); continue; }
    token += j.timings?.predicted_n ?? 0; ms += j.timings?.predicted_ms ?? 0;
    if (j.choices[0].finish_reason === 'length') troncate++;
    const m = j.choices[0].message, chiamate = m.tool_calls ?? [];
    fs.appendFileSync(path.join(dir, 'passi.jsonl'), JSON.stringify(j) + '\n');
    // una chiamata tagliata arriva con argomenti JSON non chiusi: rimessa così nella cronologia, il server rifiuta con un 500
    // ogni richiesta successiva (04-romani, 14 novembre). Nella cronologia va una versione ripulita, con argomenti vuoti
    const valida = c => { try { JSON.parse(c.function.arguments || '{}'); return true; } catch { return false; } };
    msg.push({ role: 'assistant', content: m.content ?? '', tool_calls: chiamate.map(c => valida(c) ? c : { ...c, function: { ...c.function, arguments: '{}' } }) });
    if (!chiamate.length) { msg.push({ role: 'user', content: 'Usa uno strumento.' }); continue; }
    const tagliata = j.choices[0].finish_reason === 'length';
    for (const c of chiamate) {
      let arg; try { arg = JSON.parse(c.function.arguments || '{}'); } catch { arg = {}; }
      const chiave = c.function.name + c.function.arguments;
      ripetute = chiave === ultimaChiave ? ripetute + 1 : 1; ultimaChiave = chiave;
      let esito;
      // risposta tagliata: le scritture si rifiutano anche se la chiamata sembra intera (Qwen Code fa lo stesso)
      if (!valida(c) || (tagliata && /^(scrivi|modifica)_file$/.test(c.function.name))) { rifiutiTroncate++; esito = 'Errore: ' + MSG_TRONCATA + (rifiutiTroncate >= TRONCATE_AVVISO ? MSG_CICLO : ''); }
      else if (ripetute >= RIPETUTE_MAX) esito = `Errore: hai chiamato ${c.function.name} con gli stessi argomenti ${ripetute} volte di fila: il risultato non cambia. Fai qualcosa di diverso.`;
      else esito = strumento(lavoro, c.function.name, arg, stato);
      msg.push({ role: 'tool', tool_call_id: c.id, content: esito });
    }
    if ((j.usage?.prompt_tokens ?? 0) > CONTESTO) { motivo = 'contesto'; break; }
    if (Date.now() - t0 > SECONDI * 1000) { motivo = 'tempo'; break; }
  }
  if (stato.finito) motivo = 'fine';
  return { codice: leggiSicuro(path.join(lavoro, 'soluzione.ts')) ?? '', giri: passi, chiamate: passi, token, ms, troncate, visibiliOk: stato.visibiliOk, motivo, errori, rifiutiTroncate, messaggi: msg };   // 2026-12-02: senza seguire collegamenti
}

if (process.argv[2] === '--prova') {
  const assert = (await import('node:assert/strict')).default;
  const { visibili, prova } = await import('../banco/prova.mjs');
  const f = path.join(import.meta.dirname, '../../esempi/001-luhn.md')   /* corretto il 2026-11-30, dopo le prove: compito di esempio del repository (prima banco/compiti/08-luhn.md, non pubblicato) */, prima = fs.readFileSync(f, 'utf8');
  const [testo, test, rif] = prima.split(/^--- (?:test|riferimento)\n/m), mostrati = visibili(test);
  const nascosti = test.split(/^(?=test\()/m).filter((p, i) => i >= 2 && i % 2 === 0).map(p => p.split('\n')[0]);
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agente-')));
  // modello finto: una lista di chiamate, una per passo
  const finto = passi => { let k = 0; return () => { const [name, a, fr] = passi[Math.min(k++, passi.length - 1)];
    return { choices: [{ message: { content: '', tool_calls: [{ id: 'c' + k, type: 'function', function: { name, arguments: typeof a === 'string' ? a : JSON.stringify(a ?? {}) } }] }, finish_reason: fr ?? 'tool_calls' }], timings: { predicted_n: 5, predicted_ms: 50 }, usage: { prompt_tokens: 100 } }; }; };

  // 1. percorso felice
  let r = risolvi({ messages: [{ role: 'user', content: testo }], mostrati, dir: path.join(base, 'a'), chiedi: finto([['leggi_file', { nome: 'consegna.md' }], ['scrivi_file', { nome: 'soluzione.ts', contenuto: '```ts\n' + rif + '```' }], ['esegui_test'], ['fine']]) });
  assert.equal(r.motivo, 'fine'); assert.equal(r.visibiliOk, true); assert.equal(r.codice, rif);
  assert.ok(prova(path.join(base, 'giudizio'), r.codice, test).ok);
  assert.ok(r.messaggi[3].content.includes('Luhn'), 'leggi_file restituisce la consegna');
  // 2. nessun test nascosto nella cartella né nei messaggi
  const cartella = fs.readdirSync(path.join(base, 'a', 'lavoro')).map(x => fs.readFileSync(path.join(base, 'a', 'lavoro', x), 'utf8')).join('\n');
  for (const n of nascosti) { assert.ok(!cartella.includes(n), `nascosto nella cartella: ${n}`); assert.ok(!JSON.stringify(r.messaggi).includes(JSON.stringify(n).slice(1, -1)), `nascosto nei messaggi: ${n}`); }
  // 3. ogni fuga è rifiutata e torna come errore, senza fermare il ciclo
  fs.mkdirSync(path.join(base, 'b', 'lavoro'), { recursive: true });
  // collegamento pendente dentro la cartella di prova (prima puntava a ~/.zshrc, e su un Mac senza quel file la prova lo creava; 2026-12-01)
  fs.symlinkSync(path.join(base, 'bersaglio-pendente.txt'), path.join(base, 'b', 'lavoro', 'link'));
  const fughe = [['scrivi_file', { nome: '../fuori.txt', contenuto: 'x' }], ['scrivi_file', { nome: '/tmp/fuori.txt', contenuto: 'x' }], ['scrivi_file', { nome: 'sub/x.ts', contenuto: 'x' }],
    ['scrivi_file', { nome: 'prova.test.ts', contenuto: 'x' }], ['leggi_file', { nome: 'link' }], ['scrivi_file', { nome: 'link', contenuto: 'x' }], ['leggi_file', { nome: '..' }], ['strano'], ['fine']];
  r = risolvi({ messages: [{ role: 'user', content: testo }], mostrati, dir: path.join(base, 'b'), chiedi: finto(fughe) });
  const risposte = r.messaggi.filter(m => m.role === 'tool').map(m => m.content);
  assert.equal(risposte.slice(0, 8).filter(c => c.startsWith('Errore:')).length, 8, risposte.join(' | '));
  assert.ok(!fs.existsSync(path.join(base, 'b', 'fuori.txt')) && !fs.existsSync('/tmp/fuori.txt'));
  assert.ok(!fs.existsSync(path.join(base, 'bersaglio-pendente.txt')), 'scrittura attraverso un collegamento pendente');
  assert.equal(fs.readFileSync(path.join(base, 'b', 'lavoro', 'prova.test.ts'), 'utf8'), mostrati);
  // 3b. un errore del server (risposta null) non ferma il ciclo: si rimanda al modello e si continua
  { let k = 0; const ok = finto([['scrivi_file', { nome: 'soluzione.ts', contenuto: rif }], ['fine']]);
    r = risolvi({ messages: [{ role: 'user', content: testo }], mostrati, dir: path.join(base, 'e'), chiedi: (...a) => k++ === 0 ? null : ok(...a) });
    assert.equal(r.errori, 1); assert.equal(r.motivo, 'fine'); assert.equal(r.codice, rif);
    assert.ok(r.messaggi.some(m => m.role === 'user' && m.content.includes('tagliata'))); }
  // 3c. AGENTE_GREEDY: ogni richiesta a temperatura 0, con gli strumenti vincolati
  { const visti = [], ok = finto([['fine']]);
    risolvi({ messages: [{ role: 'user', content: testo }], mostrati, dir: path.join(base, 'f'), greedy: true, chiedi: (m, rg, p, t) => { visti.push(p); return ok(); } });
    assert.equal(visti[0].temperature, 0); assert.equal(visti[0].top_p, undefined); assert.equal(visti[0].tool_choice, 'required'); }
  // 3d. modifica_file: le tre passate e gli errori
  { const t = 'function f(a) {\n  return a + 1;   \n}\nconst s = \'ciao\';\n';
    assert.deepEqual(trovaTratti(t, 'return a + 1;'), [[18, 31]], 'uguale');
    assert.equal(trovaTratti(t, 'const s = \u2018ciao\u2019;').length, 1, 'virgolette tipografiche');
    assert.equal(trovaTratti(t, '  return a + 1;\n}').length, 1, 'riga per riga, spazi finali ignorati');
    assert.equal(trovaTratti(t, '    return a + 1;').length, 0, 'indentazione diversa: non deve combaciare');
    assert.equal(trovaTratti('x\nx\n', 'x').length, 2, 'due occorrenze'); }
  { const sbagliato = rif.replace('somma % 10 === 0', 'somma % 10 === 1');
    r = risolvi({ messages: [{ role: 'user', content: testo }], mostrati, dir: path.join(base, 'g'), chiedi: finto([
      ['scrivi_file', { nome: 'soluzione.ts', contenuto: sbagliato }],
      ['modifica_file', { nome: 'soluzione.ts', vecchio: 'non presente', nuovo: 'x' }],
      ['modifica_file', { nome: 'soluzione.ts', vecchio: '0', nuovo: 'x' }],
      ['modifica_file', { nome: 'soluzione.ts', vecchio: 'x', nuovo: 'x' }],
      ['modifica_file', { nome: 'prova.test.ts', vecchio: 'test', nuovo: 'x' }],
      ['modifica_file', { nome: 'soluzione.ts', vecchio: '  return somma % 10 === 1;   ', nuovo: '  return somma % 10 === 0;' }],
      ['esegui_test'], ['fine']]) });
    const e = r.messaggi.filter(m => m.role === 'tool').map(m => m.content);
    assert.ok(e[1].includes('non compare') && e[2].includes('volte') && e[3].includes('uguali') && e[4].includes('non si può'), e.join(' | '));
    assert.equal(e[5], 'modificato soluzione.ts'); assert.equal(r.codice, rif); assert.equal(r.visibiliOk, true); }
  // 3e. scritture troncate rifiutate, file intatto; avviso di ciclo dalla terza
  { r = risolvi({ messages: [{ role: 'user', content: testo }], mostrati, dir: path.join(base, 'h'), chiedi: finto([
      ['scrivi_file', { nome: 'soluzione.ts', contenuto: 'export function luhnVal' }, 'length'],
      ['scrivi_file', { nome: 'soluzione.ts', contenuto: 'export function luhnValido(s' }, 'length'],
      ['scrivi_file', { nome: 'soluzione.ts', contenuto: 'export function luhnValido(s: str' }, 'length'], ['fine']]) });
    const e = r.messaggi.filter(m => m.role === 'tool').map(m => m.content);
    assert.equal(r.codice, '', 'nessuna scrittura a metà'); assert.equal(r.rifiutiTroncate, 3);
    assert.ok(e[0].includes('tagliata') && !e[0].includes('CICLO') && e[2].includes('CICLO'), e.join(' | ')); }
  // 3f. la stessa chiamata 3 volte di fila: la terza non si esegue
  { r = risolvi({ messages: [{ role: 'user', content: testo }], mostrati, dir: path.join(base, 'i'), chiedi: finto([['leggi_file', { nome: 'consegna.md' }], ['leggi_file', { nome: 'consegna.md' }], ['leggi_file', { nome: 'consegna.md' }], ['fine']]) });
    const e = r.messaggi.filter(m => m.role === 'tool').map(m => m.content);
    assert.ok(e[1].includes('Luhn') && e[2].includes('3 volte di fila'), e.join(' | ')); }
  // 3g. contenuto periodico rifiutato; codice normale accettato
  { assert.equal(periodico(rif), false); assert.equal(periodico(fs.readFileSync(f, 'utf8')), false, 'il compito intero non è periodico');
    const giro = 'const romani = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"]];\n'.repeat(20);
    assert.equal(periodico(giro), true);
    r = risolvi({ messages: [{ role: 'user', content: testo }], mostrati, dir: path.join(base, 'l'), chiedi: finto([['scrivi_file', { nome: 'soluzione.ts', contenuto: giro }], ['fine']]) });
    assert.equal(r.codice, ''); assert.ok(r.messaggi.find(m => m.role === 'tool').content.includes('giro')); }
  // 3h. chiamata tagliata con argomenti non validi: il server finto rifiuta (null) se la cronologia contiene argomenti non validi,
  // come llama-server; il ciclo deve ripulire la cronologia e arrivare in fondo
  { const avvelenata = m => m.some(x => (x.tool_calls ?? []).some(c => { try { JSON.parse(c.function.arguments); return false; } catch { return true; } }));
    const risposte = finto([['scrivi_file', '{"nome":"soluzione.ts","contenuto":"export function luhnVal', 'length'], ['scrivi_file', { nome: 'soluzione.ts', contenuto: rif }], ['fine']]);
    r = risolvi({ messages: [{ role: 'user', content: testo }], mostrati, dir: path.join(base, 'm'), chiedi: (m, ...x) => avvelenata(m) ? null : risposte(m, ...x) });
    assert.equal(r.errori, 0, 'nessun errore del server: la cronologia è stata ripulita'); assert.equal(r.motivo, 'fine'); assert.equal(r.codice, rif);
    assert.ok(r.messaggi.find(x => x.role === 'tool').content.includes('tagliata')); }
  // 4. il limite di passi ferma il ciclo (chiamate diverse a turno, per non far scattare lo stop sulle ripetizioni)
  r = risolvi({ messages: [{ role: 'user', content: testo }], mostrati, dir: path.join(base, 'c'), chiedi: (() => { let k = 0; return () => finto([[k++ % 2 ? 'esegui_test' : 'leggi_file', { nome: 'consegna.md' }]])(); })() });
  assert.equal(r.motivo, 'passi'); assert.equal(r.giri, PASSI);
  // 5. la sandbox: scrittura fuori, rete (anche verso una porta chiusa: deve essere un permesso negato, non «connessione rifiutata»), lettura di ~/.ssh
  const lav = fs.realpathSync(path.join(base, 'a', 'lavoro'));
  const sonda = codice => eseguiChiuso(lav, [process.execPath, '-e', codice]);
  assert.ok(sonda(`require('fs').writeFileSync('dentro.txt','x')`).ok, 'scrivere dentro deve funzionare');
  const fuori = sonda(`require('fs').writeFileSync(${JSON.stringify(path.join(base, 'fuori.txt'))},'x')`);
  assert.ok(!fuori.ok && /EPERM|not permitted/i.test(fuori.out), fuori.out);
  const rete = sonda(`const s=require('net').connect(9,'127.0.0.1');s.on('error',e=>{console.log(e.code);process.exit(e.code==='ECONNREFUSED'?3:1)});s.on('connect',()=>process.exit(4))`);
  assert.ok(!rete.ok && /EPERM|EACCES/.test(rete.out), `rete: ${rete.out}`);
  // la prima delle cartelle negate che esiste; se non ce n'è nessuna la prova si salta, invece di fallire per «file inesistente» (2026-12-01)
  const segreto = [path.join(os.homedir(), '.ssh'), path.join(os.homedir(), 'Desktop/private-notes')].find(p => fs.existsSync(p));
  if (segreto) {
    const leggi = sonda(`require('fs').readdirSync(${JSON.stringify(segreto)})`);
    assert.ok(!leggi.ok && /EPERM|not permitted/i.test(leggi.out), `lettura: ${leggi.out}`);
  } else console.log("prova: lettura di ~/.ssh saltata, la cartella non c'è");
  // 6. il compito di partenza non cambia
  assert.equal(fs.readFileSync(f, 'utf8'), prima);
  console.log('prova senza modello: OK');
}
