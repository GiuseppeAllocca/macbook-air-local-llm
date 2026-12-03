// Motivi della regola a coppie (scelta.mjs) sui compiti 245, 251, 255 della lettura del 27B del 17/11. Solo lettura.
// uso: COMPITI=strumenti/banco/nuovi node strumenti/motivi-27b.mjs
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
const R = import.meta.dirname;
const { scegli } = await import(R + '/harness/scelta.mjs'); const { compiti, visibili, py, leggiSicuro } = await import(R + '/banco/prova.mjs');
const C = 'misure/1116-2214-s2-cascata', Q = 'misure/1117-0131-s2-27b';
for (const { nome, test, sol } of compiti()) {
  if (!['245', '251', '255'].includes(nome.slice(0, 3))) continue;
  const est = py(test) ? 'py' : 'ts', l = leggiSicuro;   // giudizio/: solo file regolari (2026-12-02)
  const s = scegli(fs.mkdtempSync(path.join(os.tmpdir(), 'mot-')), l(path.join(C, nome, 'giudizio', sol)), l(path.join(Q, nome, 'giudizio', sol)), visibili(test), l(path.join(C, 'test-modello', `${nome}.test.${est}`)));
  console.log(nome, JSON.stringify(s));
}
