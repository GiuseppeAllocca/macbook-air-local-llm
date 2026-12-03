#!/bin/bash
# Previsione di memoria del 27B a 16k con llama-fit-params, che non carica i pesi: da solo, con la sua MTP interna e con la bozza DFlash2.
# Ok di Giuseppe del 15 novembre (circa 03:00): download di DFlash2 e SOLA previsione, nessun caricamento.
# Misura nota per controllo (M, 12 novembre): 27B a 16k 12.549 MiB previsti; con MTP interna 13.580.
# La previsione con DFlash2 usa il motore del ramo blocco-b (patch B1: conta la bozza DFlash; sul MoE 14.708 previsti contro 14.747 reali).
# uso, dalla coda: BANCO= ./strumenti/previsione-27b.sh
cd "$(dirname "$0")/.." || exit 1
OUT=misure/$(date +%m%d-%H%M)-previsione-27b; mkdir -p "$OUT"
FIT=motore/sorgente/llama.cpp/build/bin/llama-fit-params
COMUNI="-m modelli/Qwen3.8-27B-UD-Q3_K_XL.gguf -c 16384 -ngl 99 -fa on -ctk q8_0 -ctv q8_0 -lv 4"
scrivi() { echo "$*" | tee -a "$OUT/esito.txt"; }
pgrep -x llama-server >/dev/null && { scrivi "c'è già un llama-server acceso: non misuro"; exit 1; }
[ -s modelli/dflash2-Qwen3.8-27B-Q4_K_M.gguf ] || { scrivi "manca modelli/dflash2-Qwen3.8-27B-Q4_K_M.gguf"; exit 1; }
leggi() {   # etichetta, opzioni in più
  local ET=$1 RC P; shift
  "$FIT" $COMUNI "$@" > "$OUT/fit-$ET.log" 2>&1; RC=$?
  P=$(grep -o 'projected to use [0-9]* MiB of device' "$OUT/fit-$ET.log" | tail -1 | grep -o '[0-9][0-9]*')
  scrivi "$ET: prevista ${P:-non letta} MiB (uscita $RC)"
  grep -E "extra model adds|DFlash2|failed to measure|invalid argument|error" "$OUT/fit-$ET.log" | cut -c1-220 | head -5 | tee -a "$OUT/esito.txt"
}
# con l'argomento "dflash2" solo l'ultima (la prima passata del 15/11 alle 04:53 ha già dato 27b 12.910 e 27b-mtp 13.940)
# con "dflash2-ub": la previsione di 27B + DFlash2 con lotti fisici più piccoli (il buffer di calcolo della bozza era 1.467 MiB a -ub di base); solo previsione
if [ "$1" = dflash2-ub ]; then
  for U in 256 128; do leggi "27b-dflash2-ub$U" -ub $U -md modelli/dflash2-Qwen3.8-27B-Q4_K_M.gguf --spec-type draft-dflash; done
  leggi 27b-mtp-ub256 -ub 256 --spec-type draft-mtp
  exit 0
fi
# con "mtp-ub128": la riga di riferimento della prova di velocità del 15 novembre notte (MTP a 3 token, lotto 128, server del ramo blocco-b)
if [ "$1" = mtp-ub128 ]; then leggi 27b-mtp-ub128 -ub 128 --spec-type draft-mtp; exit 0; fi
# con "32k-q4": la riga v27-dflash7-32k-q4 (contesto 32k, cache a 4 bit, lotto 64), con la bozza di base a 3 token: per 7 token aggiungere circa 600 MiB
if [ "$1" = 32k-q4 ]; then
  leggi 27b-dflash2-32k-q4 -c 32768 -ub 64 -md modelli/dflash2-Qwen3.8-27B-Q4_K_M.gguf --spec-type draft-dflash --cache-type-k q4_0 --cache-type-v q4_0
  grep -iE "KV buffer size|RS buffer size|n_ctx +=|type_k|type_v" "$OUT/fit-27b-dflash2-32k-q4.log" | cut -c1-160 | sort | uniq -c | head -12 | tee -a "$OUT/esito.txt"
  exit 0
fi
[ "$1" = dflash2 ] || { leggi 27b; leggi 27b-mtp --spec-type draft-mtp; }
# --spec-draft-n-max non è accettata da llama-fit-params (vale solo per server, cli, speculative): qui resta il valore di base
leggi 27b-dflash2 -md modelli/dflash2-Qwen3.8-27B-Q4_K_M.gguf --spec-type draft-dflash
scrivi "controllo: 27b deve dare circa 12.549 e 27b-mtp circa 13.580 (M, 12 novembre); tetto attuale 13.640"
