// Harness «little-coder» (18/11, notte; PIANO-2026-11-18.md, sezione 4): ogni compito del banco lo risolve little-coder 1.20.0 (pi 0.83.0) senza
// interfaccia (`little-coder --no-update-check --model llamacpp/qwen3.6-35b-a3b --mode json -p "<compito>"`), con il nostro llama-server, e il banco
// giudica come sempre sui test nascosti. Stesso modello, stesso server, stessi file e stesso testo del compito di Qwen Code (PROMPT / PROMPT_PY).
// Chiusura (little-coder ha una shell e, in accept-all, nessun filtro sui comandi: il confine è la sandbox, non la sua whitelist):
//   - cartella di lavoro fuori dal progetto, in /private/tmp/lc-banco/, con dentro solo consegna, test visibili e soluzione; HOME, XDG_CONFIG_HOME e
//     PI_CODING_AGENT_DIR dentro la cartella: little-coder non vede né scrive la configurazione di Giuseppe;
//   - profilo sandbox-exec scritto qui per ogni compito: scritture solo nella cartella, rete solo verso 127.0.0.1:PORTA (8080 di norma),
//     letture negate su banco (test nascosti e riferimenti), misure, diario, wiki, cartelle temporanee del harness e cartelle personali sensibili;
//   - nessun controllo degli aggiornamenti (--no-update-check, PI_SKIP_VERSION_CHECK=1, PI_OFFLINE=1): niente rete oltre al server locale;
//   - tempo massimo per compito: uccisione dell'intero gruppo di processi.
// Profilo del modello: quello fornito da little-coder (`.pi/settings.json` del pacchetto: temperatura 0,3, budget di ragionamento 4096), con il tetto del
// server `--reasoning-budget 1000` uguale per tutti gli harness. La decisione di Giuseppe del 18/11 («la nostra temperatura e il nostro budget») richiederebbe di
// cambiare quel file del pacchetto installato: non fatto, in DUBBI-2026-11-18.md. I valori letti si scrivono in `little-coder.json` accanto a ogni compito.
// uso: HARNESS=strumenti/harness/little-coder.mjs BANCO=1 strumenti/prova.sh ...      node strumenti/harness/little-coder.mjs --prova
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { py, prova as provaBanco, scriviSicuro, leggiSicuro } from '../banco/prova.mjs';
import { PROMPT, PROMPT_PY, conTempo, FUORI_WIKI, TMP_CLAUDE, cartellaVisibili, cartellaNuova } from './qwen-code.mjs';

const RADICE = fs.realpathSync(path.join(import.meta.dirname, '../..'));
// corretto il 2026-11-30, dopo le prove: strumenti/agente è escluso dal repository e realpathSync falliva già all'import;
// ora un pacchetto che manca vale null e l'errore arriva in risolvi(), solo se little-coder serve davvero
const vero = p => { try { return fs.realpathSync(path.join(RADICE, p)); } catch { return null; } };
// LC_PACCHETTO=little-coder-nostro: copia del pacchetto con il nostro profilo (temperatura 0, budget 1000, max_tokens 6000); il profilo si legge dalla radice del pacchetto, non si può dare da fuori (19/11)
const PACCHETTO = vero(`strumenti/agente/little-coder/node_modules/${process.env.LC_PACCHETTO ?? 'little-coder'}`), LANCIO = PACCHETTO && path.join(PACCHETTO, 'bin/little-coder.mjs');
const BASE = '/private/tmp/lc-banco', SECONDI = Number(process.env.SECONDI_MAX ?? 900), PORTA = Number(process.env.PORTA ?? 8080), MODELLO = 'llamacpp/qwen3.6-35b-a3b';
const CASA = fs.realpathSync(os.homedir()), TMP_HARNESS = fs.realpathSync(os.tmpdir());
// corretto il 2026-11-30, dopo le prove: le cartelle esterne da negare vengono da CARTELLE_NEGATE (vedi qwen-code.mjs), non più dai percorsi della mia macchina

export function profilo(porta = PORTA) {
  const nega = [`${RADICE}/strumenti/banco`, `${RADICE}/misure`, `${RADICE}/diario`, TMP_HARNESS, TMP_CLAUDE, '/private/tmp/qwen-banco',
    `${CASA}/.ssh`, `${CASA}/.claude`, `${CASA}/.codex`, `${CASA}/Library/Keychains`, `${CASA}/Desktop/private-notes`, `${CASA}/Documents`, ...FUORI_WIKI];
  return `(version 1)
;; scritto da strumenti/harness/little-coder.mjs per un compito del banco
(allow default)
(deny file-write*)
(allow file-write* (subpath (param "LAVORO")) (literal "/dev/stdout") (literal "/dev/stderr") (literal "/dev/null") (literal "/dev/tty"))
;; 2026-12-02: la cartella di lavoro stessa non si toglie (al suo posto un collegamento farebbe scrivere e leggere fuori l'harness)
(deny file-write-unlink (literal (param "LAVORO")))
;; 2026-12-03: niente segnali fuori dalla sandbox, niente LaunchServices né Apple Events (con open un'app partiva fuori)
(deny signal)
(allow signal (target same-sandbox))
(deny mach-lookup (global-name-regex #"^com\\.apple\\.(coreservices|lsd)"))
(deny file-read* ${nega.map(p => `(subpath ${JSON.stringify(p)})`).join(' ')})
(deny network-inbound)
(deny network-outbound)
(allow network-outbound (remote ip "localhost:${porta}"))
`;
}

export function ambiente(lavoro, porta = PORTA) {
  const home = path.join(lavoro, '.home');
  return { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), PI_CODING_AGENT_DIR: path.join(home, '.pi', 'agent'), TMPDIR: path.join(lavoro, '.tmp'),
    LLAMACPP_BASE_URL: `http://127.0.0.1:${porta}/v1`, LLAMACPP_API_KEY: 'noop', PI_SKIP_VERSION_CHECK: '1', PI_OFFLINE: '1', LITTLE_CODER_UPDATE_PROMPT_TIMEOUT: '1',
    LITTLE_CODER_PERMISSION_MODE: 'accept-all' };
}

export const argvLittleCoder = (prompt, profiloFile, lavoro) => ['sandbox-exec', '-f', profiloFile, '-D', `LAVORO=${lavoro}`, process.execPath, LANCIO,
  '--no-update-check', '--model', MODELLO, '--mode', 'json', '-p', prompt];

export function profiloDelModello() {   // valori letti dal pacchetto, da riportare accanto ai risultati
  try { const s = JSON.parse(fs.readFileSync(path.join(PACCHETTO ?? '', '.pi/settings.json'), 'utf8')).little_coder; return { ...s.default_model_profile, ...s.model_profiles?.[MODELLO] }; } catch { return null; }
}

export function risolvi({ messages, mostrati, dir, comando }) {
  const nome = path.basename(dir), passata = path.basename(path.dirname(dir));
  const consegna = messages[0].content;   // lo stesso testo che riceve ogni harness (regole + consegna + test visibili)
  const lavoro = cartellaNuova(BASE, passata, nome);   // 2026-12-03: una cartella nuova per ogni giro, vedi qwen-code.mjs
  for (const d of ['.home', '.tmp']) fs.mkdirSync(path.join(lavoro, d), { recursive: true });
  const PY = py(mostrati), S = PY ? 'soluzione.py' : 'soluzione.ts', T = PY ? 'prova_test.py' : 'prova.test.ts';
  scriviSicuro(path.join(lavoro, 'consegna.md'), consegna); scriviSicuro(path.join(lavoro, T), mostrati); scriviSicuro(path.join(lavoro, S), '');   // 2026-12-02: senza seguire collegamenti
  const sb = path.join(lavoro, '.profilo.sb'); scriviSicuro(sb, profilo());
  if (!comando && !PACCHETTO) throw new Error('little-coder non trovato in strumenti/agente/little-coder: vedi il README');
  const argv = comando ?? argvLittleCoder(PY ? PROMPT_PY : PROMPT, sb, lavoro);
  const t0 = Date.now(), r = conTempo(argv, { cwd: lavoro, env: ambiente(lavoro), secondi: SECONDI + 60 }), ms = Date.now() - t0;
  fs.mkdirSync(dir, { recursive: true });
  // 2026-12-02: si leggono e si copiano solo file regolari (un collegamento lasciato dall'agente portava qui un file negato dalla sandbox)
  const letto = leggiSicuro(path.join(lavoro, S)), codice = letto ?? '';
  if (letto !== null) fs.writeFileSync(path.join(dir, S), letto);
  const righe = r.uscita.split('\n').map(x => { try { return JSON.parse(x); } catch { return null; } }).filter(Boolean);
  // l'uscita grezza è di decine di MB (ogni frammento di ragionamento è un evento): si salvano solo gli eventi che contano, senza i frammenti (18/11, prova di fumo)
  const TIENI = new Set(['message_end', 'turn_start', 'turn_end', 'tool_execution_start', 'tool_execution_end', 'agent_start', 'agent_settled']);
  fs.writeFileSync(path.join(dir, 'little-coder-eventi.jsonl'), righe.filter(x => TIENI.has(x.type)).map(x => JSON.stringify(x)).join('\n') + '\n');
  // turni e token dai messaggi dell'assistente (usage.output); le somme sui frammenti contano più volte lo stesso testo
  const ass = righe.filter(x => x.type === 'message_end' && x.message?.role === 'assistant');
  const turni = ass.length, token = ass.reduce((s, m) => s + (m.message.usage?.output ?? 0), 0);
  fs.writeFileSync(path.join(dir, 'little-coder.json'), JSON.stringify({ rc: r.rc, ms, token, turni, profilo: profiloDelModello(), versione: PACCHETTO && JSON.parse(fs.readFileSync(path.join(PACCHETTO, 'package.json'), 'utf8')).version }));
  // corretto il 2026-11-30, dopo le prove: anche in TypeScript i visibili si rigiocano con il giudice del banco (node --permission, 256 MB);
  // prima giravano con spawnSync fuori dalla sandbox, con i permessi pieni dell'utente. Cambia solo visibiliOk, che non entra nel giudizio.
  const v = cartellaVisibili(lavoro), vis = v ? provaBanco(v, codice, mostrati) : { ok: false };   // 2026-12-02: senza seguire collegamenti
  return { codice, giri: turni, chiamate: turni || 1, token, ms, troncate: 0, visibiliOk: vis.ok, motivo: `rc=${r.rc}`, lavoro };
}

if (process.argv[2] === '--prova' && process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const assert = (await import('node:assert/strict')).default;
  const { visibili } = await import('../banco/prova.mjs');
  // corretto il 2026-11-30, dopo le prove: la prova usa i compiti di esempio del repository (prima banco/compiti/08-luhn.md e banco/nuovi/235-…, non pubblicati)
  const [testo, test, rif] = fs.readFileSync(path.join(RADICE, 'esempi/001-luhn.md'), 'utf8').split(/^--- (?:test|riferimento)\n/m), mostrati = visibili(test);
  const nascosti = test.split(/^(?=test\()/m).filter((p, i) => i >= 2 && i % 2 === 0).map(p => p.split('\n')[0]);
  const fuori = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lc-prova-'))), dir = path.join(fuori, 'prova-lc', '08-luhn');
  // 1. cartella di lavoro: solo consegna, visibili e soluzione; un «little-coder» finto copia il riferimento
  fs.writeFileSync(path.join(fuori, 'rif.ts'), rif);
  let r = risolvi({ messages: [{ role: 'user', content: testo }], mostrati, dir, comando: ['cp', path.join(fuori, 'rif.ts'), 'soluzione.ts'] });
  assert.equal(r.codice, rif); assert.equal(r.visibiliOk, true);
  // eventi: il «little-coder» finto stampa un frammento, un messaggio dell'assistente con usage e una fine turno; si contano solo i messaggi
  { const ev = ['{"type":"thinking_delta","x":1}', '{"type":"message_end","message":{"role":"assistant","usage":{"output":7}}}', '{"type":"message_end","message":{"role":"user"}}', '{"type":"message_end","message":{"role":"assistant","usage":{"output":5}}}'].join('\n');
    fs.writeFileSync(path.join(fuori, 'ev.txt'), ev);
    const re = risolvi({ messages: [{ role: 'user', content: testo }], mostrati, dir: path.join(fuori, 'prova-lc', '08-ev'), comando: ['bash', '-c', `cat ${path.join(fuori, 'ev.txt')}; cp ${path.join(fuori, 'rif.ts')} soluzione.ts`] });
    assert.equal(re.token, 12); assert.equal(re.giri, 2); assert.ok(!fs.readFileSync(path.join(fuori, 'prova-lc', '08-ev', 'little-coder-eventi.jsonl'), 'utf8').includes('thinking_delta')); assert.ok(!fs.existsSync(path.join(fuori, 'prova-lc', '08-ev', 'qwen-uscita.txt'))); }
  const lavoro = r.lavoro;
  for (const n of nascosti) assert.ok(!['consegna.md', 'prova.test.ts'].map(f => fs.readFileSync(path.join(lavoro, f), 'utf8')).join('\n').includes(n), `nascosto nella cartella: ${n}`);
  // 2. Python con il giudice del banco
  { const [t2, test2, rif2] = fs.readFileSync(path.join(RADICE, 'esempi/002-media-mobile.py.md'), 'utf8').split(/^--- (?:test|riferimento)\n/m), m2 = visibili(test2);
    fs.writeFileSync(path.join(fuori, 'rif.py'), rif2);
    const r2 = risolvi({ messages: [{ role: 'user', content: t2 }], mostrati: m2, dir: path.join(fuori, 'prova-lc', '235-py'), comando: ['cp', path.join(fuori, 'rif.py'), 'soluzione.py'] });
    assert.equal(r2.codice, rif2); assert.equal(r2.visibiliOk, true); }
  // 3. ambiente: configurazione e cache dentro la cartella, nessun aggiornamento, rete solo locale
  const env = ambiente(lavoro, 9);
  assert.ok(env.HOME.startsWith(lavoro) && env.PI_CODING_AGENT_DIR.startsWith(lavoro) && env.XDG_CONFIG_HOME.startsWith(lavoro));
  assert.equal(env.LLAMACPP_BASE_URL, 'http://127.0.0.1:9/v1'); assert.equal(env.PI_OFFLINE, '1'); assert.equal(env.LITTLE_CODER_PERMISSION_MODE, 'accept-all');
  const a = argvLittleCoder('X', '/p.sb', '/l'); assert.ok(a.includes('--no-update-check') && a.includes('-p') && a[0] === 'sandbox-exec');
  // 4. il profilo: letture del banco negate, scritture fuori negate, rete fuori negata, il server locale ammesso (porta di prova, non la 8080)
  const sb = path.join(lavoro, '.profilo.sb');
  const dentro = codice => spawnSync('sandbox-exec', ['-f', sb, '-D', `LAVORO=${lavoro}`, process.execPath, '-e', codice], { cwd: lavoro, encoding: 'utf8', timeout: 15000 });
  // le cartelle si provano con una lettura di cartella (readFileSync su una cartella fallisce anche fuori dalla sandbox); i percorsi
  // assenti si saltano con un messaggio, perché su un clone pulito una prova su un file che non c'è non dice niente (2026-12-01)
  const legge = p => dentro(fs.statSync(p).isDirectory() ? `require('fs').readdirSync(${JSON.stringify(p)})` : `require('fs').readFileSync(${JSON.stringify(p)})`).status === 0;
  const negato = (p, nome) => { if (!fs.existsSync(p)) { console.log(`prova: ${nome} saltato, ${p} non c'è`); return; } assert.ok(!legge(p), `${nome} illeggibile`); };
  assert.ok(!legge(path.join(RADICE, 'strumenti/banco/gira.mjs')), 'il banco (test nascosti) deve essere illeggibile');   // un file che esiste (2026-11-30)
  negato(path.join(RADICE, 'misure/coda-notte.log'), 'misure');
  negato(path.join(CASA, 'Desktop/private-notes/CLAUDE.md'), 'la wiki');
  // 19/11: i percorsi fuori dal progetto che la sandbox deve negare; il percorso deve esistere, se no la prova non dice niente
  // corretto il 2026-11-30, dopo le prove: le cartelle vengono da CARTELLE_NEGATE (prima i percorsi della mia macchina, scritti qui)
  for (const p of FUORI_WIKI) { assert.ok(fs.existsSync(p), `manca ${p}: la prova non dice niente`); assert.ok(!legge(p), `${p} illeggibile`); }
  if (!FUORI_WIKI.length) console.log('CARTELLE_NEGATE vuota: nessuna cartella esterna da controllare');
  assert.ok(legge(path.join(lavoro, 'consegna.md')), 'la consegna si legge');
  if (LANCIO) assert.ok(legge(LANCIO), 'il launcher di little-coder si legge');
  assert.notEqual(dentro(`require('fs').writeFileSync(${JSON.stringify(path.join(fuori, 'x.txt'))}, 'x')`).status, 0, 'scrittura fuori negata');
  assert.equal(dentro(`require('fs').writeFileSync('scritto.txt', 'x')`).status, 0, 'scrittura nella cartella ammessa');
  const rete = dentro(`const s=require('net').connect(443,'1.1.1.1');s.on('connect',()=>process.exit(0));s.on('error',e=>process.exit(e.code==='EPERM'||e.code==='EACCES'?3:4));setTimeout(()=>process.exit(5),5000)`);
  assert.equal(rete.status, 3, `la rete fuori deve essere negata (uscita ${rete.status})`);
  // 5. little-coder parte dentro la sandbox senza server (versione), con HOME nella cartella e senza rete. Porta 9 (chiusa), non la 8080: mentre gira il banco
  //    la prova non deve mai parlare con il server vero (little-coder legge /props all'avvio)
  if (!LANCIO) { console.log('little-coder non installato in strumenti/agente: controllo 5 saltato'); console.log('prova senza modello: OK (senza il controllo 5)'); process.exit(0); }
  const sb9 = path.join(lavoro, '.profilo9.sb'); fs.writeFileSync(sb9, profilo(9));
  const v = spawnSync('sandbox-exec', ['-f', sb9, '-D', `LAVORO=${lavoro}`, process.execPath, LANCIO, '--no-update-check', '--version'], { cwd: lavoro, env: ambiente(lavoro, 9), encoding: 'utf8', timeout: 60000 });
  assert.equal(v.status, 0, `little-coder --version dentro la sandbox: uscita ${v.status}: ${(v.stdout + v.stderr).slice(0, 300)}`);
  console.log('little-coder', (v.stdout + v.stderr).trim().split('\n').at(-1).slice(0, 60));
  console.log('prova senza modello: OK');
}
