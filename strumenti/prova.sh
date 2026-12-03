#!/bin/bash
# Una prova = un comando: avvia llama-server, misura la velocità per N minuti, lo spegne.
# uso: strumenti/prova.sh <etichetta> <binario> <contesto> <minuti> [flag extra di llama-server...]
# es.: strumenti/prova.sh mtp motore/b12110/llama-b12110/llama-server 16384 10 --spec-type draft-mtp
# davanti al comando: TETTO=<MiB> alza il tetto, PROMPT_FILE=<file> manda un testo lungo, SPEGNI_DOPO=<s> prova la guardia
#   BANCO=1 fa girare i compiti con test di banco/ invece del giro di velocità (minuti = 0; variabili in banco/gira.mjs)
#   ESEGUI='<comando>' (minuti = 0) lancia il comando a server acceso, con la cartella degli esiti in $OUT: es. ESEGUI='node mio-script.mjs dati/ingresso.json "$OUT"' (esempio neutro dal 2026-11-30)
#   CODA=1 (con PROMPT_FILE) mette in coda al testo la parte che cambia: misura il riuso del prefisso tra richieste diverse
#   MODELLO=<file> prova un altro GGUF
#   PARALLELO=1 (con --parallel 2) manda due richieste insieme; DOMANDE=<file> (con PROMPT_FILE) fa le domande «domanda|valore» sul testo lungo
#   minuti = 0: solo caricamento, per leggere la memoria prevista
cd "$(dirname "$0")/.." || exit 1   # radice del progetto: modelli/, motore/ e misure/ stanno lì
ET=$1 BIN=$2 CTX=$3 MIN=$4; shift 4
MODELLO=${MODELLO:-modelli/Qwen3.8-27B-UD-Q3_K_XL.gguf}
OUT=misure/$(date +%m%d-%H%M)-$ET; mkdir -p "$OUT"
pgrep -x llama-server >/dev/null && { echo "c'è già un llama-server acceso"; exit 1; }
# qualsiasi motore occupi la porta conta come server acceso, non solo llama-server
lsof -nP -iTCP:8080 -sTCP:LISTEN >/dev/null && { echo "la porta 8080 è già occupata"; exit 1; }
# memoria reale del server in MiB = pagine wired in più rispetto a prima dell'avvio (pesi e buffer Metal sono wired).
# Non footprint: non conta i pesi mappati dal file (14 novembre: 661 MiB contro 12.764 previsti; wired +12.757).
# Vuoto se non si legge. shortcut: conta anche ciò che altri processi bloccano nel frattempo (errore prudente); se un altro
# processo libera memoria wired durante il caricamento la stima scende: con più server GPU insieme servirebbe un'altra misura
wired() { vm_stat | awk '/Pages wired down/ {gsub("\\.","",$4); print int($4*16384/1048576)}'; }
W0=$(wired)
reale() { local W; W=$(wired); [ -n "$W" ] && [ -n "$W0" ] && echo $(( W - W0 )); }
swap() { sysctl -n vm.swapusage | awk '{print int($6)}'; }   # MB di swap usati
SWAP0=$(swap)

# --cache-ram 0 e --ctx-checkpoints 4: senza, le cache del server crescono in RAM fino alla pressione di memoria
"$BIN" -m "$MODELLO" --host 127.0.0.1 --port 8080 --ctx-size "$CTX" -ngl 99 --flash-attn on \
  --cache-type-k q8_0 --cache-type-v q8_0 --jinja --reasoning-budget 0 --parallel 1 \
  --cache-ram 0 --ctx-checkpoints 4 -lv 4 "$@" > "$OUT/server.log" 2>&1 &
PID=$!; T_AVVIO=$(date +%s)
TETTO=${TETTO:-13640}   # MiB di memoria GPU prevista: 75% del budget. Si alza solo con l'ok di Giuseppe.
# con una richiesta in corso il server ignora il primo segnale: dopo 5 s si forza
spegni() { kill $PID 2>/dev/null; sleep 5; kill -9 $PID 2>/dev/null; }
trap spegni EXIT

# guardia: spegne il server con 3 controlli di fila a pressione 2 (9 s), subito a pressione 4 o se lo swap cresce di oltre 1 GB
# (dal 13 novembre, ok di Giuseppe: la notte 12-13 tre spegnimenti per un solo controllo a 2, swap sempre 0)
( N2=0 G=0; while kill -0 $PID 2>/dev/null; do
    P=$(sysctl -n kern.memorystatus_vm_pressure_level); S=$(( $(swap) - SWAP0 ))
    [ "$P" -gt 1 ] && N2=$((N2 + 1)) || N2=0
    # memoria reale una volta al minuto (20 giri da 3 s): footprint costa più di sysctl
    R=""; [ $((G % 20)) -eq 0 ] && R=" reale=$(reale)MiB"; G=$((G + 1))
    echo "$(date +%T) pressione=$P swap=+${S}MB$R" >> "$OUT/memoria.txt"
    # SPEGNI_DOPO=<secondi> fa scattare la guardia apposta: serve a provarla con una richiesta in corso
    if [ "$N2" -ge 3 ] || [ "$P" -ge 4 ] || [ "$S" -gt 1024 ] || { [ -n "$SPEGNI_DOPO" ] && [ $(( $(date +%s) - T_AVVIO )) -gt "$SPEGNI_DOPO" ]; }; then
      echo "GUARDIA: spengo il server (pressione=$P, swap=+${S}MB)" | tee -a "$OUT/memoria.txt"; kill -9 $PID
    fi
    sleep 3
  done ) &

for i in $(seq 90); do
  curl -sf 127.0.0.1:8080/health >/dev/null && break
  kill -0 $PID 2>/dev/null || { echo "server morto all'avvio:"; tail -8 "$OUT/server.log"; exit 1; }
  sleep 2
done
PREV=$(sed -n 's/.*projected to use \([0-9]*\) MiB.*/\1/p' "$OUT/server.log" | tail -1)
echo "memoria GPU prevista: ${PREV:-non trovata nel log} MiB (tetto $TETTO)" | tee "$OUT/memoria-gpu.txt"
grep -iE "recommendedMax|projected to use|mtp|nextn|draft" "$OUT/server.log" | cut -c1-220 | head -12 >> "$OUT/memoria-gpu.txt"
# se una delle due non si legge non si genera: il tetto non deve saltare proprio quando manca il dato
if [ -z "$PREV" ] || [ "$PREV" -gt "$TETTO" ]; then echo "memoria prevista non letta o oltre il tetto: non genero"; exit 2; fi
# memoria reale: la previsione del log non conta una bozza DFlash (13 novembre: 12.953 previsti, 14.706 occupati).
# Si legge dopo una richiesta da un token, perché i buffer di calcolo si allocano alla prima richiesta
curl -s --max-time 120 127.0.0.1:8080/v1/chat/completions -H 'Content-Type: application/json' \
  -d '{"messages":[{"role":"user","content":"ok"}],"max_tokens":1,"temperature":0}' >/dev/null
REALE=$(reale)
echo "memoria reale dopo il caricamento: ${REALE:-non letta} MiB (tetto $TETTO)" | tee -a "$OUT/memoria-gpu.txt"
if [ -z "$REALE" ] || [ "$REALE" -gt "$TETTO" ]; then echo "memoria reale non letta o oltre il tetto: non genero"; exit 2; fi
# PIPESTATUS: il codice d'uscita è quello del banco, non quello di tee (un banco fermato non deve sembrare riuscito)
if [ -n "$BANCO" ]; then node strumenti/banco/gira.mjs "$OUT" | tee "$OUT/banco.txt"; RC=${PIPESTATUS[0]}; echo "esiti in $OUT"; exit $RC; fi
# ESEGUI='<comando>' lancia un comando qualsiasi a server acceso, con guardia e tetto (le deleghe, delega.mjs); trova la cartella degli esiti in $OUT
if [ -n "$ESEGUI" ]; then OUT="$OUT" bash -c "$ESEGUI" | tee "$OUT/esegui.txt"; RC=${PIPESTATUS[0]}; echo "esiti in $OUT"; exit $RC; fi
# DOMANDE=<file> con PROMPT_FILE: una richiesta per riga «domanda|valore atteso» sullo stesso testo lungo, in testa, così dalla seconda si riusa il prefisso
if [ -n "$DOMANDE" ]; then
  echo "n esito token_del_prompt dalla_cache secondi risposta" | tee "$OUT/domande.txt"; n=0
  while IFS='|' read -r D ATT; do
    [ -z "$D" ] && continue; n=$((n+1))
    jq -n --rawfile t "$PROMPT_FILE" --arg d "$D" '{messages:[{role:"user",content:($t + "\n\nDomanda sul testo qui sopra: " + $d + " Rispondi solo con il valore.")}],max_tokens:60,temperature:0,chat_template_kwargs:{enable_thinking:false}}' \
    | curl -s --max-time 3600 127.0.0.1:8080/v1/chat/completions -H 'Content-Type: application/json' -d @- > "$OUT/domanda-$n.json"
    A=$(jq -r '.choices[0].message.content' "$OUT/domanda-$n.json" 2>/dev/null | tr '\n' ' ')
    case "$A" in *"$ATT"*) E=OK;; *) E=NO;; esac
    echo "$n $E $(jq -r '"\(.timings.prompt_n) \(.timings.cache_n // "?") \(.timings.prompt_ms/1000|round)"' "$OUT/domanda-$n.json" 2>/dev/null) $A" | tee -a "$OUT/domande.txt"
  done < "$DOMANDE"
  echo "esiti in $OUT"; exit 0
fi

COMPITI=("una funzione che converte un intero senza segno in stringa binaria a larghezza fissa"
         "una coda a priorità con heap binario"
         "un parser di espressioni aritmetiche con parentesi"
         "una simulazione di RAM sincrona a doppia porta")
T0=$(date +%s); FINE=$(( T0 + MIN*60 )); i=0
# PARALLELO=1 (server con --parallel 2): due richieste insieme a ogni giro; token sommati sul tempo vero del giro
if [ -n "$PARALLELO" ]; then
  ora() { perl -MTime::HiRes=time -e 'printf "%.3f", time'; }
  echo "minuto token/s_sommati token/s_A token/s_B" | tee "$OUT/velocita.txt"
  while [ "$(date +%s)" -lt "$FINE" ] && kill -0 $PID 2>/dev/null; do
    S0=$(ora); PIDS=""
    for k in 0 1; do
      jq -n --arg p "Scrivi in TypeScript ${COMPITI[$(( (i + k) % 4 ))]}, con tre test vitest. Variante $i-$k." '{messages:[{role:"user",content:$p}],max_tokens:400,temperature:0}' \
      | curl -s --max-time 1800 127.0.0.1:8080/v1/chat/completions -H 'Content-Type: application/json' -d @- > "$OUT/risposta-$i-$k.json" &
      PIDS="$PIDS $!"
    done
    wait $PIDS   # solo le due richieste: un wait senza argomenti aspetterebbe anche server e guardia
    N=$(jq -s 'map(.timings.predicted_n // 0) | add' "$OUT/risposta-$i-0.json" "$OUT/risposta-$i-1.json" 2>/dev/null)
    echo "$(( ($(date +%s) - T0) / 60 )) $(perl -e "printf '%.1f', $N / ($(ora) - $S0)") $(jq -r '(.timings.predicted_per_second*10|round)/10' "$OUT/risposta-$i-0.json" "$OUT/risposta-$i-1.json" 2>/dev/null | tr '\n' ' ')" | tee -a "$OUT/velocita.txt"
    i=$((i+1))
  done
  echo "esiti in $OUT"; exit 0
fi
echo "minuto token/s bozze_accettate/proposte impronta_del_testo token_del_prompt prefill_token/s" | tee "$OUT/velocita.txt"
while [ "$(date +%s)" -lt "$FINE" ] && kill -0 $PID 2>/dev/null; do
  # compito diverso a ogni giro: altrimenti le cache n-gram imparano la risposta e la misura è falsata
  P="Scrivi in TypeScript ${COMPITI[$((i % 4))]}, con tre test vitest. Variante $i."; i=$((i+1))
  # PROMPT_FILE=<file> misura il prefill lungo. Il numero in testa cambia a ogni giro: senza, il secondo giro pesca dalla cache del prefisso
  [ -n "$PROMPT_FILE" ] && P="Giro $i. $(cat "$PROMPT_FILE") Riassumi in cinque righe il testo qui sopra."
  [ -n "$PROMPT_FILE" ] && [ -n "$CODA" ] && P="$(cat "$PROMPT_FILE") Giro $i. Riassumi in cinque righe il testo qui sopra."
  R="$OUT/risposta-$i.json"
  jq -n --arg p "$P" '{messages:[{role:"user",content:$p}],max_tokens:400,temperature:0}' \
  | curl -s --max-time 1800 127.0.0.1:8080/v1/chat/completions -H 'Content-Type: application/json' -d @- > "$R"
  # l'impronta del testo serve a confrontare due prove: stesso giro, stessa impronta = output identico
  echo "$(jq -r --arg m "$(( ($(date +%s) - T0) / 60 ))" \
      '"\($m) \((.timings.predicted_per_second*10|round)/10) \(.timings.draft_n_accepted // "-")/\(.timings.draft_n // "-")"' "$R" 2>/dev/null) $(jq -r '.choices[0].message.content' "$R" 2>/dev/null | md5 | cut -c1-8) $(jq -r '"\(.timings.prompt_n) \((.timings.prompt_per_second*10|round)/10)"' "$R" 2>/dev/null)" \
  | tee -a "$OUT/velocita.txt"
  # secondo turno della stessa conversazione: se rilegge pochi token il prefisso è stato riusato, se li rilegge tutti no
  if [ -n "$PROMPT_FILE" ]; then
    jq -n --arg p "$P" --arg a "$(jq -r '.choices[0].message.content' "$R")" \
      '{messages:[{role:"user",content:$p},{role:"assistant",content:$a},{role:"user",content:"Ora dimmi in una riga di che cosa parla la prima frase del testo."}],max_tokens:60,temperature:0}' \
    | curl -s --max-time 1800 127.0.0.1:8080/v1/chat/completions -H 'Content-Type: application/json' -d @- > "$OUT/risposta-$i-turno2.json"
    echo "  turno2: $(jq -r '"riletti \(.timings.prompt_n) token in \(.timings.prompt_ms/1000|round) s, dalla cache \(.timings.cache_n // "?")"' "$OUT/risposta-$i-turno2.json" 2>/dev/null)" | tee -a "$OUT/velocita.txt"
  fi
done
echo "esiti in $OUT"
