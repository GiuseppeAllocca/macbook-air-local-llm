#!/bin/bash
# Unione delle passate «d27-risolti» (il 27B da solo sui 45 compiti risolti dal MoE): per ogni compito di RISOLTI-sviluppo.txt
# l'esito in ciascuna cartella che lo contiene. Righe con un solo campo = mancante; con più cartelle = doppione.
# uso: strumenti/unione-d27.sh > misure/d27-risolti-unione-<data>.txt     (scritto il 17/11 da Opus; solo lettura)
cd "$(dirname "$0")/.." || exit 1
for t in $(cat strumenti/banco/nuovi/RISOLTI-sviluppo.txt); do
  r=""; for d in 1116-0115-d27-risolti 1116-1149-d27-risolti-resto 1117-0241-d27-risolti-resto2; do
    x=$(grep "^$t " misure/$d/banco.txt | cut -d' ' -f2); [ -n "$x" ] && r="$r $d:$x"; done
  echo "$t$r"
done
