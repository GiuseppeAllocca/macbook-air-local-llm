// Lettura del confronto «agente originale» contro «variante di Codex» (consegna nel primo messaggio), scritta il 18/11 prima dei dati
// (PIANO-2026-11-18.md, sezione 3). Unisce i blocchi di ogni braccio, controlla che ogni compito dell'elenco compaia una volta sola
// per braccio, poi conta: esiti appaiati (McNemar esatto), chiamate (colonna «tentativi» di banco.txt), secondi (colonna di banco.txt),
// token e tempo del server, risposte troncate e prime mosse che leggono ancora consegna.md (dai passi.jsonl). Applica il criterio di Codex.
// uso: node strumenti/leggi-variante.mjs --elenco <file> --O <cartella,...> --C <cartella,...>      node strumenti/leggi-variante.mjs --prova
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

function banco(dir) {
  return fs.readFileSync(path.join(dir, 'banco.txt'), 'utf8').split('\n').map(r => r.split(' '))
    .filter(c => /^\d\d+-/.test(c[0]) && /^(OK|NO)$/.test(c[1]))
    .map(c => ({ nome: c[0], ok: c[1] === 'OK', chiamate: Number(c[2]), secondi: Number(c[3]) }));
}

function traccia(dir, nome) {
  const f = path.join(dir, nome, 'passi.jsonl'), t = { righe: 0, prompt: 0, generati: 0, ms: 0, troncate: 0, leggeConsegna: false };
  if (!fs.existsSync(f)) return { ...t, manca: true };
  fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).forEach((r, i) => {
    let j; try { j = JSON.parse(r); } catch { return; }
    t.righe++;
    t.prompt += j.timings?.prompt_n ?? 0; t.generati += j.timings?.predicted_n ?? 0;
    t.ms += (j.timings?.prompt_ms ?? 0) + (j.timings?.predicted_ms ?? 0);
    if (j.choices?.[0]?.finish_reason === 'length') t.troncate++;
    const c = j.choices?.[0]?.message?.tool_calls?.[0]?.function;
    if (i === 0 && c?.name === 'leggi_file' && String(c.arguments).includes('consegna.md')) t.leggeConsegna = true;
  });
  return t;
}

function braccio(dirs, nomi) {
  const per = {}, doppioni = [], rifatti = [];
  for (const d of dirs) for (const r of banco(d)) {
    if (!nomi.includes(r.nome)) continue;
    if (per[r.nome]) { doppioni.push(r.nome); rifatti.push({ nome: r.nome, prima: per[r.nome].ok, dopo: r.ok }); }
    per[r.nome] = { ...r, ...traccia(d, r.nome) };   // a nome ripetuto vale l'ultima riga, ma il doppione si segnala
  }
  return { per, doppioni, rifatti, mancanti: nomi.filter(n => !per[n]) };
}

const binom = (n, k) => { let r = 1; for (let i = 1; i <= k; i++) r = r * (n - k + i) / i; return r; };
export function mcnemar(b, c) { const n = b + c; if (!n) return 1; let s = 0; for (let k = 0; k <= Math.min(b, c); k++) s += binom(n, k); return Math.min(1, 2 * s / 2 ** n); }

// Riprese (PIANO-2026-11-18, aggiunta delle 01:10): le cartelle di un braccio si danno in ordine di tempo; un compito rifatto vale con l'esito
// della cartella più recente e la coppia (prima, dopo) si riporta in `rifatti`. Solo i compiti mancanti rendono la lettura illeggibile.
// `senzaTempi`: compiti esclusi dal confronto dei secondi (alimentazione diversa fra i due bracci).
export function leggi({ nomi, O, C, senzaTempi = [] }) {
  const o = braccio(O, nomi), c = braccio(C, nomi);
  const somma = (b, k, esclusi = []) => nomi.reduce((s, n) => s + (esclusi.includes(n) ? 0 : (b.per[n]?.[k] ?? 0)), 0);
  const conta = (b, f) => nomi.filter(n => b.per[n] && f(b.per[n])).length;
  const persi = nomi.filter(n => o.per[n]?.ok && c.per[n] && !c.per[n].ok), guadagnati = nomi.filter(n => c.per[n]?.ok && o.per[n] && !o.per[n].ok);
  const r = {
    copertura: { O: { doppioni: o.doppioni, mancanti: o.mancanti }, C: { doppioni: c.doppioni, mancanti: c.mancanti } }, rifatti: { O: o.rifatti, C: c.rifatti }, senzaTempi,
    risolti: { O: conta(o, x => x.ok), C: conta(c, x => x.ok) }, persi, guadagnati, p: mcnemar(persi.length, guadagnati.length),
    chiamate: { O: somma(o, 'chiamate'), C: somma(c, 'chiamate') }, secondi: { O: somma(o, 'secondi', senzaTempi), C: somma(c, 'secondi', senzaTempi) },
    msServer: { O: somma(o, 'ms'), C: somma(c, 'ms') }, tokenPrompt: { O: somma(o, 'prompt'), C: somma(c, 'prompt') },
    tokenGenerati: { O: somma(o, 'generati'), C: somma(c, 'generati') }, troncate: { O: somma(o, 'troncate'), C: somma(c, 'troncate') },
    primaLetturaConsegna: { O: conta(o, x => x.leggeConsegna), C: conta(c, x => x.leggeConsegna) },
    tracceMancanti: { O: conta(o, x => x.manca), C: conta(c, x => x.manca) },
  };
  const completa = !o.mancanti.length && !c.mancanti.length;
  const prove = { 'copertura completa': completa, 'nessun compito perso': persi.length === 0, 'meno chiamate': r.chiamate.C < r.chiamate.O,
    'meno secondi': r.secondi.C < r.secondi.O, 'troncate non in aumento': r.troncate.C <= r.troncate.O };
  r.criterio = prove;
  r.esito = !completa ? 'NON LEGGIBILE (copertura incompleta: rifare i compiti mancanti con etichetta nuova)'
    : Object.values(prove).every(Boolean) ? 'CRITERIO SODDISFATTO (la promozione la decide Giuseppe)' : 'CRITERIO NON SODDISFATTO';
  return r;
}

function prova() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'leggi-variante-'));
  const passo = (nome, fr = 'tool_calls') => JSON.stringify({ choices: [{ finish_reason: fr, message: { tool_calls: [{ function: { name: nome, arguments: nome === 'leggi_file' ? '{"nome":"consegna.md"}' : '{}' } }] } }], timings: { prompt_n: 100, predicted_n: 10, prompt_ms: 50, predicted_ms: 50 } });
  const passata = (d, righe) => {
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'banco.txt'), 'compito esito tentativi secondi token_generati token/s x\n' + righe.map(([n, e, ch, s]) => `${n} ${e} ${ch} ${s} 0 0 x`).join('\n') + '\nRISOLTI\n');
    for (const [n, , ch, , prima = 'leggi_file', fr] of righe) { fs.mkdirSync(path.join(d, n)); fs.writeFileSync(path.join(d, n, 'passi.jsonl'), [passo(prima, fr), ...Array.from({ length: ch - 1 }, () => passo('esegui_test'))].join('\n')); }
  };
  const nomi = ['101-a.ts', '102-b.py', '103-c.ts'];
  passata(path.join(base, 'o1'), [['101-a.ts', 'OK', 4, 40], ['102-b.py', 'NO', 6, 60]]);
  passata(path.join(base, 'o2'), [['103-c.ts', 'OK', 4, 40]]);
  passata(path.join(base, 'c1'), [['101-a.ts', 'OK', 3, 30, 'scrivi_file'], ['102-b.py', 'OK', 5, 50, 'scrivi_file'], ['103-c.ts', 'OK', 3, 30, 'scrivi_file']]);
  let r = leggi({ nomi, O: [path.join(base, 'o1'), path.join(base, 'o2')], C: [path.join(base, 'c1')] });
  assert.deepEqual(r.risolti, { O: 2, C: 3 }); assert.deepEqual(r.guadagnati, ['102-b.py']); assert.equal(r.persi.length, 0);
  assert.deepEqual(r.chiamate, { O: 14, C: 11 }); assert.deepEqual(r.primaLetturaConsegna, { O: 3, C: 0 });
  assert.match(r.esito, /^CRITERIO SODDISFATTO/);
  // un compito perso e una risposta troncata: il criterio non passa
  passata(path.join(base, 'c2'), [['101-a.ts', 'NO', 3, 30, 'scrivi_file', 'length'], ['102-b.py', 'OK', 5, 50, 'scrivi_file'], ['103-c.ts', 'OK', 3, 30, 'scrivi_file']]);
  r = leggi({ nomi, O: [path.join(base, 'o1'), path.join(base, 'o2')], C: [path.join(base, 'c2')] });
  assert.deepEqual(r.persi, ['101-a.ts']); assert.equal(r.troncate.C, 1); assert.match(r.esito, /^CRITERIO NON SODDISFATTO/);
  // copertura: compito mancante e doppione
  r = leggi({ nomi, O: [path.join(base, 'o1'), path.join(base, 'o1')], C: [path.join(base, 'c1')] });
  assert.deepEqual(r.copertura.O.mancanti, ['103-c.ts']); assert.deepEqual(r.copertura.O.doppioni, ['101-a.ts', '102-b.py']); assert.match(r.esito, /^NON LEGGIBILE/);
  // ripresa: un compito rifatto vale con l'ultimo esito e si riporta; i doppioni non rendono illeggibile la lettura
  passata(path.join(base, 'o3'), [['102-b.py', 'OK', 5, 50]]);
  r = leggi({ nomi, O: [path.join(base, 'o1'), path.join(base, 'o2'), path.join(base, 'o3')], C: [path.join(base, 'c1')], senzaTempi: ['101-a.ts'] });
  assert.deepEqual(r.rifatti.O, [{ nome: '102-b.py', prima: false, dopo: true }]); assert.equal(r.risolti.O, 3); assert.equal(r.persi.length, 0);
  assert.deepEqual(r.secondi, { O: 40 + 50, C: 50 + 30 }); assert.doesNotMatch(r.esito, /^NON LEGGIBILE/);
  assert.equal(mcnemar(0, 8).toFixed(4), '0.0078'); assert.equal(mcnemar(3, 5).toFixed(3), '0.727');
  fs.rmSync(base, { recursive: true });
  console.log('prova senza modello: OK');
}

if (process.argv[2] === '--prova') prova();
else if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const a = process.argv.slice(2), opz = k => { const i = a.indexOf(k); return i < 0 ? '' : a[i + 1] ?? ''; }, val = k => { const i = a.indexOf(k); if (i < 0 || !a[i + 1]) { console.error('uso: node strumenti/leggi-variante.mjs --elenco <file> --O <cartella,...> --C <cartella,...>'); process.exit(1); } return a[i + 1]; };
  const nomi = fs.readFileSync(val('--elenco'), 'utf8').split('\n').map(s => s.trim()).filter(Boolean);
  console.log(JSON.stringify(leggi({ nomi, O: val('--O').split(','), C: val('--C').split(','), senzaTempi: opz('--senza-tempi').split(',').filter(Boolean) }), null, 1));
}
