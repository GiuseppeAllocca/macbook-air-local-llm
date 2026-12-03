// Confronto di due prove di velocità (blocchi B2 e B3): token/s medi, bozze accettate e impronte del testo riga per riga.
// Legge velocita.txt di prova.sh («minuto token/s accettate/proposte impronta ...») oppure esegui.txt di velocita-riscrittura.mjs
// («compito token/s accettate/proposte token impronta»). Le righe si appaiano per posizione: stesso giro, stessa richiesta.
// Impronte diverse = testo diverso a temperatura 0: è un risultato da guardare, non rumore.
// uso: node strumenti/confronta-velocita.mjs <cartella o file A> <cartella o file B>      node strumenti/confronta-velocita.mjs --prova
import fs from 'node:fs';
import path from 'node:path';

export function leggiVelocita(p) {
  if (fs.statSync(p).isDirectory()) p = ['velocita.txt', 'esegui.txt'].map(f => path.join(p, f)).find(f => fs.existsSync(f));
  return fs.readFileSync(p, 'utf8').split('\n').map(r => r.trim().split(/\s+/)).filter(c => c.length >= 4 && /^\d+(\.\d+)?$/.test(c[1]) && /\//.test(c[2]))
    .map(c => { const [acc, prop] = c[2].split('/').map(Number); return { chiave: c[0], tps: Number(c[1]), acc, prop, impronta: c.find(x => /^[0-9a-f]{8}$/.test(x)) }; });
}

export function confrontaVelocita(A, B) {
  const n = Math.min(A.length, B.length), media = (v, k) => v.slice(0, n).reduce((s, x) => s + x[k], 0) / n;
  const somma = (v, k) => v.slice(0, n).reduce((s, x) => s + (Number.isFinite(x[k]) ? x[k] : 0), 0);
  const diverse = []; for (let i = 0; i < n; i++) if (A[i].impronta !== B[i].impronta) diverse.push(i);
  return { righe: n, tpsA: media(A, 'tps'), tpsB: media(B, 'tps'), rapporto: media(B, 'tps') / media(A, 'tps'),
    accA: somma(A, 'acc') / somma(A, 'prop'), accB: somma(B, 'acc') / somma(B, 'prop'), diverse };
}

if (process.argv[2] === '--prova') {
  const assert = (await import('node:assert/strict')).default;
  const os = await import('node:os');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'vel-'));
  fs.writeFileSync(path.join(d, 'a.txt'), 'minuto token/s bozze_accettate/proposte impronta_del_testo token_del_prompt prefill_token/s\n0 50.0 30/40 aaaaaaaa 30 600\n1 60.0 30/40 bbbbbbbb 30 600\n');
  fs.writeFileSync(path.join(d, 'b.txt'), 'compito token/s bozze_accettate/proposte token_generati impronta\n04-romani 66.0 35/40 300 aaaaaaaa\n07-lru 66.0 35/40 300 cccccccc\nTOTALE 600 token\n');
  const r = confrontaVelocita(leggiVelocita(path.join(d, 'a.txt')), leggiVelocita(path.join(d, 'b.txt')));
  assert.equal(r.righe, 2); assert.equal(r.tpsA, 55); assert.ok(Math.abs(r.rapporto - 1.2) < 1e-12);
  assert.equal(r.accA, 0.75); assert.equal(r.accB, 0.875); assert.deepEqual(r.diverse, [1]);
  console.log('prova senza modello: OK');
} else if (process.argv.length >= 4) {
  const r = confrontaVelocita(leggiVelocita(process.argv[2]), leggiVelocita(process.argv[3]));
  console.log(`righe appaiate ${r.righe}: token/s A ${r.tpsA.toFixed(1)}, B ${r.tpsB.toFixed(1)}, B/A ${r.rapporto.toFixed(3)}`);
  console.log(`bozze accettate A ${(100 * r.accA).toFixed(1)}%, B ${(100 * r.accB).toFixed(1)}%`);
  console.log(`impronte diverse: ${r.diverse.length ? r.diverse.join(' ') : 'nessuna'}`);
} else console.log('uso: node strumenti/confronta-velocita.mjs <A> <B>');
