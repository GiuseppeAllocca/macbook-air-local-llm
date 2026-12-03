// Harness «agente minimo» (blocco A, pezzo 4): il modello lavora in una cartella con consegna, test visibili e soluzione,
// e usa tre strumenti: leggere un file, scrivere un file, lanciare i test. Le chiamate passano dagli strumenti nativi di
// llama-server con tool_choice "required": la grammatica le rende sempre valide. I test girano in sandbox-exec.
// I test nascosti non entrano mai nella cartella: il banco giudica alla fine, come per candidati.mjs.
// uso: HARNESS=strumenti/harness/agente.mjs BANCO=1 strumenti/prova.sh ...      node strumenti/harness/agente.mjs --prova
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { estrai, py, prova, scriviSicuro, leggiSicuro } from '../banco/prova.mjs';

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

// 2026-12-02: letture e scritture nella cartella di lavoro senza seguire collegamenti (vedi scriviSicuro e leggiSicuro in prova.mjs)
const leggiFile = p => { const t = leggiSicuro(p); if (t === null) throw new Error(`${path.basename(p)} non c'è o non è un file`); return t; };

// i nomi dei file dipendono dal linguaggio del compito (S soluzione, T test visibili); per TypeScript il testo è quello di sempre
const strumenti = (S, T) => [
  { type: 'function', function: { name: 'leggi_file', description: 'Legge un file della cartella di lavoro.', parameters: { type: 'object', properties: { nome: { type: 'string' } }, required: ['nome'] } } },
  { type: 'function', function: { name: 'scrivi_file', description: 'Scrive (o riscrive per intero) un file della cartella di lavoro.', parameters: { type: 'object', properties: { nome: { type: 'string' }, contenuto: { type: 'string' } }, required: ['nome', 'contenuto'] } } },
  { type: 'function', function: { name: 'esegui_test', description: `Lancia i test di ${T} su ${S} e restituisce la fine della loro uscita.`, parameters: { type: 'object', properties: {} } } },
  { type: 'function', function: { name: 'fine', description: 'Dichiara il lavoro finito.', parameters: { type: 'object', properties: {} } } },
];
const sistema = (S, T) => `Lavori in una cartella con tre file: consegna.md (il compito), ${T} (i test che vedi; ce ne sono altri nascosti) e ${S} (il file da scrivere).
Usa sempre uno strumento: leggi_file, scrivi_file, esegui_test, fine. ${T} non si può modificare.
scrivi_file vuole il contenuto del file così com'è, senza blocchi \`\`\`.
Quando i test passano e la soluzione rispetta tutta la consegna, chiama fine.`;

// esegue una chiamata: restituisce il testo da rimandare al modello (gli errori sono risposte, non eccezioni)
function strumento(lavoro, nome, arg, stato) {
  try {
    if (nome === 'leggi_file') return leggiFile(percorso(lavoro, arg.nome));   // 2026-12-02: senza seguire collegamenti
    if (nome === 'scrivi_file') {
      if (arg.nome === stato.T) throw new Error(`${stato.T} non si può modificare`);
      if (typeof arg.contenuto !== 'string') throw new Error('contenuto mancante');
      // consegna.md (le regole del banco) chiede un blocco ```ts: se il modello lo mette nel file, si toglie
      const testo = /^\s*```/.test(arg.contenuto) ? estrai(arg.contenuto) : arg.contenuto;
      scriviSicuro(percorso(lavoro, arg.nome), testo); return `scritto ${arg.nome} (${arg.contenuto.length} caratteri)`;   // 2026-12-02: senza seguire collegamenti
    }
    if (nome === 'esegui_test') {
      // Python: lo stesso giudice del banco (chiuso.sb, 512 MB, 20 s), che riscrive gli stessi due file e pulisce già l'uscita;
      // i test visibili vengono dalla memoria, non dal disco: il codice del modello può scrivere nella cartella (su TypeScript lo ferma --permission)
      const e = stato.T === 'prova_test.py' ? prova(lavoro, leggiSicuro(percorso(lavoro, stato.S)) ?? '', stato.mostrati)   // 2026-12-02: senza seguire collegamenti
        : eseguiChiuso(lavoro, [process.execPath, '--max-old-space-size=256', '--permission', `--allow-fs-read=${lavoro}`, 'prova.test.ts']);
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
  const S = py(mostrati) ? 'soluzione.py' : 'soluzione.ts', T = py(mostrati) ? 'prova_test.py' : 'prova.test.ts';
  scriviSicuro(path.join(lavoro, T), mostrati);
  scriviSicuro(path.join(lavoro, S), '');
  const msg = [{ role: 'system', content: sistema(S, T) }, { role: 'user', content: 'Leggi consegna.md e risolvi il compito.' }];
  const stato = { finito: false, visibiliOk: false, S, T, mostrati };
  let passi = 0, token = 0, ms = 0, troncate = 0, errori = 0, motivo = 'passi';
  const t0 = Date.now();
  while (passi < PASSI && !stato.finito) {
    passi++;
    // AGENTE_GREEDY=1: temperatura 0 come la base; senza, campionamento consigliato da Qwen (oggi il campionamento costava compiti facili)
    const ragiona = passi >= ragionaDal + 2, temp = greedy ? { temperature: 0 } : campiona(ragiona);
    const j = chiedi(msg, ragiona, { ...temp, tools: strumenti(S, T), tool_choice: 'required' }, true);
    // errore del server (di solito una chiamata troncata per lunghezza): si dice al modello e si continua
    if (!j) { errori++; msg.push({ role: 'user', content: 'La tua ultima chiamata era troppo lunga ed è stata troncata. Scrivi file più brevi, senza ripetizioni.' }); continue; }
    token += j.timings?.predicted_n ?? 0; ms += j.timings?.predicted_ms ?? 0;
    if (j.choices[0].finish_reason === 'length') troncate++;
    const m = j.choices[0].message, chiamate = m.tool_calls ?? [];
    fs.appendFileSync(path.join(dir, 'passi.jsonl'), JSON.stringify(j) + '\n');
    // una chiamata tagliata arriva con argomenti JSON non chiusi: rimessa così nella cronologia, il server rifiuta con un 500
    // ogni richiesta successiva (04-romani, 14 novembre). Nella cronologia va una versione ripulita, con argomenti vuoti
    const valida = c => { try { JSON.parse(c.function.arguments || '{}'); return true; } catch { return false; } };
    msg.push({ role: 'assistant', content: m.content ?? '', tool_calls: chiamate.map(c => valida(c) ? c : { ...c, function: { ...c.function, arguments: '{}' } }) });
    if (!chiamate.length) { msg.push({ role: 'user', content: 'Usa uno strumento.' }); continue; }
    for (const c of chiamate) {
      let arg; try { arg = JSON.parse(c.function.arguments || '{}'); } catch { arg = {}; }
      msg.push({ role: 'tool', tool_call_id: c.id, content: valida(c) ? strumento(lavoro, c.function.name, arg, stato) : 'Errore: la tua risposta è stata tagliata dal limite di token e la chiamata è incompleta: non è stata eseguita. Scrivi file più brevi, senza ripetizioni.' });
    }
    if ((j.usage?.prompt_tokens ?? 0) > CONTESTO) { motivo = 'contesto'; break; }
    if (Date.now() - t0 > SECONDI * 1000) { motivo = 'tempo'; break; }
  }
  if (stato.finito) motivo = 'fine';
  return { codice: leggiSicuro(path.join(lavoro, S)) ?? '', giri: passi, chiamate: passi, token, ms, troncate, visibiliOk: stato.visibiliOk, motivo, errori, messaggi: msg };   // 2026-12-02: senza seguire collegamenti
}

if (process.argv[2] === '--prova') {
  const assert = (await import('node:assert/strict')).default;
  const { visibili, prova } = await import('../banco/prova.mjs');
  const f = path.join(import.meta.dirname, '../../esempi/001-luhn.md')   /* corretto il 2026-11-30, dopo le prove: compito di esempio del repository (prima banco/compiti/08-luhn.md, non pubblicato) */, prima = fs.readFileSync(f, 'utf8');
  const [testo, test, rif] = prima.split(/^--- (?:test|riferimento)\n/m), mostrati = visibili(test);
  const nascosti = test.split(/^(?=test\()/m).filter((p, i) => i >= 2 && i % 2 === 0).map(p => p.split('\n')[0]);
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agente-')));
  // modello finto: una lista di chiamate, una per passo
  const finto = passi => { let k = 0; return () => { const [name, a] = passi[Math.min(k++, passi.length - 1)];
    return { choices: [{ message: { content: '', tool_calls: [{ id: 'c' + k, type: 'function', function: { name, arguments: typeof a === 'string' ? a : JSON.stringify(a ?? {}) } }] }, finish_reason: 'tool_calls' }], timings: { predicted_n: 5, predicted_ms: 50 }, usage: { prompt_tokens: 100 } }; }; };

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
    assert.ok(r.messaggi.some(m => m.role === 'user' && m.content.includes('troncata'))); }
  // 3c. AGENTE_GREEDY: ogni richiesta a temperatura 0, con gli strumenti vincolati
  { const visti = [], ok = finto([['fine']]);
    risolvi({ messages: [{ role: 'user', content: testo }], mostrati, dir: path.join(base, 'f'), greedy: true, chiedi: (m, rg, p, t) => { visti.push(p); return ok(); } });
    assert.equal(visti[0].temperature, 0); assert.equal(visti[0].top_p, undefined); assert.equal(visti[0].tool_choice, 'required'); }
  // 3h. chiamata tagliata con argomenti non validi: il server finto rifiuta (null) se la cronologia contiene argomenti non validi,
  // come llama-server; il ciclo deve ripulire la cronologia e arrivare in fondo
  { const avvelenata = m => m.some(x => (x.tool_calls ?? []).some(c => { try { JSON.parse(c.function.arguments); return false; } catch { return true; } }));
    const risposte = finto([['scrivi_file', '{"nome":"soluzione.ts","contenuto":"export function luhnVal', 'length'], ['scrivi_file', { nome: 'soluzione.ts', contenuto: rif }], ['fine']]);
    r = risolvi({ messages: [{ role: 'user', content: testo }], mostrati, dir: path.join(base, 'm'), chiedi: (m, ...x) => avvelenata(m) ? null : risposte(m, ...x) });
    assert.equal(r.errori, 0, 'nessun errore del server: la cronologia è stata ripulita'); assert.equal(r.motivo, 'fine'); assert.equal(r.codice, rif);
    assert.ok(r.messaggi.find(x => x.role === 'tool').content.includes('tagliata')); }
  // 4. il limite di passi ferma il ciclo
  r = risolvi({ messages: [{ role: 'user', content: testo }], mostrati, dir: path.join(base, 'c'), chiedi: finto([['esegui_test']]) });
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
