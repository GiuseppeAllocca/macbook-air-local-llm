// Confronto appaiato di due passate del banco (PIANO.md 0.1, punto 5): compiti che cambiano esito, p di McNemar esatto,
// rapporto dei tempi e dei token generati. Si confrontano solo i compiti presenti in tutte e due le passate.
// uso: node strumenti/confronta.mjs <cartella o banco.txt A> <cartella o banco.txt B>      node strumenti/confronta.mjs --prova
import fs from 'node:fs';
import path from 'node:path';

// righe «compito esito tentativi secondi token ...» di banco.txt
export function leggi(p) {
  const f = fs.statSync(p).isDirectory() ? path.join(p, 'banco.txt') : p;
  return Object.fromEntries(fs.readFileSync(f, 'utf8').split('\n').map(r => r.split(' ')).filter(c => /^\d\d+-/.test(c[0]) && /^(OK|NO)$/.test(c[1]))
    .map(c => [c[0], { ok: c[1] === 'OK', secondi: Number(c[3]), token: Number(c[4]) }]));
}

// p bilaterale esatto di McNemar: binomiale con n = coppie discordanti, probabilità 1/2
export function mcnemar(b, c) {
  const n = b + c, k = Math.min(b, c);
  if (n === 0) return 1;
  let s = 0, comb = 1;
  for (let i = 0; i <= k; i++) { if (i > 0) comb = comb * (n - i + 1) / i; s += comb; }
  return Math.min(1, 2 * s / 2 ** n);
}

export function confronta(A, B) {
  const comuni = Object.keys(A).filter(k => k in B).sort();
  const soloA = comuni.filter(k => A[k].ok && !B[k].ok), soloB = comuni.filter(k => !A[k].ok && B[k].ok);
  const somma = (X, campo) => comuni.reduce((s, k) => s + X[k][campo], 0);
  return { comuni: comuni.length, okA: comuni.filter(k => A[k].ok).length, okB: comuni.filter(k => B[k].ok).length, soloA, soloB,
    p: mcnemar(soloA.length, soloB.length), tempi: somma(B, 'secondi') / somma(A, 'secondi'), token: somma(B, 'token') / somma(A, 'token') };
}

const principale = process.argv[1]?.endsWith('confronta.mjs');   // importato da un altro script: niente riga di comando
if (principale && process.argv[2] === '--prova') {
  const assert = (await import('node:assert/strict')).default;
  assert.equal(mcnemar(0, 0), 1);
  assert.ok(Math.abs(mcnemar(0, 6) - 0.03125) < 1e-12);   // 2 × (1/2)^6
  assert.ok(Math.abs(mcnemar(1, 5) - 0.21875) < 1e-12);   // 2 × 7/64
  assert.equal(mcnemar(3, 3), 1);
  const A = { '01-a': { ok: true, secondi: 10, token: 100 }, '02-b': { ok: false, secondi: 30, token: 300 }, '03-c': { ok: true, secondi: 10, token: 100 } };
  const B = { '01-a': { ok: true, secondi: 10, token: 100 }, '02-b': { ok: true, secondi: 60, token: 600 }, '04-d': { ok: true, secondi: 1, token: 1 } };
  const r = confronta(A, B);
  assert.equal(r.comuni, 2); assert.deepEqual(r.soloB, ['02-b']); assert.deepEqual(r.soloA, []);
  assert.ok(Math.abs(r.tempi - 70 / 40) < 1e-12);
  console.log('prova senza modello: OK');
} else if (principale && process.argv.length >= 4) {
  const r = confronta(leggi(process.argv[2]), leggi(process.argv[3]));
  console.log(`compiti in comune ${r.comuni}: A ${r.okA}, B ${r.okB}`);
  console.log(`solo A risolve: ${r.soloA.join(' ') || '-'}\nsolo B risolve: ${r.soloB.join(' ') || '-'}`);
  console.log(`McNemar esatto p = ${r.p.toFixed(3)}; tempo B/A ${r.tempi.toFixed(2)}; token B/A ${r.token.toFixed(2)}`);
} else if (principale) console.log('uso: node strumenti/confronta.mjs <passata A> <passata B>');
