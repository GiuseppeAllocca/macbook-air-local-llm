// Harness «più candidati»: a ogni giro fino a CANDIDATI risposte con semi diversi, provate sui soli test visibili.
// Vince la prima che li passa tutti (i candidati in più si generano solo se servono); se nessuna passa, il giro dopo
// riparte da quella che ne supera di più, con l'uscita dei suoi test visibili. I test nascosti qui non entrano mai.
// uso: HARNESS=strumenti/harness/candidati.mjs CANDIDATI=2 SEME=1 BANCO=1 strumenti/prova.sh ...   (lo chiama gira.mjs)
//      node strumenti/harness/candidati.mjs --prova     prova senza modello
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { prova, estrai, visibili, recinto, scriviSicuro } from '../banco/prova.mjs';

const CANDIDATI = Number(process.env.CANDIDATI ?? 2), SEME = Number(process.env.SEME ?? 1), PRIMO_GREEDY = !!process.env.PRIMO_GREEDY;
// campionamento consigliato da Qwen per il MoE (riportato da Codex, non misurato qui)
const campiona = ragiona => ragiona ? { temperature: 0.6, top_p: 0.95, top_k: 20 } : { temperature: 0.7, top_p: 0.8, top_k: 20 };

export function risolvi({ messages, mostrati, dir, chiedi, giri = 3, ragionaDal = 2, candidati = CANDIDATI, primoGreedy = PRIMO_GREEDY }) {
  let msg = messages, migliore = null, chiamate = 0, token = 0, ms = 0, troncate = 0;
  for (let g = 1; g <= giri; g++) {
    const ragiona = g >= ragionaDal;
    let meglio = null;
    for (let c = 1; c <= candidati; c++) {
      // PRIMO_GREEDY=1: il candidato 1 di ogni giro a temperatura 0, come la base; gli altri campionati
      const piu = primoGreedy && c === 1 ? { temperature: 0 } : { ...campiona(ragiona), seed: SEME * 1000 + g * 10 + c };
      const j = chiedi(msg, ragiona, piu);
      chiamate++; token += j.timings?.predicted_n ?? 0; ms += j.timings?.predicted_ms ?? 0;
      if (j.choices[0].finish_reason === 'length') troncate++;
      const risposta = j.choices[0].message.content ?? '', codice = estrai(risposta), d = path.join(dir, `g${g}c${c}`);
      const e = prova(d, codice, mostrati);
      scriviSicuro(path.join(d, 'risposta.json'), JSON.stringify(j));   // dopo prova(): nella cartella ha scritto il codice del modello (2026-12-02)
      if (e.ok) return { codice, giri: g, chiamate, token, ms, troncate, visibiliOk: true };
      if (!meglio || e.pass > meglio.e.pass) meglio = { risposta, codice, e };
    }
    migliore = meglio;
    // stesso messaggio di gira.mjs, ma con l'uscita dei soli test visibili
    msg = [...msg, { role: 'assistant', content: meglio.risposta },
      { role: 'user', content: `I test falliscono. Ecco la fine del loro output:\n\n${meglio.e.out.slice(-2000)}\n\nCorreggi e riscrivi il file intero in un unico blocco \`\`\`${recinto(mostrati)}.` }];
  }
  return { codice: migliore.codice, giri, chiamate, token, ms, troncate, visibiliOk: false };
}

if (process.argv[2] === '--prova') {
  const assert = (await import('node:assert/strict')).default;
  const f = path.join(import.meta.dirname, '../../esempi/001-luhn.md')   /* corretto il 2026-11-30, dopo le prove: compito di esempio del repository (prima banco/compiti/08-luhn.md, non pubblicato) */;
  const [testo, test, rif] = fs.readFileSync(f, 'utf8').split(/^--- (?:test|riferimento)\n/m);
  const mostrati = visibili(test);
  const nascosti = test.split(/^(?=test\()/m).filter((p, i) => i >= 2 && i % 2 === 0).map(p => p.split('\n')[0]);
  assert.ok(nascosti.length > 0 && nascosti.every(n => !mostrati.includes(n)), 'i blocchi nascosti non devono essere fra i visibili');
  const blocco = c => '```ts\n' + c + '\n```';
  const vuoto = '', rotto = 'export function luhnValido(s: string): boolean { return true; }';
  // risposte finte in ordine: giro 1 = vuoto, rotto; giro 2 = riferimento
  const finte = [vuoto, rotto, rif], inviati = [];
  const chiedi = (m, ragiona, piu) => { inviati.push({ m: structuredClone(m), ragiona, piu }); return { choices: [{ message: { content: blocco(finte[inviati.length - 1]) } }], timings: { predicted_n: 10, predicted_ms: 100 } }; };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'candidati-'));
  const r = risolvi({ messages: [{ role: 'user', content: testo + blocco(mostrati) }], mostrati, dir, chiedi, candidati: 2 });

  assert.equal(r.codice.trim(), rif.trim(), 'deve scegliere il riferimento');
  assert.equal(r.giri, 2); assert.equal(r.chiamate, 3); assert.equal(r.visibiliOk, true);
  assert.ok(prova(path.join(dir, 'giudizio'), r.codice, test).ok, 'il riferimento passa anche i test nascosti');
  // il giro 2 riparte dal candidato con più test visibili superati (rotto passa «validi», vuoto nessuno)
  assert.ok(inviati[2].m.at(-2).content.includes('return true'), 'il giro 2 deve ripartire dal candidato migliore');
  assert.deepEqual(inviati.map(x => x.ragiona), [false, false, true], 'ragionamento dal secondo giro');
  assert.equal(new Set(inviati.map(x => x.piu.seed)).size, 3, 'semi diversi per ogni chiamata');
  const tutto = JSON.stringify(inviati.map(x => x.m));
  for (const n of nascosti) assert.ok(!tutto.includes(JSON.stringify(n).slice(1, -1)), `blocco nascosto inviato al modello: ${n}`);
  // senza nessun candidato che passi, resta il migliore sui visibili
  const solo = [vuoto, rotto]; let k = 0;
  const r2 = risolvi({ messages: [{ role: 'user', content: 'x' }], mostrati, dir: path.join(dir, 'b'), giri: 1, candidati: 2,
    chiedi: () => ({ choices: [{ message: { content: blocco(solo[k++]) } }] }) });
  assert.equal(r2.codice.trim(), rotto); assert.equal(r2.visibiliOk, false);
  // PRIMO_GREEDY: il candidato 1 a temperatura 0 senza seme, il 2 campionato con seme
  const piu = []; k = 0;
  risolvi({ messages: [{ role: 'user', content: 'x' }], mostrati, dir: path.join(dir, 'c'), giri: 1, candidati: 2, primoGreedy: true,
    chiedi: (m, rg, p) => { piu.push(p); return { choices: [{ message: { content: blocco(solo[k++]) } }] }; } });
  assert.deepEqual(piu[0], { temperature: 0 }); assert.equal(piu[1].temperature, 0.7); assert.ok(piu[1].seed);
  console.log('prova senza modello: OK');
}
