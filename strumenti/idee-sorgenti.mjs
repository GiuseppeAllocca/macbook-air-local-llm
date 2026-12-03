// Idee dai sorgenti degli altri harness, misurate sui file già salvati (PIANO-2026-11-18.md, sezione 2). Solo lettura, nessun modello.
// Dati: le tracce dell'agente della cascata di sviluppo del 16/11 (un `passi.jsonl` per compito) e, per rifare l'uscita dei test, le
// soluzioni scritte dal modello (argomenti di scrivi_file) rigiocate con lo stesso giudice del banco (`prova.mjs`, sandbox `chiuso.sb`).
// uso: node strumenti/idee-sorgenti.mjs [cartella-passata]      node strumenti/idee-sorgenti.mjs --prova
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { visibili, prova, estrai } from './banco/prova.mjs';

const QUI = path.join(import.meta.dirname, '..');
export const MARCATORE = /(✖|^not ok|FAIL:|ERROR:|AssertionError|Error:|\bfail [1-9])/m;

export function chiamate(righe) {   // da passi.jsonl: [{ nome, args, ms, cache, prompt, generati }]
  return righe.map(r => {
    let j; try { j = JSON.parse(r); } catch { return null; }
    const f = j.choices?.[0]?.message?.tool_calls?.[0]?.function, t = j.timings ?? {};
    return f ? { nome: f.name, args: f.arguments, ms: (t.prompt_ms ?? 0) + (t.predicted_ms ?? 0), cache: t.cache_n ?? 0, prompt: t.prompt_n ?? 0, generati: t.predicted_n ?? 0 } : { nome: null, args: '', ms: (t.prompt_ms ?? 0) + (t.predicted_ms ?? 0), cache: t.cache_n ?? 0, prompt: t.prompt_n ?? 0, generati: t.predicted_n ?? 0 };
  }).filter(Boolean);
}

// 1. ripetizioni: chiamate identiche di fila, letture ripetute, test rilanciati senza scrittura in mezzo, scrittura identica alla precedente
export function ripetizioni(cs) {
  const ev = { identicheDiFila: 0, lettureRipetute: 0, testSenzaModifica: 0, scritturaIdentica: 0, ms: 0, piuLungaSerie: 1 };
  let serie = 1, letti = new Set(), scrittoDopoTest = true, ultima = null;
  cs.forEach((c, i) => {
    const prec = cs[i - 1];
    if (prec && c.nome && c.nome === prec.nome && c.args === prec.args) { ev.identicheDiFila++; ev.ms += c.ms; serie++; ev.piuLungaSerie = Math.max(ev.piuLungaSerie, serie); } else serie = 1;
    if (c.nome === 'leggi_file') { if (letti.has(c.args)) { ev.lettureRipetute++; ev.ms += c.ms; } letti.add(c.args); }
    if (c.nome === 'scrivi_file') { if (ultima === c.args) { ev.scritturaIdentica++; ev.ms += c.ms; } ultima = c.args; scrittoDopoTest = true; }
    if (c.nome === 'esegui_test') { if (!scrittoDopoTest) { ev.testSenzaModifica++; ev.ms += c.ms; } scrittoDopoTest = false; }
  });
  return ev;
}

// 2. read-guard-edit: scritture su un file mai letto né scritto prima nella stessa traccia
export function scrittureSenzaLettura(cs) {
  const noti = new Set(['consegna.md', 'prova.test.ts', 'prova_test.py']); let n = 0, primeScritture = 0, scrittureTotali = 0;
  for (const c of cs) {
    let a = {}; try { a = JSON.parse(c.args || '{}'); } catch { /* argomenti non validi */ }
    if (c.nome === 'leggi_file') noti.add(a.nome);
    if (c.nome === 'scrivi_file') { scrittureTotali++; if (!noti.has(a.nome)) { n++; if (!primeScritture++) { /* la prima è per forza su un file mai letto */ } } noti.add(a.nome); }
  }
  return { scrittureSuFileIgnoto: n, scrittureTotali };
}

// 3-4. uscita dei test rigiocata: lunghezza prima del taglio a 2.000 caratteri, primo errore dentro o fuori dalla finestra mostrata
export function finestra(out, taglio = 2000) {
  const i = out.search(MARCATORE);
  return { lunghezza: out.length, oltreTaglio: out.length > taglio, primoErrore: i, primoErroreVisibile: i < 0 ? null : i >= out.length - taglio };
}

// 5. per turno: token riletti dalla cache, elaborati da capo, generati
export function perTurno(cs) {
  const t = {};
  cs.forEach((c, i) => { const k = Math.min(i + 1, 8); (t[k] ??= { n: 0, cache: 0, prompt: 0, generati: 0, ms: 0 }); const x = t[k]; x.n++; x.cache += c.cache; x.prompt += c.prompt; x.generati += c.generati; x.ms += c.ms; });
  return t;
}

function esegui(cartella) {
  const esiti = Object.fromEntries(fs.readFileSync(path.join(cartella, 'banco.txt'), 'utf8').split('\n').map(r => r.split(' '))
    .filter(c => /^\d\d+-/.test(c[0]) && /^(OK|NO)$/.test(c[1])).map(c => [c[0], c[1] === 'OK']));
  const nomi = fs.readdirSync(cartella).filter(n => fs.existsSync(path.join(cartella, n, 'agente', 'passi.jsonl'))).sort();
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'idee-')));
  const per = [];
  for (const nome of nomi) {
    const cs = chiamate(fs.readFileSync(path.join(cartella, nome, 'agente', 'passi.jsonl'), 'utf8').trim().split('\n').filter(Boolean));
    const md = fs.readFileSync(path.join(QUI, 'strumenti/banco/nuovi', nome + '.md'), 'utf8'), [, test] = md.split(/^--- (?:test|riferimento)\n/m), mostrati = visibili(test);
    // ogni versione scritta dal modello, rigiocata con i test visibili: pass/fail, lunghezza e finestra dell'uscita
    const versioni = [];
    cs.filter(c => c.nome === 'scrivi_file').forEach((c, k) => {
      let a; try { a = JSON.parse(c.args); } catch { return; }
      const codice = /^\s*```/.test(a.contenuto) ? estrai(a.contenuto) : a.contenuto;
      const e = prova(path.join(tmp, nome.replace(/\W/g, '_') + '-' + k), codice, mostrati);
      versioni.push({ ok: e.ok, pass: e.pass, fail: e.fail, ...finestra(e.out), uscita: e.out.replace(/\s+/g, ' ').slice(0, 80) });
    });
    const senzaProgresso = versioni.filter((v, k) => k > 0 && !v.ok && !versioni[k - 1].ok && v.pass === versioni[k - 1].pass && v.fail === versioni[k - 1].fail).length;
    per.push({ nome, finaleOK: esiti[nome], turni: cs.length, ripetizioni: ripetizioni(cs), ...scrittureSenzaLettura(cs), versioni, senzaProgresso, msTotale: cs.reduce((s, c) => s + c.ms, 0), perTurno: perTurno(cs) });
  }
  fs.rmSync(tmp, { recursive: true });
  return per;
}

function prova_() {
  const A = (n, a, ms = 10) => ({ nome: n, args: a, ms, cache: 5, prompt: 7, generati: 3 });
  const cs = [A('leggi_file', '{"nome":"consegna.md"}'), A('leggi_file', '{"nome":"consegna.md"}'), A('scrivi_file', '{"nome":"soluzione.ts","contenuto":"x"}'), A('esegui_test', '{}'), A('esegui_test', '{}'), A('scrivi_file', '{"nome":"soluzione.ts","contenuto":"x"}'), A('fine', '{}')];
  const r = ripetizioni(cs);
  assert.deepEqual([r.identicheDiFila, r.lettureRipetute, r.testSenzaModifica, r.scritturaIdentica], [2, 1, 1, 1]);
  assert.equal(scrittureSenzaLettura(cs).scrittureSuFileIgnoto, 1); assert.equal(scrittureSenzaLettura(cs).scrittureTotali, 2);
  const o = 'x'.repeat(2500) + '\n✖ test uno\nfine'; assert.equal(finestra(o).oltreTaglio, true); assert.equal(finestra(o).primoErroreVisibile, true);
  const p = '✖ test uno\n' + 'y'.repeat(2500); assert.equal(finestra(p).primoErroreVisibile, false); assert.equal(finestra('tutto bene').primoErrore, -1);
  assert.equal(perTurno(cs)[1].cache, 5); assert.equal(perTurno(cs)[7].n, 1);
  assert.equal(chiamate(['{"choices":[{"message":{"tool_calls":[{"function":{"name":"fine","arguments":"{}"}}]}}],"timings":{"prompt_ms":1,"predicted_ms":2}}', 'non json'])[0].ms, 3);
  console.log('prova senza modello: OK');
}

if (process.argv[2] === '--prova') prova_();
else if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(JSON.stringify(esegui(path.resolve(process.argv[2] ?? path.join(QUI, 'misure/1116-2214-s2-cascata'))), null, 1));
