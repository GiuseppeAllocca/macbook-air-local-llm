// Unisce le passate del 27B della notte V in una cartella nuova, solo copie (niente spostato né cancellato), dalle righe di banco.txt
// (non dall'esistenza delle cartelle: un compito tagliato dalla guardia può lasciare una cartella a metà). Vale la passata più recente.
// Esce con 1 se l'unione non copre tutto l'elenco del 27B.
// uso: node strumenti/unione-v27b.mjs <uscita> <ELENCO.txt> <passata>...   (passate dalla più vecchia alla più recente)
import fs from 'node:fs';
import path from 'node:path';
const [U, E, ...P] = process.argv.slice(2);
if (!U || !E || !P.length) { console.error('uso: node strumenti/unione-v27b.mjs <uscita> <ELENCO.txt> <passata>...'); process.exit(2); }
if (fs.existsSync(U)) { console.error(`${U} esiste già`); process.exit(1); }
const righe = d => fs.readFileSync(path.join(d, 'banco.txt'), 'utf8').split('\n').filter(r => /^\S+ (OK|NO) /.test(r));
const da = {};   // compito → [passata, riga]; la più recente vince
for (const p of P) for (const r of righe(p)) da[r.split(' ')[0]] = [p, r];
fs.mkdirSync(U);
const nomi = Object.keys(da).sort();
for (const n of nomi) fs.cpSync(path.join(da[n][0], n), path.join(U, n), { recursive: true });
fs.writeFileSync(path.join(U, 'banco.txt'), fs.readFileSync(path.join(P[0], 'banco.txt'), 'utf8').split('\n')[0] + '\n' + nomi.map(n => da[n][1]).join('\n') + '\n');
fs.writeFileSync(path.join(U, 'PROVENIENZA.txt'), nomi.map(n => `${n} <- ${da[n][0]}`).join('\n') + '\n');
const el = fs.readFileSync(E, 'utf8').split('\n').filter(Boolean), manca = el.filter(n => !da[n]);
console.log(`compiti uniti: ${nomi.length}; elenco: ${el.length}; OK ${nomi.filter(n => / OK /.test(da[n][1])).length}; mancanti: ${manca.join(' ') || 'nessuno'}`);
process.exit(manca.length ? 1 : 0);
