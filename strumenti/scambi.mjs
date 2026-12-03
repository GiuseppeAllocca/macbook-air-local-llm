// Quante volte la cascata cambia la consegna della greedy e con che esito (lettura della V, 17/11; regola 3.3), senza GPU.
// Confronta <cascata>-strato0 (sempre la greedy) con la consegna della cascata senza 27B, compito per compito: <cascata>-finale-senza27b-lettura
// se esiste (dopo la lettura con --27b, -finale contiene la versione col 27B), se no <cascata>-finale;
// sui compiti dove stadio.json dice che la consegna è passata al ritentativo o all'agente.
// uso: node strumenti/scambi.mjs <passata cascata>     (prima leggi-gradini.mjs o leggero.mjs ed esito-finale.mjs, che scrivono le due cartelle)
import fs from 'node:fs';
const C = process.argv[2]?.replace(/\/$/, '');
if (!C) { console.error('uso: node strumenti/scambi.mjs <passata cascata>'); process.exit(2); }
const b = d => Object.fromEntries(fs.readFileSync(`${d}/banco.txt`, 'utf8').split('\n').map(r => r.split(' ')).filter(c => /^(OK|NO)$/.test(c[1])).map(c => [c[0], c[1]]));
const senza = fs.existsSync(`${C}-finale-senza27b-lettura`) ? `${C}-finale-senza27b-lettura` : `${C}-finale`;
const s0 = b(`${C}-strato0`), fi = b(senza);
let scatta = 0; const sw = [];
for (const t of Object.keys(s0).sort()) {
  const d = JSON.parse(fs.readFileSync(`${C}/${t}/stadio.json`, 'utf8'));
  if (d.esitoControllo === 'scatta') scatta++;
  const preso = ['ritentativo', 'agente'].includes(d.stadio) && /^meglio|^la greedy non passa/.test(d[d.stadio] ?? '');
  if (preso) sw.push([t, d.stadio, s0[t], fi[t]]);
}
const n = (a, z) => sw.filter(x => x[2] === a && x[3] === z).length;
console.log(`(consegna senza 27B da ${senza})\nallarme scattato (test del modello): ${scatta} su ${Object.keys(s0).length}\nconsegne cambiate rispetto alla greedy: ${sw.length}`);
for (const x of sw) console.log('  ' + x.join(' '));
console.log(`greedy OK -> NO: ${n('OK', 'NO')} ; NO -> OK: ${n('NO', 'OK')} ; invariati: ${sw.length - n('OK', 'NO') - n('NO', 'OK')}`);
