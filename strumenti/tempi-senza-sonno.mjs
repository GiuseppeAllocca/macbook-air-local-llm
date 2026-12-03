// Tempi dei profili della cascata senza i sonni del Mac (PIANO-2026-11-17.md, regola 3.3: ogni numero ha un comando), senza GPU.
// Per ogni compito toccato da un sonno (sonni.mjs sulle passate vere, dove gli orari dei file sono quelli della notte):
//   d = secondi dormiti, T = somma dei secondi di stadio.json, P = secondi degli stadi che il profilo conta;
//   il sonno dentro P sta fra max(0, d − (T − P)) e min(P, d) (non si sa in quale stadio è caduto).
// Profili (cartelle accanto alla cascata unita): -leggero (greedy, più l'agente se la sua consegna è dell'agente), -casa (greedy,
// controllo, ritentativo), -finale-senza27b e -finale (tutti gli stadi; il 27B si somma a parte e non ha sonni da togliere).
// uso: node strumenti/tempi-senza-sonno.mjs <pmset-log.txt> <cascata unita> <passata vera>...      … --prova
import fs from 'node:fs';
import path from 'node:path';
import { sonni, intervalli, sporchi } from './sonni.mjs';

const STADI = { casa: ['greedy', 'controllo', 'ritentativo'], 'finale-senza27b': null, finale: null };

function leggiPassata(dir) {   // come in sonni.mjs: fine = ultimo file scritto, secondi = somma di stadio.json
  const ultimo = d => Math.max(0, ...fs.readdirSync(d, { withFileTypes: true }).map(e => e.isDirectory() ? ultimo(path.join(d, e.name)) : fs.statSync(path.join(d, e.name)).mtimeMs));
  return fs.readdirSync(dir).filter(n => /^\d{3}-/.test(n) && fs.existsSync(path.join(dir, n, 'stadio.json'))).map(n => {
    const s = JSON.parse(fs.readFileSync(path.join(dir, n, 'stadio.json'), 'utf8')).secondi ?? {};
    return { nome: n, fine: ultimo(path.join(dir, n)), secondi: Object.values(s).reduce((a, b) => a + (b || 0), 0) };
  });
}
const banco = d => fs.readFileSync(path.join(d, 'banco.txt'), 'utf8').split('\n').map(r => r.split(' ')).filter(c => /^\d{3}-/.test(c[0]) && /^(OK|NO)$/.test(c[1]));

// dormiti: {compito: secondi}; stadi(compito) → secondi per stadio; profili: {nome: {righe di banco.txt}}
export function calcola(dormiti, stadi, profili) {
  const out = {};
  for (const [nome, righe] of Object.entries(profili)) {
    let contati = 0, min = 0, max = 0;
    for (const c of righe) {
      contati += Number(c[3]);
      const d = dormiti[c[0]]; if (!d) continue;
      const s = stadi(c[0]), T = Object.values(s).reduce((a, b) => a + b, 0);
      const k = nome === 'leggero' ? ['greedy', ...(c[6] === 'agente' ? ['agente'] : [])] : STADI[nome] ?? Object.keys(s);
      const P = k.reduce((a, x) => a + (s[x] ?? 0), 0);
      min += Math.max(0, d - (T - P)); max += Math.min(P, d);
    }
    out[nome] = { contati, senzaMin: contati - max, senzaMax: contati - min };
  }
  return out;
}

const principale = process.argv[1]?.endsWith('tempi-senza-sonno.mjs');   // importato da un altro script: niente riga di comando
if (principale && process.argv[2] === '--prova') {
  // i tre compiti sporchi della notte S2 (secondi veri), profili ridotti a quei compiti: deve ridare il calcolo a mano delle 03:30
  const assert = (await import('node:assert/strict')).default;
  const st = { a: { greedy: 138, controllo: 59, ritentativo: 47, agente: 1727 }, b: { greedy: 983, controllo: 1532 }, c: { greedy: 1158, controllo: 31, ritentativo: 36 } };
  const d = { a: 1605, b: 2470, c: 1136 };
  const r = (n, sec, stadio = '-') => [n, 'OK', '-', String(sec), '0', '-', stadio];
  const x = calcola(d, n => st[n], {
    leggero: [r('a', 138), r('b', 983), r('c', 1158), r('z', 100, 'agente')],
    casa: [r('a', 244), r('b', 2515), r('c', 1225)],
    finale: [r('a', 1971), r('b', 2515), r('c', 1225)],
  });
  assert.deepEqual(x.leggero, { contati: 2379, senzaMin: 2379 - 2257, senzaMax: 2379 - 2007 });
  assert.deepEqual(x.casa, { contati: 3984, senzaMin: 3984 - 3850, senzaMax: 3984 - 3606 });
  assert.deepEqual(x.finale, { contati: 5711, senzaMin: 5711 - 5211, senzaMax: 5711 - 5211 });
  console.log('prova di tempi-senza-sonno.mjs: OK');
} else if (principale) {
  const [log, C, ...passate] = process.argv.slice(2);
  if (!log || !C || !passate.length) { console.error('uso: node strumenti/tempi-senza-sonno.mjs <pmset-log.txt> <cascata unita> <passata vera>...'); process.exit(2); }
  const ss = sonni(fs.readFileSync(log, 'utf8')), dormiti = {};
  for (const p of passate) for (const c of sporchi(intervalli(leggiPassata(p)), ss)) if (c.sonni) dormiti[c.nome] = (dormiti[c.nome] ?? 0) + c.dormitoS;
  const stadi = n => JSON.parse(fs.readFileSync(path.join(C, n, 'stadio.json'), 'utf8')).secondi ?? {};
  const profili = {};
  for (const p of ['leggero', 'casa', 'finale-senza27b', 'finale']) { const d = `${C.replace(/\/$/, '')}-${p}`; if (fs.existsSync(path.join(d, 'banco.txt'))) profili[p] = banco(d); }
  const base = process.env.BASE ?? 'misure/base-sviluppo-60', sb = banco(base).reduce((a, c) => a + Number(c[3]), 0);
  console.log(`sonni dentro i compiti: ${Object.entries(dormiti).map(([n, s]) => `${n} ${s} s`).join(', ') || 'nessuno'}; base ${sb} s (${base})`);
  const m = s => Math.round(s / 60), x = s => (s / sb).toFixed(2).replace('.', ',');
  for (const [n, r] of Object.entries(calcola(dormiti, stadi, profili)))
    console.log(`${n}: contati ${r.contati} s (${m(r.contati)} min, x${x(r.contati)}); senza sonno ${r.senzaMin}..${r.senzaMax} s (${m(r.senzaMin)}-${m(r.senzaMax)} min, x${x(r.senzaMin)}..${x(r.senzaMax)})`);
}
