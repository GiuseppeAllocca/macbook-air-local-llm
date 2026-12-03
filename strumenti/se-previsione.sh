#!/bin/bash
# Lancia il comando solo se l'ultima previsione 27b-dflash2 (misure/*-previsione-27b/esito.txt) è letta e non supera LIMITE_PREV (di base 15000).
# Ok di Giuseppe del 15/11: caricare 27B + DFlash2 solo con previsione sotto il gradino di 15.000 MiB.
# esce con 4 quando rifiuta: il 3 la coda lo legge come guardia e ritenta dopo 10 minuti (successo il 15/11 alle 07:19)
# RIGA_PREV=<etichetta> legge un'altra riga di esito.txt (es. 27b-dflash2-ub128)
# uso: LIMITE_PREV=15000 ./strumenti/se-previsione.sh <comando...>
cd "$(dirname "$0")/.." || exit 1
F=$(ls -t misure/*-previsione-27b/esito.txt 2>/dev/null | head -1)
P=$(grep -o "^${RIGA_PREV:-27b-dflash2}: prevista [0-9]*" "$F" 2>/dev/null | tail -1 | grep -o '[0-9]*$')
[ -n "$P" ] && [ "$P" -le "${LIMITE_PREV:-15000}" ] || { echo "previsione ${RIGA_PREV:-27b-dflash2} '${P:-non letta}' in $F: oltre ${LIMITE_PREV:-15000} o mancante, non carico"; exit 4; }
echo "previsione ${RIGA_PREV:-27b-dflash2} $P MiB: carico"
exec "$@"
