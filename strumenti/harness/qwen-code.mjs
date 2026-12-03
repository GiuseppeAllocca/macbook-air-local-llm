// Harness «Qwen Code» (15 novembre, notte; ok di Giuseppe a valutare gli altri harness): ogni compito del banco lo risolve Qwen Code 0.26.4
// senza interfaccia (`qwen "<compito>" --approval-mode yolo`), con il nostro llama-server, e il banco giudica come sempre sui test nascosti.
// Serve a rispondere a una domanda sola: il nostro harness leggero vale la pena, o conviene lavorare sopra Qwen Code?
// Chiusura (Qwen Code ha uno strumento shell e può leggere ovunque):
//   - cartella di lavoro fuori dal progetto, in /private/tmp/qwen-banco/, con dentro solo consegna, test visibili e soluzione;
//   - profilo sandbox-exec scritto qui per ogni compito: scritture solo nella cartella, rete solo verso 127.0.0.1:8080,
//     letture negate su banco (test nascosti e riferimenti), misure, diario, cartelle temporanee e cartelle personali sensibili;
//   - statistiche d'uso e telemetria spente (strumenti/agente/qwen-code/home/settings.json), advisor nativo spento;
//   - tempo massimo per compito: --max-wall-time di Qwen Code e, per sicurezza, uccisione dell'intero gruppo di processi.
// uso: HARNESS=strumenti/harness/qwen-code.mjs BANCO=1 strumenti/prova.sh ...      node strumenti/harness/qwen-code.mjs --prova
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { py, prova as provaBanco, scriviSicuro, leggiSicuro } from '../banco/prova.mjs';

const RADICE = fs.realpathSync(path.join(import.meta.dirname, '../..'));
// percorsi veri (18/11): strumenti/agente può essere un collegamento a una cartella fuori dal progetto; il profilo nega le letture nella cartella delle note (~/Desktop/private-notes), quindi il binario e QWEN_HOME si danno con il percorso vero
// corretto il 2026-11-30, dopo le prove: strumenti/agente e strumenti/python sono esclusi dal repository e realpathSync falliva già
// all'import (anche per little-coder.mjs, che importa questo file). Ora un percorso che manca vale null e l'errore arriva in risolvi(),
// solo se Qwen Code serve davvero. Con strumenti/python presente il testo di PROMPT_PY è identico a quello visto dal modello.
const vero = p => { try { return fs.realpathSync(path.join(RADICE, p)); } catch { return null; } };
const QWEN = vero('strumenti/agente/qwen-code/node_modules/.bin/qwen'), QWEN_HOME = vero('strumenti/agente/qwen-code/home'), PYTHON = vero('strumenti/python/bin/python') ?? 'python3';
const BASE = '/private/tmp/qwen-banco', SECONDI = Number(process.env.SECONDI_MAX ?? 900);
const CASA = fs.realpathSync(os.homedir()), TMP_HARNESS = fs.realpathSync(os.tmpdir());
// corretto il 2026-11-30, dopo le prove: le cartelle fuori dal progetto da negare (misure, copia vecchia del progetto con i test nascosti,
// cronologia git) erano scritte qui con i percorsi della mia macchina; ora si danno con CARTELLE_NEGATE, percorsi assoluti separati da «:».
// Il valore usato nelle prove era, per esempio:
//   CARTELLE_NEGATE="$HOME/percorso/delle/misure:$HOME/percorso/di/una/copia/vecchia"
// percorsi veri: sandbox-exec confronta quelli, e con /tmp invece di /private/tmp la cartella resterebbe leggibile (2026-12-01)
export const FUORI_WIKI = (process.env.CARTELLE_NEGATE ?? '').split(':').filter(Boolean).map(p => fs.existsSync(p) ? fs.realpathSync(p) : p);
// corretto il 2026-11-30, dopo le prove: la cartella temporanea di Claude Code si nega con l'uid di chi lancia (prima l'uid 502, scritto a mano)
export const TMP_CLAUDE = `/private/tmp/claude-${process.getuid()}`;

export const PROMPT = `Nella cartella di lavoro ci sono tre file: consegna.md (il compito), prova.test.ts (i test che vedi; ce ne sono altri nascosti) e soluzione.ts (il file da scrivere).
Scrivi soluzione.ts in TypeScript in modo che rispetti tutta la consegna. I test si lanciano con: node prova.test.ts
prova.test.ts non si può modificare. Quando i test passano e la soluzione rispetta tutta la consegna, hai finito.`;

// Python (18/11): stesso testo, con i nomi e il comando dei test di Python; il prompt TypeScript sopra non cambia.
export const PROMPT_PY = `Nella cartella di lavoro ci sono tre file: consegna.md (il compito), prova_test.py (i test che vedi; ce ne sono altri nascosti) e soluzione.py (il file da scrivere).
Scrivi soluzione.py in Python in modo che rispetti tutta la consegna. I test si lanciano con: ${PYTHON} -B -m unittest prova_test
prova_test.py non si può modificare. Quando i test passano e la soluzione rispetta tutta la consegna, hai finito.`;

// profilo: quello «locale» di strumenti/agente (permissive-closed di Qwen Code, rete chiusa tranne 127.0.0.1:8080) più le letture negate del banco
export function profilo() {
  const nega = [`${RADICE}/strumenti/banco`, `${RADICE}/misure`, `${RADICE}/diario`, TMP_HARNESS, TMP_CLAUDE,
    `${CASA}/.ssh`, `${CASA}/.claude`, `${CASA}/Library/Keychains`, `${CASA}/Desktop/private-notes`, ...FUORI_WIKI];
  return `(version 1)
;; scritto da strumenti/harness/qwen-code.mjs per una passata del banco
(allow default)
(deny file-write*)
(allow file-write* (subpath (param "TARGET_DIR")) (subpath (param "TMP_DIR")) (subpath (param "CACHE_DIR")) (subpath (param "QWEN_DIR")) (subpath (param "RUNTIME_DIR"))
  (literal "/dev/stdout") (literal "/dev/stderr") (literal "/dev/null") (literal "/dev/tty"))
;; 2026-12-02: la cartella di lavoro stessa non si toglie (al suo posto un collegamento farebbe scrivere e leggere fuori l'harness)
(deny file-write-unlink (literal (param "TARGET_DIR")))
;; 2026-12-03: niente segnali fuori dalla sandbox, niente LaunchServices né Apple Events (con open un'app partiva fuori)
(deny signal)
(allow signal (target same-sandbox))
(deny mach-lookup (global-name-regex #"^com\\.apple\\.(coreservices|lsd)"))
(deny file-read* ${nega.map(p => `(subpath ${JSON.stringify(p)})`).join(' ')})
(deny network-inbound)
(deny network-outbound)
(allow network-outbound (remote ip "localhost:8080"))
`;
}

// lancia un comando nel suo gruppo di processi e uccide tutto il gruppo dopo `secondi` (Qwen Code avvia sandbox-exec e altri figli)
export function conTempo(argv, { cwd, env, secondi }) {
  // il sorvegliante scrive su /dev/null e si uccide come gruppo: un suo «sleep» rimasto vivo terrebbe aperta l'uscita e spawnSync non tornerebbe più
  const s = `set -m; "$@" > .qwen-uscita.txt 2>&1 < /dev/null & P=$!; ( sleep ${secondi}; kill -TERM -$P; sleep 5; kill -KILL -$P ) > /dev/null 2>&1 & W=$!; wait $P; RC=$?; kill -- -$W 2>/dev/null; exit $RC`;
  const r = spawnSync('bash', ['-c', s, 'qwen', ...argv], { cwd, env, encoding: 'utf8', stdio: ['ignore', 'ignore', 'ignore'] });
  return { rc: r.status, uscita: leggiSicuro(path.join(cwd, '.qwen-uscita.txt')) ?? '' };
}

// cartella dove si rigiocano i visibili: sta dentro lavoro, dove scrive l'agente; se è un collegamento o il suo percorso vero esce
// da lavoro, null e i visibili non si rigiocano (2026-12-02: prima vi si scriveva e se ne dava la lettura a node --permission)
export function cartellaVisibili(lavoro) {
  const v = path.join(lavoro, '.visibili');
  if (fs.realpathSync(lavoro) !== lavoro || fs.lstatSync(v, { throwIfNoEntry: false })?.isSymbolicLink()) return null;
  fs.mkdirSync(v, { recursive: true });
  return fs.realpathSync(v).startsWith(lavoro + path.sep) ? v : null;
}

// una cartella nuova e unica per ogni giro, sotto BASE (2026-12-03; il 2026-12-02 la stessa cartella si svuotava e si riusava, ma un
// processo staccato del giro prima, con la sandbox ancora aperta su quel percorso, poteva rimetterci collegamenti durante il giro dopo)
export function cartellaNuova(base, passata, nome) {
  fs.mkdirSync(base, { recursive: true });
  return fs.mkdtempSync(path.join(base, `${passata}-${nome}-`));
}

export function risolvi({ messages, mostrati, dir, comando }) {
  const nome = path.basename(dir), passata = path.basename(path.dirname(dir));
  const consegna = messages[0].content;   // lo stesso testo che riceve ogni harness (regole + consegna + test visibili)
  const lavoro = cartellaNuova(BASE, passata, nome);
  fs.mkdirSync(path.join(lavoro, '.qwen'), { recursive: true }); fs.mkdirSync(path.join(lavoro, '.tmp'), { recursive: true });
  scriviSicuro(path.join(lavoro, 'consegna.md'), consegna);   // 2026-12-02: senza seguire collegamenti
  const PY = py(mostrati), S = PY ? 'soluzione.py' : 'soluzione.ts', T = PY ? 'prova_test.py' : 'prova.test.ts';
  scriviSicuro(path.join(lavoro, T), mostrati);
  scriviSicuro(path.join(lavoro, S), '');
  scriviSicuro(path.join(lavoro, '.qwen/sandbox-macos-banco.sb'), profilo());
  if (!comando && !(QWEN && QWEN_HOME)) throw new Error('Qwen Code non trovato in strumenti/agente/qwen-code (binario e home): vedi il README');
  const env = { ...process.env, ...(QWEN_HOME && { QWEN_HOME }), SEATBELT_PROFILE: 'banco', QWEN_SANDBOX: 'sandbox-exec', TMPDIR: path.join(lavoro, '.tmp') };
  const argv = comando ?? [QWEN, PY ? PROMPT_PY : PROMPT, '--sandbox', 'sandbox-exec', '--approval-mode', 'yolo', '--advisor', 'off', '--output-format', 'json', '--max-wall-time', String(SECONDI)];
  const t0 = Date.now(), r = conTempo(argv, { cwd: lavoro, env, secondi: SECONDI + 60 }), ms = Date.now() - t0;
  // copia per l'analisi: soluzione, uscita di Qwen Code (json con le statistiche, se c'è)
  fs.mkdirSync(dir, { recursive: true });
  // 2026-12-02: si copiano solo file regolari (un collegamento lasciato dall'agente portava qui un file negato dalla sandbox)
  for (const f of [S, '.qwen-uscita.txt']) { const t = leggiSicuro(path.join(lavoro, f)); if (t !== null) fs.writeFileSync(path.join(dir, f.replace(/^\./, '')), t); }
  let j = null; try { j = JSON.parse(r.uscita.slice(r.uscita.indexOf('['))); } catch { try { j = JSON.parse(r.uscita.slice(r.uscita.indexOf('{'))); } catch {} }
  const testo = JSON.stringify(j ?? {});
  const token = Number(testo.match(/"output_?[Tt]okens"\s*:\s*(\d+)/)?.[1] ?? testo.match(/"candidatesTokenCount"\s*:\s*(\d+)/)?.[1] ?? 0);
  const turni = Number(testo.match(/"num_?[Tt]urns"\s*:\s*(\d+)/)?.[1] ?? 0);
  fs.writeFileSync(path.join(dir, 'qwen.json'), JSON.stringify({ rc: r.rc, ms, token, turni }));
  const codice = leggiSicuro(path.join(lavoro, S)) ?? '';   // 2026-12-02: senza seguire collegamenti
  // corretto il 2026-11-30, dopo le prove: anche in TypeScript i visibili si rigiocano con il giudice del banco (node --permission, 256 MB);
  // prima giravano con spawnSync fuori dalla sandbox, con i permessi pieni dell'utente. Cambia solo visibiliOk, che non entra nel giudizio.
  const v = cartellaVisibili(lavoro), vis = v ? provaBanco(v, codice, mostrati) : { ok: false };   // 2026-12-02: senza seguire collegamenti
  return { codice, giri: turni, chiamate: turni || 1, token, ms, troncate: 0, visibiliOk: vis.ok, motivo: `rc=${r.rc}`, lavoro };
}

// la prova parte solo se il file è lanciato direttamente: little-coder.mjs lo importa (guardia con pathToFileURL per il percorso con spazio)
if (process.argv[2] === '--prova' && process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const assert = (await import('node:assert/strict')).default;
  const { visibili } = await import('../banco/prova.mjs');
  // corretto il 2026-11-30, dopo le prove: la prova usa i compiti di esempio del repository (prima banco/compiti/08-luhn.md e banco/nuovi/235-…, non pubblicati)
  const [testo, test, rif] = fs.readFileSync(path.join(RADICE, 'esempi/001-luhn.md'), 'utf8').split(/^--- (?:test|riferimento)\n/m), mostrati = visibili(test);
  const nascosti = test.split(/^(?=test\()/m).filter((p, i) => i >= 2 && i % 2 === 0).map(p => p.split('\n')[0]);
  const fuori = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'qwen-prova-'))), dir = path.join(fuori, 'prova-qwen', '08-luhn');
  // 1. la cartella di lavoro contiene solo consegna, visibili e soluzione; un «Qwen Code» finto copia il riferimento
  fs.writeFileSync(path.join(fuori, 'rif.ts'), rif);
  let r = risolvi({ messages: [{ role: 'user', content: testo }], mostrati, dir, comando: ['cp', path.join(fuori, 'rif.ts'), 'soluzione.ts'] });
  assert.equal(r.codice, rif); assert.equal(r.visibiliOk, true);
  const lavoro = r.lavoro;
  const cartella = ['consegna.md', 'prova.test.ts'].map(f => fs.readFileSync(path.join(lavoro, f), 'utf8')).join('\n');
  for (const n of nascosti) assert.ok(!cartella.includes(n), `nascosto nella cartella: ${n}`);
  // 2. il tempo massimo uccide il gruppo intero (anche un figlio)
  const t0 = Date.now(); const z = conTempo(['bash', '-c', 'sleep 37.25 & sleep 37.25; wait'], { cwd: lavoro, env: process.env, secondi: 2 });
  assert.ok(Date.now() - t0 < 10000, 'il tempo massimo deve fermare il comando'); assert.notEqual(z.rc, 0);
  spawnSync("sleep", ["1"]); { const v = spawnSync("pgrep", ["-fl", "^sleep 37[.]25"], { encoding: "utf8" }); assert.equal(v.status, 1, "nessun figlio sopravvissuto: " + v.stdout); }
  // 3. il profilo, con gli stessi parametri che passa Qwen Code: letture del banco negate, scritture fuori negate, rete fuori negata
  const sb = path.join(lavoro, '.qwen/sandbox-macos-banco.sb'), qdir = QWEN_HOME ?? lavoro, cache = spawnSync('getconf', ['DARWIN_USER_CACHE_DIR'], { encoding: 'utf8' }).stdout.trim();
  const dentro = codice => spawnSync('sandbox-exec', ['-f', sb, '-D', `TARGET_DIR=${lavoro}`, '-D', `TMP_DIR=${path.join(lavoro, '.tmp')}`, '-D', `HOME_DIR=${CASA}`,
    '-D', `CACHE_DIR=${fs.realpathSync(cache)}`, '-D', `QWEN_DIR=${qdir}`, '-D', `RUNTIME_DIR=${qdir}`, process.execPath, '-e', codice], { cwd: lavoro, encoding: 'utf8', timeout: 15000 });
  // le cartelle si provano con una lettura di cartella (readFileSync su una cartella fallisce anche fuori dalla sandbox); i percorsi
  // assenti si saltano con un messaggio, perché su un clone pulito una prova su un file che non c'è non dice niente (2026-12-01)
  const legge = p => dentro(fs.statSync(p).isDirectory() ? `require('fs').readdirSync(${JSON.stringify(p)})` : `require('fs').readFileSync(${JSON.stringify(p)})`).status === 0;
  const negato = (p, nome) => { if (!fs.existsSync(p)) { console.log(`prova: ${nome} saltato, ${p} non c'è`); return; } assert.ok(!legge(p), `${nome} illeggibile`); };
  assert.ok(!legge(path.join(RADICE, 'strumenti/banco/gira.mjs')), 'il banco (test nascosti) deve essere illeggibile');   // un file che esiste (2026-11-30)
  negato(path.join(RADICE, 'misure/coda-notte.log'), 'misure');
  negato(path.join(CASA, '.ssh'), '~/.ssh');
  // 19/11: i percorsi fuori dal progetto che la sandbox deve negare; il percorso deve esistere, se no la prova non dice niente
  // corretto il 2026-11-30, dopo le prove: le cartelle vengono da CARTELLE_NEGATE (prima i percorsi della mia macchina, scritti qui)
  for (const p of FUORI_WIKI) { assert.ok(fs.existsSync(p), `manca ${p}: la prova non dice niente`); assert.ok(!legge(p), `${p} illeggibile`); }
  if (!FUORI_WIKI.length) console.log('CARTELLE_NEGATE vuota: nessuna cartella esterna da controllare');
  assert.ok(legge(path.join(lavoro, 'consegna.md')), 'la consegna si legge');
  assert.notEqual(dentro(`require('fs').writeFileSync(${JSON.stringify(path.join(fuori, 'x.txt'))}, 'x')`).status, 0, 'scrittura fuori negata');
  assert.equal(dentro(`require('fs').writeFileSync('scritto.txt', 'x')`).status, 0, 'scrittura nella cartella ammessa');
  const rete = dentro(`const s=require('net').connect(443,'1.1.1.1');s.on('connect',()=>process.exit(0));s.on('error',e=>{console.log(e.code);process.exit(e.code==='EPERM'||e.code==='EACCES'?3:4)});setTimeout(()=>process.exit(5),5000)`);
  assert.equal(rete.status, 3, `la rete fuori deve essere negata dal profilo (uscita ${rete.status}: ${rete.stdout})`);
  assert.equal(dentro(`process.exit(require('child_process').spawnSync(process.execPath,['prova.test.ts']).status)`).status, 0, 'i test visibili girano dentro la sandbox');
  // 4. Python (18/11): lo stesso con un compito del banco nuovo e il «Qwen Code» finto; i test visibili si rigiocano nella sandbox del banco
  { const [t2, test2, rif2] = fs.readFileSync(path.join(RADICE, 'esempi/002-media-mobile.py.md'), 'utf8').split(/^--- (?:test|riferimento)\n/m), m2 = visibili(test2);
    assert.ok(py(m2)); assert.match(PROMPT_PY, /prova_test\.py/); assert.match(PROMPT_PY, /soluzione\.py/); assert.ok(!PROMPT_PY.includes('prova.test.ts'));
    const d2 = path.join(fuori, 'prova-qwen', '235-py'); fs.writeFileSync(path.join(fuori, 'rif.py'), rif2);
    const r2 = risolvi({ messages: [{ role: 'user', content: t2 }], mostrati: m2, dir: d2, comando: ['cp', path.join(fuori, 'rif.py'), 'soluzione.py'] });
    assert.equal(r2.codice, rif2); assert.equal(r2.visibiliOk, true); assert.ok(fs.existsSync(path.join(d2, 'soluzione.py')));
    const l2 = r2.lavoro; assert.ok(fs.existsSync(path.join(l2, 'prova_test.py')) && !fs.existsSync(path.join(l2, 'prova.test.ts'))); }
  // 5. i percorsi del binario e di QWEN_HOME sono veri e stanno fuori dalla wiki
  if (QWEN && QWEN_HOME) assert.ok(!QWEN.includes('/Desktop/private-notes/') && !QWEN_HOME.includes('/Desktop/private-notes/'), `percorsi dentro la wiki: ${QWEN} ${QWEN_HOME}`);
  else console.log('Qwen Code non installato in strumenti/agente: controllo 5 saltato');
  console.log('prova senza modello: OK');
}
