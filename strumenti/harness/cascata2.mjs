// Cascata del piano del 16 novembre (PIANO-2026-11-16.md, sezione 5.5), strati 0–2 sul MoE; il 27B gira in una passata a parte.
//   strato 0  greedy pulita (pulita.mjs);
//   strato 1  se la consegna passa i visibili, il controllo CONTROLLO (scelto dalla procedura 5.4, con gli stessi testi di segnali.mjs);
//             se scatta, un ritentativo del MoE col ragionamento e l'evidenza, accettato dalla regola a coppie (scelta.mjs);
//   strato 2  se i visibili falliscono, o il compito resta sospetto, l'agente CASCATA_AGENTE (vuoto: niente agente).
// CONTROLLO: test (almeno 1 test del modello fallito), test2 (almeno 2), input (errore sugli input generati, o uguale al codice di
//            partenza nei compiti di modifica), rilettura (controesempio verificato), nessuno.
// Salva per compito stadio.json (stadio, segnale, secondi per stadio), casa.<est> (la consegna dopo gli strati 0 e 1, il profilo casa),
// e i test del modello in <passata>/test-modello/<compito>.test.<est> (per elenco-cascata.mjs ed esito-finale.mjs).
// La consegna si legge da COMPITI/<compito>.md, solo la parte prima di «--- test»: alle richieste vanno solo consegna e test visibili.
// uso: HARNESS=strumenti/harness/cascata2.mjs CONTROLLO=test CASCATA_AGENTE=./agente.mjs AGENTE_GREEDY=1 BANCO=1 strumenti/prova.sh ...
//      node strumenti/harness/prova-cascata2.mjs      prova senza modello e senza porta
import fs from 'node:fs';
import path from 'node:path';
import { estrai, py, recinto } from '../banco/prova.mjs';
import * as P from './pulita.mjs';
import * as S from './segnali.mjs';
import { scegli, nonPeggio } from './scelta.mjs';

// nessun valore di difetto: una riga senza CONTROLLO farebbe girare un'altra versione senza dirlo
const CONTROLLO_ENV = process.env.CONTROLLO;
const CONTROLLI = ['test', 'test2', 'input', 'rilettura', 'nessuno'];
const AGENTE = process.env.CASCATA_AGENTE ?? './agente.mjs';
// caricato all'avvio: gira.mjs chiama risolvi() senza aspettare, quindi risolvi() non può essere async
const AG = AGENTE ? (await import(AGENTE)).risolvi : null;

export function consegnaDi(dir) {
  const f = path.join(path.resolve(process.env.COMPITI ?? path.join(import.meta.dirname, '../banco/compiti')), path.basename(dir) + '.md');
  return fs.readFileSync(f, 'utf8').split(/^--- test\n/m)[0];
}

// stadi iniettabili per la prova: greedy, chiedi diretto al server (richieste dei segnali), agente
export function risolvi(o, stadi = {}) {
  const t = { greedy: 0, controllo: 0, ritentativo: 0, agente: 0 }, conti = { chiamate: 0, token: 0, ms: 0, troncate: 0, giri: 0 };
  const somma = r => { for (const k of ['chiamate', 'token', 'ms', 'troncate', 'giri']) conti[k] += r[k] ?? 0; };
  const sommaJ = j => { conti.chiamate++; conti.token += j?.timings?.predicted_n ?? 0; conti.ms += j?.timings?.predicted_ms ?? 0; conti.troncate += j?.choices?.[0]?.finish_reason === 'length' ? 1 : 0; };
  const diretto = stadi.diretto ?? S.chiedi, CONTROLLO = stadi.controllo ?? CONTROLLO_ENV;
  if (!CONTROLLI.includes(CONTROLLO)) throw new Error(`CONTROLLO deve essere uno di ${CONTROLLI.join(', ')} (ricevuto: ${CONTROLLO})`);
  const testo = stadi.testo ?? consegnaDi(o.dir), est = py(o.mostrati) ? 'py' : 'ts', nome = path.basename(o.dir);
  const tmp = path.join(o.dir, 'controlli'), cartellaTest = path.join(path.dirname(o.dir), 'test-modello');
  const stadio = { stadio: 'greedy', controllo: CONTROLLO, esitoControllo: null, segnale: null };
  const fine = (codice, visibiliOk) => {
    fs.mkdirSync(o.dir, { recursive: true });
    fs.writeFileSync(path.join(o.dir, 'stadio.json'), JSON.stringify({ ...stadio, secondi: Object.fromEntries(Object.entries(t).map(([k, v]) => [k, Math.round(v / 1000)])) }));
    return { codice, visibiliOk, ...conti };
  };
  const misura = (k, f) => { const t0 = Date.now(); try { return f(); } finally { t[k] += Date.now() - t0; } };

  // strato 0
  const g = misura('greedy', () => (stadi.greedy ?? P.risolvi)({ ...o, dir: path.join(o.dir, 'greedy') }));
  somma(g);
  let codice = g.codice, vis = g.visibiliOk;

  // test del modello: generati una volta sola, quando servono (controllo o regola a coppie)
  let miei;
  const test = () => {
    if (miei !== undefined) return miei;
    const j = misura('controllo', () => diretto(S.richiestaTest(testo, o.mostrati))); sommaJ(j);
    miei = j ? S.testo(j) : null;
    fs.mkdirSync(cartellaTest, { recursive: true });
    if (miei) fs.writeFileSync(path.join(cartellaTest, `${nome}.test.${est}`), miei);
    return miei;
  };

  // strato 1
  let sospetta = false, evidenza = '', ancora = null;   // ancora: per input e rilettura, il controllo rifatto sul codice nuovo
  if (vis && CONTROLLO !== 'nessuno') {
    if (CONTROLLO === 'test' || CONTROLLO === 'test2') {
      const mt = test(), e = misura('controllo', () => S.eseguiTest(path.join(tmp, 'test'), codice, mt));
      sospetta = e.esito === 'scatta' && (CONTROLLO === 'test' || e.falliti >= 2);
      stadio.esitoControllo = sospetta ? 'scatta' : e.esito === 'nv' ? 'nv' : 'no';
      if (sospetta) evidenza = `Una revisione indipendente ha scritto dei test leggendo solo la consegna, e il tuo codice ne fallisce alcuni (${e.perche}). Ecco la fine della loro uscita:\n\n${e.out}\n\nI test possono anche essere sbagliati: correggi il codice solo dove la consegna dà ragione ai test.`;
    } else if (CONTROLLO === 'input') {
      const j = misura('controllo', () => diretto(S.richiestaInput(testo, o.mostrati))); sommaJ(j);
      const gen = j ? S.testo(j) : null, part = S.modifica(testo) ? S.partenza(testo) : null;
      const e = misura('controllo', () => S.eseguiInput(path.join(tmp, 'input'), codice, o.mostrati, gen, part));
      if (e.errori.esito === 'scatta') { sospetta = true; evidenza = `Su alcuni input validi secondo la consegna il tuo codice va in errore. Ecco la fine dell'uscita:\n\n${e.errori.out}\n\nControlla i casi limite della consegna.`; }
      else if (e.diverso?.esito === 'uguale') { sospetta = true; evidenza = 'Su 50 input validi il tuo codice dà sempre lo stesso risultato del codice di partenza: la correzione chiesta dalla consegna non c\'è. Rileggi la consegna e correggi il difetto descritto.'; }
      stadio.esitoControllo = sospetta ? 'scatta' : e.errori.esito === 'nv' ? 'nv' : 'no';
      // il nuovo codice non deve far scattare di nuovo lo stesso controllo
      ancora = c => { const x = S.eseguiInput(path.join(tmp, 'input-nuovo'), c, o.mostrati, gen, part); return x.errori.esito === 'scatta' || x.diverso?.esito === 'uguale'; };
    } else if (CONTROLLO === 'rilettura') {
      const j = misura('controllo', () => diretto(S.richiestaRilettura(testo, o.mostrati, codice))); sommaJ(j);
      const risposta = j?.choices?.[0]?.finish_reason === 'stop' ? j.choices[0].message.content : null;
      const e = risposta ? misura('controllo', () => S.eseguiRilettura(path.join(tmp, 'rilettura'), codice, o.mostrati, risposta)) : { esito: 'nv' };
      stadio.esitoControllo = e.esito;
      if (e.esito === 'scatta') { sospetta = true; const c = S.leggiRilettura(risposta); evidenza = `Una revisione indipendente dice che per l'input ${JSON.stringify(c.input)} il risultato giusto secondo la consegna è ${JSON.stringify(c.atteso)}, e il tuo codice dà un risultato diverso. Ecco la fine dell'uscita:\n\n${e.out}\n\nControlla se ha ragione secondo la consegna; se sì, correggi.`; }
      ancora = c => S.eseguiRilettura(path.join(tmp, 'rilettura-nuovo'), c, o.mostrati, risposta).esito === 'scatta';
    }
    if (sospetta) {
      stadio.segnale = CONTROLLO;
      const msg = [...o.messages, { role: 'assistant', content: '```' + recinto(o.mostrati) + '\n' + codice + '\n```' },
        { role: 'user', content: `${evidenza}\n\nRiscrivi il file intero in un unico blocco \`\`\`${recinto(o.mostrati)}.` }];
      const j = misura('ritentativo', () => o.chiedi(msg, true, { temperature: 0 })); sommaJ(j);
      const nuovo = estrai(j.choices[0].message.content ?? '');
      const mt = test(), s = misura('ritentativo', () => ancora ? accetta(path.join(tmp, 'scelta-ritentativo'), codice, nuovo, mt) : scegli(path.join(tmp, 'scelta-ritentativo'), codice, nuovo, o.mostrati, mt));
      if (s.nuovo) { codice = nuovo; stadio.stadio = 'ritentativo'; sospetta = false; }
      stadio.ritentativo = s.motivo;
    }
  }
  fs.mkdirSync(o.dir, { recursive: true });
  fs.writeFileSync(path.join(o.dir, `casa.${est}`), codice);
  function accetta(d, vecchio, nuovo, mt) {
    const ok = !!nuovo?.trim() && !ancora(nuovo) && nonPeggio(d, vecchio, nuovo, o.mostrati, mt);
    return { nuovo: ok, motivo: ok ? 'il controllo non scatta più e non peggiora sui test del modello' : 'il controllo scatta ancora o peggiora' };
  }

  // strato 2
  const A = stadi.agente ?? AG;
  if ((!vis || sospetta) && A) {
    const a = misura('agente', () => A({ ...o, dir: path.join(o.dir, 'agente'), greedy: true }));
    somma(a);
    const mt = vis ? test() : null;
    const s = vis ? misura('agente', () => ancora ? accetta(path.join(tmp, 'scelta-agente'), codice, a.codice, mt) : scegli(path.join(tmp, 'scelta-agente'), codice, a.codice, o.mostrati, mt))
      : { nuovo: !!a.codice?.trim(), motivo: a.codice?.trim() ? 'la greedy non passa i visibili' : 'agente vuoto' };
    if (s.nuovo) { codice = a.codice; vis = a.visibiliOk; stadio.stadio = 'agente'; }
    stadio.agente = s.motivo;
    // consegna dell'agente che passa i visibili: servono i test del modello perché elenco-cascata.mjs possa mandarla al 27B
    if (vis) test();
  }
  return fine(codice, vis);
}
