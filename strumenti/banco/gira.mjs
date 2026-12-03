// Banco di compiti con test: chiede il codice al modello, lo prova, e se fallisce ritenta mostrandogli l'output dei test.
// È anche il formato della delega: entra compito + test, esce OK/NO + codice + secondi.
// uso: BANCO=1 strumenti/prova.sh <etichetta> <binario> <contesto> 0 [flag...]   (passa da prova.sh: guardia e tetto)
//      node strumenti/banco/gira.mjs --riferimento     controlla i test con le soluzioni di riferimento, senza modello
// variabili: MAXTOK token massimi per il codice (6000), BUDGET il --reasoning-budget del server (0): con il ragionamento acceso
//            si chiedono MAXTOK + BUDGET token, così il ragionamento non mangia lo spazio del codice. TENTATIVI (3), SOLO filtro sul nome,
//            TEST_VISIBILI=1 mette nel prompt metà dei blocchi di test (come nella delega vera); si giudica comunque su tutti,
//            EXTRA='{"top_k":20,...}' campi in più nel corpo della richiesta; le chiavi di chat_template_kwargs si uniscono, non si sostituiscono,
//            DA=<n> parte dal compito numero n (per riprendere una passata interrotta: a temperatura 0 i compiti già fatti danno lo stesso esito),
//            RAGIONA_DAL=<n> spegne il ragionamento prima del tentativo n (il server va acceso con --reasoning-budget > 0)
//            HARNESS=<file.mjs> fa risolvere ogni compito alla risolvi() di quel file, che vede solo consegna e test visibili;
//            il banco giudica poi una volta sola su tutti i test (TENTATIVI e RAGIONA_DAL passano all'harness, TEST_VISIBILI è implicito)
//            TRACCE=<cartella> aggiunge alla consegna <cartella>/<compito>.md (le indicazioni di Claude) e fa girare solo i compiti che ne hanno una
// Un compito è un file in compiti/: testo per il modello, poi «--- test», poi «--- riferimento» (mai mostrato al modello).
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { prova, estrai, visibili, py, recinto, scriviSicuro } from './prova.mjs';

if (!process.argv[2]) { console.error('uso: node banco/gira.mjs <cartella-esiti> | --riferimento'); process.exit(1); }
const RIF = process.argv[2] === '--riferimento';
// COMPITI=<cartella> fa girare un altro banco (strumenti/banco/nuovi); ELENCO=<file> solo i compiti elencati, uno per riga, senza .md
const DIR = process.env.COMPITI ? path.resolve(process.env.COMPITI) : path.join(import.meta.dirname, 'compiti');
const ELENCO = process.env.ELENCO && new Set(fs.readFileSync(process.env.ELENCO, 'utf8').split('\n').map(r => r.trim()).filter(Boolean));
const OUT = fs.realpathSync(RIF ? fs.mkdtempSync(path.join(os.tmpdir(), 'banco-')) : process.argv[2]);
const MAXTOK = Number(process.env.MAXTOK ?? 6000), BUDGET = Number(process.env.BUDGET ?? 0), EXTRA = JSON.parse(process.env.EXTRA || '{}'), TENTATIVI = Number(process.env.TENTATIVI ?? 3), RAGIONA_DAL = Number(process.env.RAGIONA_DAL ?? 1);
const REGOLE = `Scrivi il file TypeScript \`soluzione.ts\` che risolve il compito qui sotto.
- Rispondi solo con il codice, in un unico blocco \`\`\`ts.
- Esporta esattamente i nomi indicati. Nessuna dipendenza esterna. Non scrivere test.
- Il file gira con Node, che cancella i tipi senza compilare: niente \`enum\`, niente \`namespace\`, niente proprietà dichiarate nei parametri del costruttore.

`;

const REGOLE_PY = `Scrivi il file Python \`soluzione.py\` che risolve il compito qui sotto.
- Rispondi solo con il codice, in un unico blocco \`\`\`python.
- Definisci esattamente i nomi indicati. Solo la libreria standard di Python 3.12. Non scrivere test.

`;

// PRIMO_FREDDO=1: la prima richiesta di ogni compito non riusa la cache del prompt, così il primo tentativo non dipende
// da che cosa ha fatto il server prima (15 novembre: 3 primi tentativi su 22 diversi fra due harness, con lo stesso prompt).
// shortcut: che cache_prompt:false basti è un'ipotesi; si verifica confrontando le impronte fra due harness sul banco nuovo
let primaRichiesta = false;

// curl e non fetch: fetch di Node rinuncia dopo 5 minuti senza risposta, e una risposta con ragionamento può durare di più
// piu: campi della singola richiesta (seme, campionamento), sopra quelli di EXTRA.
// tollera: con un errore del server restituisce null invece di fermare la passata (lo usa l'agente: una chiamata
// troncata per lunghezza fa rispondere il server con un 500, 14 novembre)
function chiedi(messages, ragiona, piu = {}, tollera = false) {
  const freddo = primaRichiesta ? { cache_prompt: false } : {}; primaRichiesta = false;
  const r = spawnSync('curl', ['-s', '--max-time', '1800', 'http://127.0.0.1:8080/v1/chat/completions', '-H', 'Content-Type: application/json', '-d', '@-'],
    // enable_thinking:false va unito alle chiavi di EXTRA: uno spread semplice lo cancellerebbe e il primo tentativo ragionerebbe
    { input: JSON.stringify({ messages, temperature: 0, ...EXTRA, ...piu, ...freddo, max_tokens: MAXTOK + (ragiona ? BUDGET : 0),
        chat_template_kwargs: { ...EXTRA.chat_template_kwargs, ...(ragiona ? {} : { enable_thinking: false }) } }), encoding: 'utf8', maxBuffer: 1 << 26 });
  try { const j = JSON.parse(r.stdout); if (j.choices) return j; } catch {}
  if (tollera) return null;
  console.log(`il server non risponde, mi fermo: ${(r.stdout || r.stderr || '').slice(0, 200)}`);
  process.exit(1);
}

const file = fs.readdirSync(DIR).filter(f => /^\d+-.*\.md$/.test(f) && f.includes(process.env.SOLO ?? '') && parseInt(f) >= Number(process.env.DA ?? 0) && (!ELENCO || ELENCO.has(f.slice(0, -3))) && (!process.env.TRACCE || fs.existsSync(path.resolve(process.env.TRACCE, f)))).sort();
let risolti = 0, alPrimo = 0, tokTot = 0, msTot = 0, troncate = 0;
const t0 = Date.now();
const HARNESS = process.env.HARNESS && await import(path.resolve(process.env.HARNESS));
if (!RIF) console.log('compito esito tentativi secondi token_generati token/s riletti_al_ritentativo(letti/dalla_cache)');
for (const f of file) {
  const nome = f.slice(0, -3);
  primaRichiesta = !!process.env.PRIMO_FREDDO;
  const [testo, test, rif] = fs.readFileSync(path.join(DIR, f), 'utf8').split(/^--- (?:test|riferimento)\n/m);
  if (RIF) {
    // il riferimento deve passare e un file vuoto deve fallire: altrimenti il test non misura niente
    const e = prova(path.join(OUT, nome), rif, test), vuoto = prova(path.join(OUT, nome + '-vuoto'), '', test);
    if (e.ok && !vuoto.ok) risolti++;
    else console.log(`${nome}: ${e.ok ? 'il test passa anche con un file vuoto' : 'il riferimento NON passa\n' + e.out.slice(-1500)}`);
    continue;
  }
  // si mostra un blocco test( su due (intestazione compresa) e si giudica su tutti: i blocchi nascosti dicono se la soluzione vale oltre gli esempi
  const mostrati = visibili(test);
  const inPrompt = process.env.TEST_VISIBILI || HARNESS ? `\n\nIl file deve passare questi test (e altri che non vedi):\n\n\`\`\`${recinto(test)}\n${mostrati.trim()}\n\`\`\`` : '';
  const traccia = process.env.TRACCE ? `\n\nIndicazioni su come procedere:\n\n${fs.readFileSync(path.resolve(process.env.TRACCE, f), 'utf8').trim()}` : '';
  const messages = [{ role: 'user', content: (py(test) ? REGOLE_PY : REGOLE) + testo.trim() + traccia + inPrompt }];
  if (HARNESS) {
    const tc = Date.now(), dir = path.join(OUT, nome);
    // l'harness riceve solo i test visibili; quelli nascosti li vede soltanto il giudizio qui sotto
    const r = HARNESS.risolvi({ messages, mostrati, dir, chiedi, giri: TENTATIVI, ragionaDal: RAGIONA_DAL });
    const ok = prova(path.join(dir, 'giudizio'), r.codice, test).ok;
    if (ok) { risolti++; if (r.chiamate === 1) alPrimo++; }
    tokTot += r.token; msTot += r.ms; troncate += r.troncate;
    console.log(`${nome} ${ok ? 'OK' : 'NO'} ${r.chiamate} ${Math.round((Date.now() - tc) / 1000)} ${r.token} ${r.ms ? (r.token / r.ms * 1000).toFixed(1) : '-'} giri=${r.giri},visibili=${r.visibiliOk ? 'OK' : 'NO'}`);
    continue;
  }
  let ok = false, t = 0, tok = 0, ms = 0, riletti = '-';
  const tc = Date.now();
  while (!ok && t < TENTATIVI) {
    t++;
    const j = chiedi(messages, t >= RAGIONA_DAL), dir = path.join(OUT, nome, `t${t}`), risposta = j.choices[0].message.content ?? '';
    fs.mkdirSync(dir, { recursive: true });
    scriviSicuro(path.join(dir, 'risposta.json'), JSON.stringify(j));   // cartella della prova: vedi prova.mjs (2026-12-02)
    if (j.choices[0].finish_reason === 'length') troncate++;
    tok += j.timings?.predicted_n ?? 0; ms += j.timings?.predicted_ms ?? 0;
    if (t > 1) riletti = `${j.timings?.prompt_n}/${j.timings?.cache_n ?? '?'}`;
    const e = prova(dir, estrai(risposta), test);
    ok = e.ok;
    // il ritentativo porta informazione nuova: a temperatura 0, senza l'output dei test, il modello riscriverebbe lo stesso codice
    messages.push({ role: 'assistant', content: risposta },
      { role: 'user', content: `I test falliscono. Ecco la fine del loro output:\n\n${e.out.slice(-2000)}\n\nCorreggi e riscrivi il file intero in un unico blocco \`\`\`${recinto(test)}.` });
  }
  if (ok) { risolti++; if (t === 1) alPrimo++; }
  tokTot += tok; msTot += ms;
  console.log(`${nome} ${ok ? 'OK' : 'NO'} ${t} ${Math.round((Date.now() - tc) / 1000)} ${tok} ${ms ? (tok / ms * 1000).toFixed(1) : '-'} ${riletti}`);
}
if (RIF) { console.log(`riferimenti che passano: ${risolti}/${file.length}`); process.exit(risolti === file.length ? 0 : 1); }
console.log(`RISOLTI ${risolti}/${file.length} (al primo tentativo ${alPrimo}) in ${Math.round((Date.now() - t0) / 60000)} min, ${tokTot} token generati, ${msTot ? (tokTot / msTot * 1000).toFixed(1) : '-'} token/s, risposte troncate ${troncate}`);
