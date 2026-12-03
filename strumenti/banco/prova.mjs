// Giudice del banco, condiviso da gira.mjs e dall'harness: scrive soluzione e test in una cartella e li fa girare chiusi.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import os from 'node:os';

const QUI = import.meta.dirname, RADICE = path.resolve(QUI, '../..');

// Corretto il 2026-12-02, dopo una revisione esterna: il codice del modello scrive nella cartella della prova (o dell'agente)
// e ci può lasciare un collegamento verso un file della macchina, che il processo fuori dalla sandbox seguiva in scrittura e in lettura.
// Ogni lettura e scrittura nelle cartelle dove gira codice del modello passa da qui. Gli hard link verso file esterni li nega già la sandbox.
const O = fs.constants;
// scrive senza seguire collegamenti: ciò che c'è e non è un file regolare (collegamento, FIFO) si toglie; una cartella fa errore
export function scriviSicuro(p, dati) {
  if (fs.lstatSync(p, { throwIfNoEntry: false })?.isFile() === false) fs.unlinkSync(p);
  const fd = fs.openSync(p, O.O_WRONLY | O.O_CREAT | O.O_TRUNC | O.O_NOFOLLOW, 0o666);
  try { fs.writeFileSync(fd, dati); } finally { fs.closeSync(fd); }
}
// legge solo un file regolare: null se manca o è altro (collegamento, cartella, FIFO; O_NONBLOCK perché una FIFO non blocchi)
export function leggiSicuro(p) {
  if (!fs.lstatSync(p, { throwIfNoEntry: false })?.isFile()) return null;
  const fd = fs.openSync(p, O.O_RDONLY | O.O_NOFOLLOW | O.O_NONBLOCK);
  try { return fs.fstatSync(fd).isFile() ? fs.readFileSync(fd, 'utf8') : null; } finally { fs.closeSync(fd); }
}
// il linguaggio si riconosce dal testo dei test, così gli harness chiamano prova() e visibili() come prima
export const py = test => /^(?:import unittest|from soluzione import)/m.test(test);
// nome del blocco di codice da chiedere al modello
export const recinto = test => py(test) ? 'python' : 'ts';

// Test Python: unittest dentro sandbox-exec (chiuso.sb: niente rete, scritture solo qui, niente letture del progetto),
// lanciati da gira_py.py, che ferma il processo oltre 512 MB o 20 secondi
function provaPy(dir, codice, test) {
  scriviSicuro(path.join(dir, 'soluzione.py'), codice);   // 2026-12-02: senza seguire collegamenti
  scriviSicuro(path.join(dir, 'prova_test.py'), test);
  const { python, prefisso, base } = interprete();
  const r = spawnSync('sandbox-exec', ['-f', path.join(QUI, 'chiuso.sb'), '-D', `LAVORO=${dir}`, '-D', `PROGETTO=${RADICE}`, '-D', `CASA=${os.homedir()}`,
    '-D', `PYUV=${base}`, '-D', `PYENV=${prefisso}`,
    python, '-I', '-B', path.join(QUI, 'gira_py.py')], { cwd: dir, encoding: 'utf8', timeout: 30000, killSignal: 'SIGKILL' });
  // via la durata, gli indirizzi di memoria e il percorso della cartella: cambiano a ogni passata
  const out = r.error ? `I test non finiscono entro 20 secondi (${r.error.code}).`
    : (r.stdout + r.stderr).replace(/^(Ran \d+ tests?) in [\d.]+s$/m, '$1').replace(/0x[0-9a-f]{6,}/g, '0x…').replaceAll(dir, '.');
  scriviSicuro(path.join(dir, 'test.txt'), out);   // 2026-12-02: senza seguire collegamenti
  const n = Number(out.match(/^Ran (\d+) test/m)?.[1] ?? 0);
  const fail = [...(out.match(/^FAILED \((.*)\)$/m)?.[1] ?? '').matchAll(/(?:failures|errors)=(\d+)/g)].reduce((s, m) => s + Number(m[1]), 0);
  // corretto il 2026-11-30, dopo le prove: riuscito solo con almeno un test eseguito e nessun fallimento, non più con il solo codice
  // di uscita 0 (una soluzione che all'import chiama os._exit(0) usciva con 0 senza eseguire test)
  return { ok: r.status === 0 && n > 0 && fail === 0, out, pass: Math.max(0, n - fail), fail };
}

// corretto il 2026-11-30, dopo le prove: l'interprete era sempre strumenti/python/bin/python e la sandbox voleva anche strumenti/uv/python,
// tutti e due esclusi dal repository. Ora: strumenti/python se c'è (com'era nelle prove), altrimenti python3 dal PATH; PYENV e PYUV sono
// i percorsi veri di sys.prefix e sys.base_prefix dell'interprete scelto (chiuso.sb nega il contenuto dei file sotto la home: un Python
// che sta nella home si legge solo grazie a questi due percorsi). La sandbox confronta percorsi veri, quindi realpath.
let scelto = null;
export function interprete() {
  if (scelto) return scelto;
  const venv = path.join(RADICE, 'strumenti/python/bin/python');
  const python = fs.existsSync(venv) ? venv : 'python3';
  const r = spawnSync(python, ['-I', '-c', 'import sys; print(sys.prefix); print(sys.base_prefix)'], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`interprete Python non trovato (${python}): serve strumenti/python o python3 nel PATH`);
  const [prefisso, base] = r.stdout.trim().split('\n').map(p => fs.realpathSync(p));
  return scelto = { python, prefisso, base };
}

export function prova(dir, codice, test) {
  fs.mkdirSync(dir, { recursive: true });
  // percorso vero: con un symlink (/var → /private/var) --allow-fs-read non combacia e ogni test fallirebbe
  dir = fs.realpathSync(dir);
  if (py(test)) return provaPy(dir, codice, test);
  scriviSicuro(path.join(dir, 'soluzione.ts'), codice);   // 2026-12-02: senza seguire collegamenti
  scriviSicuro(path.join(dir, 'prova.test.ts'), test);
  // --permission: il codice scritto dal modello non può scrivere file, usare la rete o lanciare processi
  // --max-old-space-size: un ciclo infinito che riempie un array muore a 256 MB invece di mettere il Mac sotto pressione
  const r = spawnSync(process.execPath, ['--max-old-space-size=256', '--permission', `--allow-fs-read=${dir}`, 'prova.test.ts'], { cwd: dir, encoding: 'utf8', timeout: 20000 });
  // via le durate e il percorso della cartella: cambiano a ogni passata e renderebbero i ritentativi non ripetibili.
  // Via anche le righe dello stack, tranne quelle dentro soluzione.ts (dicono al modello la riga sbagliata), e il percorso in forma di URL
  // (con lo spazio di «AI locale» diventa AI%20locale). Corretto il 13 novembre sera: fino ad allora lo stack riempiva i 2.000 caratteri
  // mostrati al ritentativo e nascondeva parte degli errori (22-varint: 2 test falliti visibili su 3), in tutte le passate allo stesso modo
  // via anche, quando il codice esaurisce la memoria, le righe del garbage collector e della pila nativa (processo, indirizzi, tempi):
  // cambiano a ogni esecuzione e riempivano gli ultimi 2.000 caratteri mostrati al modello, nascondendo «heap out of memory»
  // (14 novembre sera: 10-csv diverso fra due passate greedy identiche per questo)
  const out = r.error ? `I test non finiscono entro 20 secondi (${r.error.code}).`
    : (r.stdout + r.stderr).replace(/ \([\d.]+ms\)|^.*duration_ms.*\n|^\s+at (?!.*soluzione\.ts).*\n|^ *\d+: 0x[0-9a-f]+ .*\n/gm, '').replace(/<--- Last few GCs --->[\s\S]*?(?=FATAL ERROR|$)/, '').replaceAll(pathToFileURL(dir).href, '.').replaceAll(dir, '.');
  scriviSicuro(path.join(dir, 'test.txt'), out);   // 2026-12-02: senza seguire collegamenti
  // test superati dal riassunto di node:test («ℹ pass N»): l'harness sceglie il candidato che ne supera di più
  const pass = Number(out.match(/^\S+ pass (\d+)$/m)?.[1] ?? 0), fail = Number(out.match(/^\S+ fail (\d+)$/m)?.[1] ?? 0);
  // corretto il 2026-11-30, dopo le prove: riuscito solo con almeno un test superato e nessun fallimento, non più con il solo codice
  // di uscita 0 (un process.exit(0) all'import di soluzione.ts usciva con 0 senza eseguire test)
  return { ok: r.status === 0 && pass > 0 && fail === 0, out, pass, fail };
}

// il blocco di codice più lungo; se la risposta è troncata e il blocco non si chiude, tutto il testo
export const estrai = t => [...t.matchAll(/```\w*\n([\s\S]*?)```/g)].map(m => m[1]).sort((a, b) => b.length - a.length)[0] ?? t.replace(/^```\w*\n/, '');

// blocchi test( mostrati al modello: l'intestazione (import) e uno su due, come TEST_VISIBILI ha sempre fatto
// in Python i blocchi sono i metodi test_ dell'unica classe, nell'ordine del file
export const visibili = test => test.split(py(test) ? /^(?=    def test_)/m : /^(?=test\()/m).filter((p, i) => i === 0 || i % 2 === 1).join('');

// Per gli script della cascata sui file salvati: i compiti scelti con COMPITI ed ELENCO, con le stesse regole di gira.mjs
// (senza variabili: i 36 di compiti/). sol è il nome del file consegnato nella cartella giudizio/ di una passata.
export function compiti() {
  const dir = process.env.COMPITI ? path.resolve(process.env.COMPITI) : path.join(QUI, 'compiti');
  const elenco = process.env.ELENCO && new Set(fs.readFileSync(process.env.ELENCO, 'utf8').split('\n').map(r => r.trim()).filter(Boolean));
  return fs.readdirSync(dir).filter(f => /^\d+-.*\.md$/.test(f) && (!elenco || elenco.has(f.slice(0, -3)))).sort().map(f => {
    const [testo, test, rif] = fs.readFileSync(path.join(dir, f), 'utf8').split(/^--- (?:test|riferimento)\n/m);
    return { f, nome: f.slice(0, -3), testo, test, rif, sol: py(test) ? 'soluzione.py' : 'soluzione.ts', miei: f.slice(0, -3) + (py(test) ? '.test.py' : '.test.ts') };
  });
}

// nomi dei test falliti in un esito di prova() (test = il file di test usato); null se l'esito è negativo ma i nomi non si leggono
export function falliti(r, test) {
  if (r.ok) return new Set();
  const n = py(test) ? [...r.out.matchAll(/^(?:FAIL|ERROR): (test_\w+)/gm)].map(m => m[1])
    : [...r.out.matchAll(/^\s*✖ (.+?)\s*$/gm)].map(m => m[1]).filter(x => x !== 'failing tests:');
  return n.length ? new Set(n) : null;
}
