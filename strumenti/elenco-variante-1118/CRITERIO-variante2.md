# Criterio della variante 2 (scritto il 19/11/2026 prima di ogni dato)

**Variante 2** = `strumenti/harness/agente-consegna-letta.mjs`: il turno in cui l'originale chiama `leggi_file` su `consegna.md` è già nella cronologia, con la chiamata e il risultato veri. Dal secondo turno il contesto è identico all'originale (stessa consegna, stesso ruolo di strumento); non si genera solo quel turno (circa 31 token, 1,6 s, 1,85% del tempo dell'agente). `RAGIONA_DAL=2` come l'originale (il turno pre-compilato conta come passo 1), quindi **cambia una sola cosa**. Il confronto del 18 (copia di Codex, 31/40 contro 32/40, ×1,87) cambiava due cose.

**Prova:** gli stessi 40 compiti di sviluppo e gli stessi 4 blocchi alternati del 18, etichette `v19-bN-O` (originale) e `v19-bN-C` (variante 2), righe in `strumenti/coda-v19-variante2.txt`. Lettura: `node strumenti/leggi-variante.mjs --elenco <i 40 compiti> --O <v19-b*-O> --C <v19-b*-C>` (letta come il 18; il suo punto sulle prime mosse che leggono ancora la consegna non vale: per costruzione è 0).

**Frasi d'esito (fissate prima):**
- «Equivalente, tempo ≈ pari» se persi e guadagnati differiscono di al più 1 e i secondi totali della variante 2 stanno entro ±5% dell'originale. È l'esito atteso (I): il guadagno possibile è circa il 2%, dentro il rumore da una passata all'altra.
- «Più veloce, stessa qualità» solo se persi ≤ 1, guadagnati ≥ persi e i secondi della variante 2 sono più bassi in almeno 3 blocchi su 4 con un totale più basso di almeno il 5%.
- «Peggiore» se persi − guadagnati ≥ 2 o se le risposte troncate aumentano di 3 o più.
- Qualunque esito: nessuna promozione nel codice operativo senza l'ok di Giuseppe; la variante resta una copia. Il confronto non usa il secondo lotto di verifica.
- Rumore atteso a temperatura 0: se la sequenza delle richieste è la stessa, due passate sono identiche; la variante 2 cambia la sequenza (la prima richiesta non c'è), quindi qualche esito può spostarsi per caso nei due sensi (il 18 la copia ne spostò 9 su 40).
