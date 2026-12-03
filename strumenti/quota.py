# Dove va la quota di Claude Code: legge i campi usage dei log in ~/.claude/projects e stima
# di che cosa è fatto il contesto riletto a ogni chiamata. Solo lettura. Uso: python3 -I quota.py
import json, glob, os, collections as C

CPT = float(os.environ.get('QUOTA_CPT', 3.2))  # caratteri per token: stima (italiano + codice), non misura; corretto il 2026-11-30: QUOTA_CPT la cambia
date = []; per_modello = C.defaultdict(C.Counter); base = []
attrib = C.Counter(); scritti = C.Counter(); tot_cr = chiamate = compatt = cw5 = cw1 = thinking_c = 0; prima_vs_max = C.Counter()
scritti_visti = set()  # corretto il 2026-11-30, dopo le prove: testi dei tool una volta per tool_use.id su tutti i file (prima per file: le sessioni riprese li ricontavano)
for f in sorted(glob.glob(os.path.expanduser('~/.claude/projects/**/*.jsonl'), recursive=True)):
    ctx = C.Counter(); nomi = {}; uso = {}; visti = set(); primo = True
    for l in open(f, errors='ignore'):
        try: r = json.loads(l)
        except Exception: continue
        if r.get('timestamp'): date.append(r['timestamp'][:10])
        if r.get('type') == 'system' and r.get('subtype') == 'compact_boundary':
            ctx = C.Counter(); compatt += 1; continue
        m = r.get('message') if isinstance(r.get('message'), dict) else {}
        cont = m.get('content')
        if r.get('type') == 'assistant':
            mid = m.get('id'); u = m.get('usage') or {}
            if mid and u:
                if mid not in uso:  # prima riga della chiamata: il contesto è quello accumulato finora
                    # corretto il 2026-11-30, dopo le prove: l'uscita per modello è il massimo fra le righe della chiamata (sommata a fine file),
                    # non la prima riga, che nello streaming ha output_tokens parziali
                    uso[mid] = [u.get('output_tokens') or 0, 0, m.get('model', '?')]
                    cr = u.get('cache_read_input_tokens') or 0; tot_cr += cr; chiamate += 1
                    cc = u.get('cache_creation') or {}
                    cw5 += cc.get('ephemeral_5m_input_tokens') or 0; cw1 += cc.get('ephemeral_1h_input_tokens') or 0
                    pm = per_modello[m.get('model', '?')]; pm['chiamate'] += 1
                    for k in ('input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens'): pm[k] += u.get(k) or 0
                    if primo and not r.get('isSidechain') and cr + (u.get('cache_creation_input_tokens') or 0) > 0:
                        base.append(cr + (u.get('cache_creation_input_tokens') or 0)); primo = False
                    noto = sum(ctx.values()) / CPT
                    scala = cr / noto if noto > cr else 1
                    for k, v in ctx.items(): attrib[k] += v / CPT * scala
                    attrib['non attribuito (parte fissa e altro)'] += max(cr - noto, 0)
                uso[mid][1] = max(uso[mid][1], u.get('output_tokens') or 0)
            for b in (cont if isinstance(cont, list) else []):
                key = (r.get('uuid'), json.dumps(b, sort_keys=True)[:200])
                if key in visti: continue
                visti.add(key); t = b.get('type')
                if t == 'thinking': n = len(b.get('thinking', '')); thinking_c += n; ctx['ragionamento visibile di Claude'] += n
                elif t == 'text': ctx['testo di Claude'] += len(b.get('text', ''))
                elif t == 'tool_use':
                    nomi[b.get('id')] = b.get('name')
                    n = len(json.dumps(b.get('input', {}), ensure_ascii=False))
                    ctx['chiamate di Claude a ' + str(b.get('name'))] += n   # nel contesto sì: la sessione ripresa lo rilegge davvero
                    tid = b.get('id') or (f, key)
                    if tid not in scritti_visti: scritti_visti.add(tid); scritti[str(b.get('name'))] += n
        elif r.get('type') == 'user':
            if isinstance(cont, str): ctx['messaggi utente / sistema'] += len(cont)
            for b in (cont if isinstance(cont, list) else []):
                if b.get('type') == 'tool_result':
                    x = b.get('content'); n = len(x) if isinstance(x, str) else len(json.dumps(x, ensure_ascii=False))
                    ctx['risultati: ' + str(nomi.get(b.get('tool_use_id'), '?'))] += n
                elif b.get('type') == 'text': ctx['messaggi utente / sistema'] += len(b.get('text', ''))
    for a, b, mo in uso.values(): prima_vs_max['prima riga'] += a; prima_vs_max['massimo'] += b; per_modello[mo]['output_tokens'] += b

print('Periodo:', min(date), '→', max(date), '| giorni con attività:', len(set(date)))
print('Controllo dei doppioni (output_tokens):', dict(prima_vs_max))
print('\nPer modello:')
for mo, c in sorted(per_modello.items(), key=lambda x: -x[1]['output_tokens']):
    print(f"  {mo:22} chiamate {c['chiamate']:5}  uscita {c['output_tokens']:9}  cache scritta {c['cache_creation_input_tokens']:9}  cache letta {c['cache_read_input_tokens']:11}")
print(f'\nCache scritta: 5 minuti {cw5}, 1 ora {cw1}. Ragionamento visibile nei log: {thinking_c} caratteri')
print(f'Chiamate {chiamate}, compattazioni {compatt}, cache letta {tot_cr}, media per chiamata {tot_cr // max(chiamate, 1)}')
print(f'Contesto alla prima chiamata di una sessione: minimo {min(base)}, media {sum(base)//len(base)}, massimo {max(base)}, sessioni {len(base)}')
print('Caratteri scritti da Claude nelle chiamate ai tool:', dict(scritti.most_common(6)))
print(f'\nDi che cosa è fatta la cache riletta (stima a {CPT} caratteri per token):')
for k, v in attrib.most_common(16): print(f'  {k:52} {v/1e6:7.1f} M  {100*v/tot_cr:5.1f}%')
