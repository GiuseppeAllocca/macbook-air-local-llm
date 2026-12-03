// Strato 0 del piano del 16 novembre (PIANO-2026-11-16.md, sezione 5.2), primo passo: la greedy di candidati.mjs (1 candidato,
// primo tentativo a temperatura 0) con un involucro attorno a chiedi. Il primo tentativo resta identico alla base per costruzione;
// le regole scattano solo dopo una risposta in giro, troncata o identica alla precedente (sui file salvati: 23 volte su 24 in compiti
// che la base fallisce).
//   - giro o troncata: la risposta resta nel conto, ma dalla richiesta dopo viene tolta (con il suo messaggio d'errore) e il prompt
//     iniziale riceve una riga in più, con il ragionamento acceso: il modello non rilegge i 6.000 token del giro;
//   - risposta con lo stesso codice dell'ultima già nel contesto, oppure richiesta identica a una già fatta: si rifà una volta,
//     campionata (temperatura 0,6, top_p 0,95, top_k 20, consigliata da Qwen col ragionamento, R). A temperatura 0 la stessa
//     richiesta ridà lo stesso testo.
// Il giro si riconosce a risposta finita con periodico() di agente2.mjs; lo streaming (flusso.mjs) è il secondo passo.
// uso: HARNESS=strumenti/harness/pulita.mjs BANCO=1 strumenti/prova.sh ...   (lo chiama gira.mjs)
//      node strumenti/harness/prova-pulita.mjs      prova senza modello e senza porta
import fs from 'node:fs';
import path from 'node:path';
import { estrai } from '../banco/prova.mjs';
import * as C from './candidati.mjs';
import { periodico } from './agente2.mjs';

export const RIGA = 'Scrivi direttamente il codice: non ragionare nei commenti.';
const CAMPIONA = { temperature: 0.6, top_p: 0.95, top_k: 20 };
const SEME = Number(process.env.SEME ?? 1);

export const inGiro = j => j.choices[0].finish_reason === 'length' || periodico(j.choices[0].message.content ?? '');

export function risolvi(o) {
  const scartati = new Set();   // testi delle risposte in giro o troncate: non tornano più nel contesto
  const viste = new Set();      // richieste già fatte (messaggi e ragionamento): rifarle a temperatura 0 ridà lo stesso testo
  const eventi = [];
  let n = 0;
  const salva = (j, perche) => {
    const d = path.join(o.dir, 'pulita'); fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, `${String(++n).padStart(2, '0')}-${perche}.json`), JSON.stringify(j));
  };
  const chiedi = (messages, ragiona, piu = {}) => {
    let msg = messages, rag = ragiona;
    if (messages.some(m => m.role === 'assistant' && scartati.has(m.content))) {
      msg = [{ ...messages[0], content: messages[0].content + '\n\n' + RIGA }];
      for (let i = 1; i < messages.length; i += 2) if (!scartati.has(messages[i].content)) msg.push(messages[i], messages[i + 1]);
      rag = true;
    }
    const chiave = JSON.stringify([msg, rag]);
    let p = piu;
    if (viste.has(chiave)) { p = { ...piu, ...CAMPIONA, seed: SEME * 1000 + 900 + n }; eventi.push('richiesta già fatta: campionata'); }
    viste.add(chiave);
    let j = o.chiedi(msg, rag, p);
    const prima = [...msg].reverse().find(m => m.role === 'assistant');
    if (p === piu && prima && estrai(j.choices[0].message.content ?? '') === estrai(prima.content)) {
      // stesso codice di prima: si rifà subito, campionata, e i tempi delle due richieste si sommano
      salva(j, 'identica'); eventi.push('codice identico al precedente: rifatta campionata');
      const j2 = o.chiedi(msg, rag, { ...piu, ...CAMPIONA, seed: SEME * 1000 + 800 + n });
      const t = (k) => (j.timings?.[k] ?? 0) + (j2.timings?.[k] ?? 0);
      j = { ...j2, timings: { ...j2.timings, predicted_n: t('predicted_n'), predicted_ms: t('predicted_ms') } };
    }
    if (inGiro(j)) { scartati.add(j.choices[0].message.content ?? ''); salva(j, 'giro'); eventi.push(`giro o troncata (${j.choices[0].finish_reason})`); }
    return j;
  };
  const r = C.risolvi({ ...o, chiedi, candidati: 1, primoGreedy: true });
  if (eventi.length) { fs.mkdirSync(o.dir, { recursive: true }); fs.writeFileSync(path.join(o.dir, 'pulita.json'), JSON.stringify({ eventi })); }
  return r;
}
