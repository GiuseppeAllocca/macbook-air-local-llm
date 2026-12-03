// Incrocia i sonni del Mac (pmset -g log salvato in un file) con i tempi dei compiti di una o più passate (PIANO-2026-11-17.md, passo 4.1).
// Intervallo di un compito: dalla fine del compito prima (ultimo file scritto) alla sua fine; il primo parte da fine − i suoi secondi
// (somma di stadio.json per la cascata, colonna 4 di banco.txt per le passate semplici).
// Un compito è «sporco» se il suo intervallo tocca un sonno (riga Sleep fino al Wake o DarkWake dopo). Non cambia niente: stampa soltanto.
// uso: node strumenti/sonni.mjs <pmset-log.txt> <cartella-passata>...      node strumenti/sonni.mjs --prova
import fs from 'node:fs';
import path from 'node:path';

export function sonni(testo) {
  const ev = [];
  for (const r of testo.split('\n')) {
    const m = r.match(/^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d) ([+-]\d\d)(\d\d) (Sleep|Wake|DarkWake) *\t/);   // non «Wake Requests»: sono risvegli programmati
    if (m) ev.push({ t: Date.parse(`${m[1].replace(' ', 'T')}${m[2]}:${m[3]}`), tipo: m[4] });
  }
  const out = [];
  for (let i = 0; i < ev.length; i++) {
    if (ev[i].tipo !== 'Sleep') continue;
    const fine = ev.slice(i + 1).find(e => e.tipo !== 'Sleep');
    out.push({ da: ev[i].t, a: fine ? fine.t : Infinity });
  }
  return out;
}

function ultimoFile(dir) {
  let max = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    max = Math.max(max, e.isDirectory() ? ultimoFile(p) : fs.statSync(p).mtimeMs);
  }
  return max;
}

export function intervalli(compiti) {   // compiti: [{nome, fine, secondi}] → con inizio
  const ord = [...compiti].sort((a, b) => a.fine - b.fine);
  return ord.map((c, i) => ({ ...c, inizio: i ? ord[i - 1].fine : c.fine - c.secondi * 1000 }));
}

export function sporchi(comp, ss) {
  return comp.map(c => {
    const tocca = ss.filter(s => s.da < c.fine && s.a > c.inizio);
    const dormito = tocca.reduce((n, s) => n + Math.min(s.a, c.fine) - Math.max(s.da, c.inizio), 0);
    return { ...c, sonni: tocca.length, dormitoS: Math.round(dormito / 1000) };
  });
}

export function leggiPassata(dir) {
  // secondi da stadio.json (cascata); per le passate semplici (gira.mjs, nessuno stadio.json) dalla colonna 4 di banco.txt
  const fb = path.join(dir, 'banco.txt'), riga = {};
  if (fs.existsSync(fb)) for (const c of fs.readFileSync(fb, 'utf8').split('\n').map(r => r.split(' '))) if (/^(OK|NO)$/.test(c[1])) riga[c[0]] = Number(c[3]) || 0;
  return fs.readdirSync(dir).filter(n => /^\d{3}-/.test(n) && fs.statSync(path.join(dir, n)).isDirectory()).flatMap(n => {
    const fs_ = path.join(dir, n, 'stadio.json');
    if (fs.existsSync(fs_)) {
      const st = JSON.parse(fs.readFileSync(fs_, 'utf8'));
      return [{ nome: n, fine: ultimoFile(path.join(dir, n)), secondi: Object.values(st.secondi || {}).reduce((a, b) => a + (b || 0), 0) }];
    }
    return n in riga ? [{ nome: n, fine: ultimoFile(path.join(dir, n)), secondi: riga[n] }] : [];
  });
}

const ora = t => new Date(t).toTimeString().slice(0, 8);

const principale = process.argv[1]?.endsWith('sonni.mjs');   // importato da un altro script: niente riga di comando
if (principale && process.argv[2] === '--prova') {
  const log = [
    '2026-11-16 19:12:00 +0100 Sleep               \tEntering Sleep state due to \'Clamshell Sleep\'',
    '2026-11-16 19:12:02 +0100 Wake Requests       \t[process=mDNSResponder request=Maintenance]',
    '2026-11-16 19:30:00 +0100 DarkWake           \tDarkWake from Deep Idle',
    '2026-11-16 19:30:10 +0100 Sleep               \tEntering Sleep state',
    '2026-11-16 20:40:00 +0100 Wake                \tWake from Deep Idle',
    '2026-11-16 20:41:00 +0100 Assertions          \tSummary',
  ].join('\n');
  const ss = sonni(log);
  console.assert(ss.length === 2 && ss[0].a - ss[0].da === 18 * 60e3, 'due sonni, il primo di 18 minuti');
  const t = s => Date.parse(`2026-11-16T${s}+01:00`);
  const c = sporchi(intervalli([
    { nome: 'a', fine: t('19:00:00'), secondi: 60 },
    { nome: 'b', fine: t('20:45:00'), secondi: 100 },   // dalle 19:00 alle 20:45: tocca tutti e due
    { nome: 'c', fine: t('20:50:00'), secondi: 50 },
  ]), ss);
  console.assert(c[0].sonni === 0 && c[1].sonni === 2 && c[2].sonni === 0, 'solo b è sporco');
  console.assert(c[1].dormitoS === 18 * 60 + (70 * 60 - 10), 'b ha dormito 18 min + 69 min 50 s');
  // passata semplice senza stadio.json: i secondi vengono da banco.txt
  const os = await import('node:os'), T = fs.mkdtempSync(path.join(os.tmpdir(), 'sonni-prova-'));
  for (const n of ['101-a.ts', '103-b.ts']) { fs.mkdirSync(path.join(T, n)); fs.writeFileSync(path.join(T, n, 'x'), ''); }
  fs.writeFileSync(path.join(T, 'banco.txt'), 'compito esito tentativi secondi\n101-a.ts OK 1 30 0\n103-b.ts NO 3 45 0\nRISOLTI 1/2\n');
  const pp = leggiPassata(T);
  console.assert(pp.length === 2 && pp.find(x => x.nome === '103-b.ts').secondi === 45, 'passata semplice: 2 compiti, secondi da banco.txt');
  fs.rmSync(T, { recursive: true });
  console.log('prova sonni: OK');
} else if (principale) {
  const [log, ...dirs] = process.argv.slice(2);
  if (!log || !dirs.length) { console.error('uso: node strumenti/sonni.mjs <pmset-log.txt> <cartella-passata>...'); process.exit(2); }
  const ss = sonni(fs.readFileSync(log, 'utf8'));
  for (const d of dirs) {
    const c = sporchi(intervalli(leggiPassata(d)), ss);
    console.log(`${d}: ${c.length} compiti, sporchi ${c.filter(x => x.sonni).length}`);
    for (const x of c) {
      const muro = Math.round((x.fine - x.inizio) / 1000);
      if (x.sonni) console.log(`  SPORCO ${x.nome} ${ora(x.inizio)}–${ora(x.fine)} muro ${muro} s, stadi ${x.secondi} s, dormito ${x.dormitoS} s (${x.sonni} sonni)`);
    }
  }
}
