#!/bin/bash
# Sceglie la configurazione del 27B per la passata lunga, leggendo le due prove brevi della coda (27b-dflash2-breve, 27b-mtp-breve),
# poi lancia prova.sh con quella configurazione e con gli argomenti dati (etichetta e resto vengono completati qui).
# Regola (decisa verso le 05:00 del 15/11, prima di vedere le prove): una prova «regge» se ha superato la guardia e ha almeno 3 righe di velocità.
#   DFlash2 se regge ed è più veloce della MTP (o la MTP non regge) → server del ramo blocco-b, TETTO=15000 (ok di Giuseppe, solo 27B+DFlash2);
#   altrimenti MTP se regge → server ufficiale, tetto di base; altrimenti 27B senza bozza → server ufficiale, tetto di base.
# uso, dalla coda: TRACCE=<elenco> ./strumenti/sceglie-27b.sh <etichetta>        prova senza modello: ./strumenti/sceglie-27b.sh --prova
cd "$(dirname "$0")/.." || exit 1
MISURE=${MISURE:-misure}
media() {   # cartella → token/s medi, vuoto se la prova non regge
  local F="$1/velocita.txt"
  [ -s "$F" ] || return
  awk 'NR > 1 && $2 ~ /^[0-9.]+$/ { s += $2; n++ } END { if (n >= 3) printf "%.1f", s / n }' "$F"
}
scegli() {   # stampa: dflash2|mtp|nessuna  token/s_dflash2  token/s_mtp
  local D M
  D=$(media "$(ls -td "$MISURE"/*-27b-dflash2-breve 2>/dev/null | head -1)")
  M=$(media "$(ls -td "$MISURE"/*-27b-mtp-breve 2>/dev/null | head -1)")
  if [ -n "$D" ] && { [ -z "$M" ] || awk -v d="$D" -v m="$M" 'BEGIN { exit !(d > m) }'; }; then echo "dflash2 ${D:--} ${M:--}"
  elif [ -n "$M" ]; then echo "mtp ${D:--} ${M:--}"
  else echo "nessuna ${D:--} ${M:--}"; fi
}
if [ "$1" = --prova ]; then
  T=$(mktemp -d); export MISURE=$T; ok=1
  scrivi() { mkdir -p "$T/$1"; printf 'minuto token/s x\n' > "$T/$1/velocita.txt"; local d=$1; shift; for v in "$@"; do echo "0 $v -/- abcd1234" >> "$T/$d/velocita.txt"; done; }
  atteso() { local s; s=$(scegli | cut -d' ' -f1); [ "$s" = "$1" ] && echo "ok: $2 → $s" || { echo "SBAGLIATO: $2 → $s (atteso $1)"; ok=0; }; }
  atteso nessuna "nessuna prova"
  scrivi 1115-0900-27b-mtp-breve 10 11 12; atteso mtp "solo MTP"
  scrivi 1115-0850-27b-dflash2-breve 14 15; atteso mtp "DFlash2 con 2 righe (non regge)"
  scrivi 1115-0850-27b-dflash2-breve 14 15 16; atteso dflash2 "DFlash2 più veloce"
  scrivi 1115-0850-27b-dflash2-breve 9 9 9; atteso mtp "DFlash2 più lento"
  rm -r "$T/1115-0900-27b-mtp-breve"; atteso dflash2 "MTP fermata dalla guardia, DFlash2 regge"
  rm -r "$T"; [ $ok = 1 ] && echo "prova OK" || { echo "prova FALLITA"; exit 1; }; exit 0
fi
ET=${1:?serve l etichetta}
read -r S D M <<< "$(scegli)"
echo "sceglie-27b: DFlash2 ${D} token/s, MTP ${M} token/s → $S"
export MODELLO=modelli/Qwen3.8-27B-UD-Q3_K_XL.gguf HARNESS=strumenti/harness/candidati.mjs CANDIDATI=1 PRIMO_GREEDY=1
B=motore/b12110/llama-b12110/llama-server
case $S in
  dflash2) TETTO=15000 exec ./strumenti/se-previsione.sh ./strumenti/prova.sh "$ET-dflash2" motore/sorgente/llama.cpp/build/bin/llama-server 16384 0 --reasoning-budget 1000 -md modelli/dflash2-Qwen3.8-27B-Q4_K_M.gguf --spec-type draft-dflash --spec-draft-n-max 7 ;;
  mtp) exec ./strumenti/prova.sh "$ET-mtp" "$B" 16384 0 --reasoning-budget 1000 --spec-type draft-mtp ;;
  *) # aggiunto alle 07:33 del 15/11, dopo che 27b-mtp-breve era stata fermata dalla guardia per 10 MiB (13.650 reali, tetto 13.640):
     # prima la MTP con lotto fisico 256 (buffer di calcolo più piccolo, tetto invariato); se la guardia la ferma (uscita 2), 27B senza bozza.
     ./strumenti/prova.sh "$ET-mtp-ub256" "$B" 16384 0 --reasoning-budget 1000 --spec-type draft-mtp -ub 256; RC=$?
     [ $RC -ne 2 ] && exit $RC
     echo "sceglie-27b: MTP con -ub 256 fermata dalla guardia, passo al 27B senza bozza"
     sleep 30   # la memoria del server spento deve tornare libera prima della nuova misura di base della guardia
     pgrep -x llama-server >/dev/null && { echo "sceglie-27b: c'è ancora un llama-server acceso, non carico"; exit 1; }
     exec ./strumenti/prova.sh "$ET-nobozza" "$B" 16384 0 --reasoning-budget 1000 ;;
esac
