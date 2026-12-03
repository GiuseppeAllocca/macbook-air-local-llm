// Il ponte Claude → modello locale, versione 0: consegna → risposta → verifica, fino a TENTATIVI, con l'output della verifica a ogni ritentativo.
// uso (a server acceso, di solito con ESEGUI=... ./prova.sh): node delega.mjs <consegna.md> <uscita> <comando di verifica> [argomenti...]
//   il comando di verifica riceve <uscita> come ultimo argomento; l'esito è il suo codice d'uscita (0 = accettato)
// variabili: MAXTOK (6000), TENTATIVI (3), BUDGET e RAGIONA_DAL come in banco/gira.mjs (di serie il ragionamento è spento),
//            TUTTO=1 tiene la risposta intera invece del blocco ``` più lungo
// stampa una riga: OK|NO tentativi secondi token_generati caratteri_uscita. Le risposte grezze restano accanto all'uscita (<uscita>.t1.json, ...).
// A Claude torna solo quella riga e il file accettato, mai il ragionamento.
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';

const [consegna, uscita, ...verifica] = process.argv.slice(2);
if (!verifica.length) { console.error('uso: node delega.mjs <consegna.md> <uscita> <comando di verifica> [argomenti...]'); process.exit(2); }
const MAXTOK = Number(process.env.MAXTOK ?? 6000), BUDGET = Number(process.env.BUDGET ?? 0), TENTATIVI = Number(process.env.TENTATIVI ?? 3), RAGIONA_DAL = Number(process.env.RAGIONA_DAL ?? Infinity);

// chiedi ed estrai vengono da banco/gira.mjs (curl e non fetch: fetch di Node rinuncia dopo 5 minuti senza risposta)
function chiedi(messages, ragiona) {
  const r = spawnSync('curl', ['-s', '--max-time', '1800', 'http://127.0.0.1:8080/v1/chat/completions', '-H', 'Content-Type: application/json', '-d', '@-'],
    { input: JSON.stringify({ messages, temperature: 0, max_tokens: MAXTOK + (ragiona ? BUDGET : 0), chat_template_kwargs: ragiona ? {} : { enable_thinking: false } }), encoding: 'utf8', maxBuffer: 1 << 26 });
  try { const j = JSON.parse(r.stdout); if (j.choices) return j; } catch {}
  console.log(`il server non risponde, mi fermo: ${(r.stdout || r.stderr || '').slice(0, 200)}`);
  process.exit(3);   // 3 = guasto del server, diverso da un NO
}
const estrai = t => [...t.matchAll(/```\w*\n([\s\S]*?)```/g)].map(m => m[1]).sort((a, b) => b.length - a.length)[0] ?? t.replace(/^```\w*\n/, '');

const messages = [{ role: 'user', content: fs.readFileSync(consegna, 'utf8') }];
let ok = false, t = 0, tok = 0;
const t0 = Date.now();
while (!ok && t < TENTATIVI) {
  t++;
  const j = chiedi(messages, t >= RAGIONA_DAL), risposta = j.choices[0].message.content ?? '';
  fs.writeFileSync(`${uscita}.t${t}.json`, JSON.stringify(j));
  tok += j.timings?.predicted_n ?? 0;
  fs.writeFileSync(uscita, process.env.TUTTO ? risposta : estrai(risposta));
  const v = spawnSync(verifica[0], [...verifica.slice(1), uscita], { encoding: 'utf8', timeout: 60000 });
  ok = v.status === 0;
  const out = v.error ? `La verifica non finisce entro 60 secondi (${v.error.code}).` : v.stdout + v.stderr;
  // a temperatura 0, senza l'output della verifica, il modello riscriverebbe la stessa risposta
  messages.push({ role: 'assistant', content: risposta },
    { role: 'user', content: `La verifica fallisce. Ecco la fine del suo output:\n\n${out.slice(-2000)}\n\nCorreggi e rispondi di nuovo con il risultato intero, nello stesso formato.` });
}
console.log(`${ok ? 'OK' : 'NO'} ${t} ${Math.round((Date.now() - t0) / 1000)} ${tok} ${fs.readFileSync(uscita, 'utf8').length}`);
process.exit(ok ? 0 : 1);
