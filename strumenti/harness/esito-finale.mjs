// Esito finale della cascata (PIANO-2026-11-16.md, sezione 5.5), senza GPU: dalla passata di cascata2.mjs e da quella del 27B costruisce
//   <cascata>-casa    la consegna dopo gli strati 0 e 1 (casa.<est>), con i secondi di greedy, controllo e ritentativo;
//   <cascata>-finale  la consegna finale: quella della cascata, sostituita dal 27B se la regola a coppie (scelta.mjs) lo dice,
//                     con i secondi della cascata più quelli del 27B.
// Ognuna ha <compito>/giudizio/<soluzione> e un banco.txt rigiudicato su tutti i test, leggibile da confronta.mjs.
// uso: COMPITI=strumenti/banco/nuovi ELENCO=<file> node strumenti/harness/esito-finale.mjs <passata cascata> [<passata 27B>]
//      node strumenti/harness/prova-esito-finale.mjs
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { prova, visibili, compiti, py, leggiSicuro } from '../banco/prova.mjs';
import { scegli } from './scelta.mjs';

const riga = (P, nome) => fs.existsSync(path.join(P, 'banco.txt')) ? fs.readFileSync(path.join(P, 'banco.txt'), 'utf8').split('\n').find(r => r.startsWith(nome + ' '))?.split(' ') : null;

export function esitoFinale(C, Q) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'esito-')), uscite = { casa: C.replace(/\/$/, '') + '-casa', finale: C.replace(/\/$/, '') + '-finale' };
  const righe = { casa: [], finale: [] }, conti = { casa: 0, finale: 0, n: 0, al27b: 0, cambi27b: 0 };
  for (const { nome, test, sol } of compiti()) {
    const d = path.join(C, nome); if (!fs.existsSync(d)) continue;
    conti.n++;
    const est = py(test) ? 'py' : 'ts', leggi = f => leggiSicuro(f) ?? '';   // anche giudizio/, dove ha girato il codice del modello (2026-12-02)
    const stadio = fs.existsSync(path.join(d, 'stadio.json')) ? JSON.parse(fs.readFileSync(path.join(d, 'stadio.json'), 'utf8')) : { secondi: {} };
    const rc = riga(C, nome), secCascata = Number(rc?.[3] ?? 0), s = stadio.secondi ?? {};
    const casa = leggi(path.join(d, `casa.${est}`)), moe = leggi(path.join(d, 'giudizio', sol));
    let finale = moe, secFinale = secCascata;
    if (Q && fs.existsSync(path.join(Q, nome, 'giudizio', sol))) {
      conti.al27b++;
      const q = leggi(path.join(Q, nome, 'giudizio', sol)), miei = leggi(path.join(C, 'test-modello', `${nome}.test.${est}`)) || null;
      const sc = scegli(path.join(tmp, nome), moe, q, visibili(test), miei);
      if (sc.nuovo) { finale = q; conti.cambi27b++; }
      secFinale += Number(riga(Q, nome)?.[3] ?? 0);
    }
    for (const [k, codice, sec] of [['casa', casa, (s.greedy ?? 0) + (s.controllo ?? 0) + (s.ritentativo ?? 0)], ['finale', finale, secFinale]]) {
      const g = path.join(uscite[k], nome, 'giudizio'); fs.mkdirSync(g, { recursive: true });
      const ok = prova(path.join(tmp, k + nome), codice, test).ok; conti[k] += ok;
      fs.writeFileSync(path.join(g, sol), codice);
      righe[k].push(`${nome} ${ok ? "OK" : "NO"} - ${sec} 0 - ${k === 'finale' && finale !== moe ? '27b' : stadio.stadio ?? '-'}`);
    }
  }
  for (const k of ['casa', 'finale']) fs.writeFileSync(path.join(uscite[k], 'banco.txt'), 'compito esito tentativi secondi token_generati token/s stadio\n' + righe[k].join('\n') + '\n');
  fs.rmSync(tmp, { recursive: true });
  return { ...conti, uscite };
}

if (process.argv[1]?.endsWith('esito-finale.mjs') && process.argv[2]) {
  const r = esitoFinale(process.argv[2], process.argv[3]);
  console.log(`compiti ${r.n}: casa ${r.casa}/${r.n}, finale ${r.finale}/${r.n}; passati al 27B ${r.al27b}, consegna del 27B scelta in ${r.cambi27b}\n${r.uscite.casa}\n${r.uscite.finale}`);
}
