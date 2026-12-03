# Lettura della verifica del secondo lotto (v2), scritta il 18/11/2026 prima di ogni dato

Insieme: i 60 compiti di verifica di `strumenti/banco/nuovi2` (30 TypeScript + 30 Python), elenco `verifica2-elenco.txt`. Righe: `strumenti/coda-v2.txt` (copia delle righe della V con nomi `v2-`). Il secondo lotto di verifica si usa una volta per versione: niente ritocchi dopo i dati.

## Come si legge
- Lettura: `COMPITI=strumenti/banco/nuovi2 node strumenti/leggi-gradini.mjs --base <v2-base-ts>,<v2-base-py> --cascata <v2-cascata> --27b <v2-27b> --elenco27 <elenco-v2-27b-*/ELENCO.txt> [--pmset … --passate …]`: risolti, guadagnati e persi sulla base (con i nomi), McNemar esatto, secondi a compito, gradini base · strato 0 · leggero · casa · finale senza 27B · finale con 27B. Il leggero e lo strato 0 sono **ricostruiti dai file** della cascata, come nella tabella della bozza per i mentor; la passata dal vivo del leggero resta una voce aperta.
- Compiti toccati da un sonno del Mac: si rifanno una volta e si riportano tutti e due gli esiti (come sulla V).

## Frasi d'esito (fissate prima)
- **Leggero:** «regge» se non perde nessun compito risolto dalla base; con +6 o più (10% di 60) e 0 persi «confermato»; con meno guadagni «stessa direzione, non dimostrato con 60 compiti».
- **Cascata con 27B:** «replica il risultato negativo della V» se perde almeno un compito risolto dalla base; «replica il risultato positivo dello sviluppo» solo se perde 0 compiti, guadagna almeno 6 e p < 0,05. Negli altri casi: si scrivono i numeri, senza frase.
- Il criterio 5.6 di `leggi-gradini.mjs` (profilo notte: guadagnati − persi ≥ 10% dei compiti, p < 0,05 e ≤ 420 s a compito; profilo casa: stessa soglia e ≤ 1,5 volte i secondi della base) vale così com'è.
- **Qwen Code e little-coder** (profilo suo e profilo nostro): si riportano come riferimento sullo stesso insieme, con risolti, secondi a compito e confronto con la base. Nessun criterio di promozione.

## Differenze dal congelamento `e3adcd2` (dichiarate)
- `strumenti/harness/agente.sb`: regole del 17/11 per lo spostamento nella wiki (la cartella di lavoro si riapre) e, dal 18/11 sera, negazioni di lettura su `~/Desktop/ai_locale/{misure,misure-fase1,_da_cancellare,.git}` con riapertura della sola cartella di lavoro. Provato con il percorso vero della cartella di lavoro: scrittura e lettura riescono, `misure/` resta negata.
- `strumenti/banco/chiuso.sb` e `strumenti/banco/prova.mjs`: solo i parametri `PYUV` e `PYENV` con i percorsi veri dell'interprete (collegamenti simbolici dal 17/11).
- `strumenti/harness/test-sospetti.mjs`: percorsi (non caricato dalla cascata). `strumenti/leggi-gradini.mjs`: controllo `--elenco27` (già usato sulla V).
- `prova.sh`, `coda-notte.sh`, `harness/cascata2.mjs`, `harness/candidati.mjs`, `harness/agente.mjs`: identici al congelamento.
- `codice/ai_locale/misure` è ora un collegamento a `~/Desktop/ai_locale/misure`: gli script non cambiano.
- Controllo sulle tracce (ricerca per parole in `passi.jsonl`, quindi non esaustiva): nella notte V (17/11) e nel confronto della variante (18/11), che giravano con la sandbox vecchia, nessun accesso visto ai percorsi ora negati; i soli ritrovamenti sono la cartella di lavoro del modello nei messaggi d'errore e la parola «riferimento».
