# Quota di Claude Code in una finestra di date, solo per le sessioni di AI locale (2026-11-23, Claude).
# Non modifica codice/quota.py (prima fase, congelata): prepara una cartella temporanea con le sole
# sessioni scelte e lancia quota.py su quella, con HOME puntata lì. Legge soltanto i log di
# ~/.claude/projects (o --radice); la cartella temporanea si toglie da sola, i log veri non si toccano.
# Regola di selezione scritta prima di contare (file di lavoro non incluso nel repository).
#
# Uso, dalla radice del repository:
#   python3 -I strumenti/quota-finestra.py --da 2026-11-10 --a 2026-11-21 [--escludi <id1>,<id2>] [--senza-dedup]
#   --elenco        solo l'elenco delle sessioni, senza conteggio
#   --tutte         nessun filtro di progetto (solo la finestra)
#   --escludi       prefissi di sessioni (8 caratteri) da togliere dopo il filtro (le dubbie)
#   --senza-dedup   non toglie i doppioni fra sessioni riprese (comportamento di quota.py da solo)
#   --prova         auto-verifica su log finti, senza toccare i log veri
#   --cpt N         caratteri per token (3,2 di base), anche per quota.py; --marcatori a,b  marcatori di progetto al posto di quelli sotto
#
# Criterio (approssimativo: va controllato sull'elenco stampato prima di usare i numeri):
# - una sessione è il suo file principale più i file dei suoi subagenti;
# - entra se il suo primo timestamp (data UTC) cade nella finestra, estremi compresi;
# - è di AI locale se la cartella di lavoro (cwd) o un input di Claude a uno strumento
#   contiene uno dei marcatori qui sotto;
# - taglio: i messaggi con timestamp dopo AAAA-MM-GGT23:59:59Z di --a non contano (la sessione
#   nata nella finestra e proseguita dopo si legge da una copia filtrata);
# - doppioni: un messaggio dell'assistente (stesso message.id) in più sessioni conta una volta,
#   nella prima per data; nelle copie si toglie `usage` (il contenuto resta).
import argparse, collections, datetime, glob, json, os, re, subprocess, sys, tempfile

MARCATORI_CWD = ('ai_locale', 'AI locale', 'braistorming', 'local_ai')  # si sovrascrivono con --marcatori
MARCATORI_STRUMENTI = ('ai_locale', 'progetti/AI locale', 'braistorming', 'local_ai')
# corretto il 2026-11-30, dopo le prove: nel repository quota.py sta in questa cartella (prima '../../quota.py', il percorso della cartella di lavoro)
QUOTA = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'quota.py')
CPT = float(os.environ.get('QUOTA_CPT', 3.2))  # caratteri per token, come in quota.py (stima); --cpt lo cambia per tutti e due


def leggi_sessione(file):
    prima = None; primo_ts = None; cwd = set(); motivo = None; righe = 0
    for f in file:
        for l in open(f, errors='ignore'):
            righe += 1
            try: r = json.loads(l)
            except Exception: continue
            if not isinstance(r, dict): continue
            t = r.get('timestamp')
            if isinstance(t, str) and len(t) >= 10:
                if prima is None or t[:10] < prima: prima = t[:10]
                if primo_ts is None or t < primo_ts: primo_ts = t
            if isinstance(r.get('cwd'), str): cwd.add(r['cwd'])
            if motivo is None and r.get('type') == 'assistant':
                m = r.get('message') if isinstance(r.get('message'), dict) else {}
                for b in (m.get('content') if isinstance(m.get('content'), list) else []):
                    if isinstance(b, dict) and b.get('type') == 'tool_use':
                        s = json.dumps(b.get('input', {}), ensure_ascii=False)
                        for k in MARCATORI_STRUMENTI:
                            if k in s: motivo = 'uno strumento cita ' + k; break
                    if motivo: break
    for c in sorted(cwd):
        for k in MARCATORI_CWD:
            if k in c: return prima, 'cwd contiene ' + k, righe, cwd, primo_ts
    return prima, motivo, righe, cwd, primo_ts


def copia_filtrata(src, dest, taglio, dedup, proprietario, chiave):
    """Scrive dest = src senza i messaggi dopo il taglio e, nelle copie, senza `usage`; se nulla cambia, collegamento."""
    out = []; cambiato = False
    for l in open(src, errors='ignore'):
        try: r = json.loads(l)
        except Exception: out.append(l); continue
        if not isinstance(r, dict): out.append(l); continue
        t = r.get('timestamp')
        if isinstance(t, str) and t[:19] > taglio: cambiato = True; continue
        m = r.get('message') if isinstance(r.get('message'), dict) else {}
        if dedup and r.get('type') == 'assistant' and m.get('id') and m.get('usage'):
            if proprietario.setdefault(m['id'], chiave) != chiave:
                del m['usage']; cambiato = True; out.append(json.dumps(r, ensure_ascii=False) + '\n'); continue
        out.append(l)
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    if cambiato:
        with open(dest, 'w') as w: w.writelines(out)
    else: os.symlink(src, dest)
    return cambiato


def categorie(base, dedup=True):
    """Somma dei campi usage, una volta per chiamata (ogni message.id in ogni file), come quota.py."""
    # corretto il 2026-11-30, dopo le prove: l'output di una chiamata è il massimo fra le sue righe (le prime righe dello
    # streaming hanno output_tokens parziali); prima tot e W usavano la prima riga, che resta in output_prima_riga per confronto.
    # corretto il 2026-11-30, dopo le prove: i testi di Write ed Edit si contano una volta per tool_use.id su tutti i file;
    # prima la chiave era per file, e nelle sessioni riprese le copie (senza usage, ma con content) si contavano di nuovo.
    # Con --senza-dedup resta il comportamento di prima (una volta per file).
    c = collections.Counter(); scritti = set()
    for f in glob.glob(os.path.join(base, '**', '*.jsonl'), recursive=True):
        visti = {}
        for l in open(f, errors='ignore'):
            try: r = json.loads(l)
            except Exception: continue
            if r.get('type') != 'assistant': continue
            m = r.get('message') if isinstance(r.get('message'), dict) else {}
            mid = m.get('id'); u = m.get('usage') or {}
            if mid and u:
                if mid not in visti:
                    visti[mid] = u.get('output_tokens') or 0
                    c['chiamate'] += 1; c['output_prima_riga'] += u.get('output_tokens') or 0
                    for k in ('input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens'): c[k] += u.get(k) or 0
                    cc = u.get('cache_creation') or {}
                    c['cw5'] += cc.get('ephemeral_5m_input_tokens') or 0; c['cw1'] += cc.get('ephemeral_1h_input_tokens') or 0
                else: visti[mid] = max(visti[mid], u.get('output_tokens') or 0)
            for b in (m.get('content') if isinstance(m.get('content'), list) else []):
                if isinstance(b, dict) and b.get('type') == 'tool_use' and b.get('name') in ('Write', 'Edit'):
                    key = b['id'] if dedup and b.get('id') else (f, r.get('uuid'), b.get('id'))
                    if key in scritti: continue
                    scritti.add(key); c['car_' + b['name']] += len(json.dumps(b.get('input', {}), ensure_ascii=False))
        c['output_tokens'] += sum(visti.values())
    c['output_max'] = c['output_tokens']
    return c


def riassunto(c, uscita_quota):
    tot = c['input_tokens'] + c['cache_creation_input_tokens'] + c['cache_read_input_tokens'] + c['output_tokens']
    n = max(c['chiamate'], 1)
    # corretto il 2026-11-30, dopo le prove: output al massimo per chiamata, la prima riga solo per confronto
    L = [f"Categorie (token, una volta per chiamata): chiamate {c['chiamate']}",
         f"  cache letta {c['cache_read_input_tokens']}  cache scritta {c['cache_creation_input_tokens']} (5 min {c['cw5']}, 1 ora {c['cw1']})  input {c['input_tokens']}  output {c['output_tokens']} (massimo per chiamata; con la sola prima riga {c['output_prima_riga']})",
         f"  totale {tot}; per chiamata: totale {tot // n}, cache letta {c['cache_read_input_tokens'] // n}, cache scritta {c['cache_creation_input_tokens'] // n}, input {c['input_tokens'] // n}, output {c['output_tokens'] // n}"]
    for nome, k in (('cache letta', 'cache_read_input_tokens'), ('cache scritta', 'cache_creation_input_tokens'), ('input', 'input_tokens'), ('output', 'output_tokens')):
        L.append(f"  quota in token: {nome} {100 * c[k] / max(tot, 1):.2f}%")
    # pesi relativi (calcolo C): unità di input, non denaro
    for nome, lett, scr in (('pesi API: lettura 0,1; scrittura 5m 1,25 / 1h 2; output 5', 0.1, None), ('pesi API Opus/Sonnet 5.5: lettura 0,05', 0.05, None), ('cache letta a peso 1 (estremo alto)', 1.0, None), ('cache letta a peso 0 (estremo basso)', 0.0, None)):
        pesa = lambda cr, cw5, cw1, i, o: lett * cr + 1.25 * cw5 + 2.0 * cw1 + i + 5.0 * o
        W = pesa(c['cache_read_input_tokens'], c['cw5'], c['cw1'], c['input_tokens'], c['output_tokens'])
        wt = {}
        for t in ('Write', 'Edit'):
            tok = c['car_' + t] / CPT
            m = re.search(r'chiamate di Claude a ' + t + r'\s+([\d.]+) M', uscita_quota)
            riletti = float(m.group(1)) * 1e6 if m else None
            wt[t] = (tok, riletti, (5.0 * tok + 2.0 * tok + lett * (riletti or 0)) / max(W, 1) * 100)
        L.append(f"  [{nome}] totale pesato {W:.3e}; testi scritti: " + '; '.join(
            f"{t} {v[0]/1e3:.0f}k token, riletti {'n.d.' if v[1] is None else f'{v[1]/1e6:.1f} M'}, peso {v[2]:.2f}%" for t, v in wt.items())
            + f"; Write+Edit {sum(v[2] for v in wt.values()):.2f}%")
    return '\n'.join(L)


def conta(radice, da, al, taglio, escludi=(), dedup=True, tutte=False, solo_elenco=False, quiet=False):
    p = lambda *x, **k: None if quiet else print(*x, **k)
    gruppi = {}
    for f in sorted(glob.glob(os.path.join(radice, '**', '*.jsonl'), recursive=True)):
        parti = os.path.relpath(f, radice).split(os.sep)
        if len(parti) < 2: continue
        sess = parti[1][:-6] if parti[1].endswith('.jsonl') else parti[1]
        gruppi.setdefault((parti[0], sess), []).append(f)
    righe_el = []; tenute = []; fuori = 0
    for (proj, sess), file in gruppi.items():
        prima, motivo, righe, cwd, pts = leggi_sessione(file)
        if prima is None or not (da <= prima <= al): fuori += 1; continue
        tieni = (tutte or motivo is not None) and not any(sess.startswith(e) for e in escludi)
        if tieni: tenute.append((pts, sess, proj, file))
        dove = ', '.join(sorted(os.path.basename(c.rstrip('/')) or c for c in cwd)) or '?'
        righe_el.append((prima, 'TENUTA  ' if tieni else 'scartata', proj, sess[:8], len(file), righe,
                         motivo or ('nessun filtro' if tutte else 'nessun marcatore'), dove))
    p(f'Finestra {da} -> {al} (data UTC del primo messaggio), taglio messaggi dopo {taglio}Z, filtro: {"nessuno" if tutte else "sessioni di AI locale"}'
      f', escluse a mano: {",".join(escludi) or "nessuna"}, doppioni: {"tolti" if dedup else "NON tolti"}')
    p(f'Log letti da {radice}: {len(gruppi)} sessioni, {fuori} fuori finestra\n')
    for r in sorted(righe_el):
        p(f'{r[1]}  {r[0]}  {r[2]}  {r[3]}  file {r[4]}  righe {r[5]}  [{r[6]}]  cwd: {r[7]}')
    n_t = len(tenute)
    p(f'\nSessioni nella finestra: {len(righe_el)}, tenute {n_t}, scartate {len(righe_el) - n_t}')
    if solo_elenco: return None
    if not tenute: p('Nessuna sessione tenuta: niente da contare.'); return None
    if not os.path.isfile(QUOTA): p('quota.py non trovato in', QUOTA); return None
    with tempfile.TemporaryDirectory(prefix='quota-finestra-') as tmp:
        base = os.path.join(tmp, '.claude', 'projects'); proprietario = {}; mod = 0
        for pts, sess, proj, file in sorted(tenute):  # prima le sessioni più vecchie: i doppioni restano a loro
            for f in file:
                dest = os.path.join(base, proj, os.path.relpath(f, os.path.join(radice, proj)))
                mod += copia_filtrata(f, dest, taglio[:19], dedup, proprietario, (proj, sess))
        p(f'\nFile riscritti (taglio o doppioni): {mod}')
        p(f'--- quota.py sulle {n_t} sessioni tenute ---\n', flush=True)
        q = subprocess.run([sys.executable, '-I', QUOTA], env=dict(os.environ, HOME=tmp), capture_output=True, text=True)
        p(q.stdout, q.stderr, sep='')
        c = categorie(base, dedup); p('\n' + riassunto(c, q.stdout))   # corretto il 2026-11-30: dedup passa anche ai testi di Write ed Edit
        return c, q.stdout, n_t


def prova():
    def ass(mid, ts, i, o, cr, cc, extra=None):
        content = [{'type': 'text', 'text': 'x'}] + (extra or [])
        return {'type': 'assistant', 'timestamp': ts, 'uuid': 'u' + mid,
                'message': {'id': mid, 'model': 'm', 'content': content, 'usage': {'input_tokens': i, 'output_tokens': o, 'cache_read_input_tokens': cr, 'cache_creation_input_tokens': cc, 'cache_creation': {'ephemeral_5m_input_tokens': 0, 'ephemeral_1h_input_tokens': cc}}}}
    def scrivi(rad, proj, sess, cwd, righe):
        d = os.path.join(rad, proj); os.makedirs(d, exist_ok=True)
        with open(os.path.join(d, sess + '.jsonl'), 'w') as w:
            for r in righe: r.setdefault('cwd', cwd); w.write(json.dumps(r) + '\n')
    w1 = {'type': 'tool_use', 'id': 'tw1', 'name': 'Write', 'input': {'content': 'x' * 30}}
    m1 = ass('m1', '2026-11-10T10:00:00.000Z', 10, 100, 1000, 200, [w1])
    # 2026-11-30: una chiamata in due righe di streaming, la prima con output parziale (1), la seconda con quello vero (50)
    m8a = ass('m8', '2026-11-10T11:00:00.000Z', 3, 1, 300, 0); m8b = ass('m8', '2026-11-10T11:00:01.000Z', 3, 50, 300, 0); m8b['uuid'] = 'um8b'
    lw = lambda s: len(json.dumps({'content': s}, ensure_ascii=False))
    with tempfile.TemporaryDirectory() as rad:
        scrivi(rad, 'P', 's1' * 4 + '-a', '/x/ai_locale', [m1, m8a, m8b, ass('m2', '2026-11-21T12:00:00.000Z', 5, 50, 2000, 0),
                ass('m3', '2026-11-22T01:00:00.000Z', 99, 999, 99999, 999)])  # m3 dopo il taglio
        scrivi(rad, 'P', 's2' * 4 + '-b', '/x/ai_locale', [dict(m1, timestamp='2026-11-11T09:00:00.000Z'), ass('m4', '2026-11-11T09:05:00.000Z', 1, 10, 500, 0)])  # m1 (con il suo Write) copiato
        scrivi(rad, 'P', 's3' * 4 + '-c', '/x/utente', [ass('m5', '2026-11-12T09:00:00.000Z', 1, 1, 100, 0,
                [{'type': 'tool_use', 'id': 't1', 'name': 'Write', 'input': {'content': 'abc'}}, {'type': 'tool_use', 'id': 't2', 'name': 'Bash', 'input': {'command': 'ls ai_locale'}}])])
        scrivi(rad, 'P', 's4' * 4 + '-d', '/x/utente', [ass('m6', '2026-11-12T09:00:00.000Z', 7, 7, 7777, 7)])  # nessun marcatore
        scrivi(rad, 'P', 's5' * 4 + '-e', '/x/ai_locale', [ass('m7', '2026-11-09T09:00:00.000Z', 7, 7, 7777, 7)])  # prima della finestra
        k = dict(radice=rad, da='2026-11-10', al='2026-11-21', taglio='2026-11-21T23:59:59', quiet=True)
        c, out, n = conta(**k)  # A: con la dubbia s3, doppioni tolti, taglio
        assert n == 3 and (c['chiamate'], c['cache_read_input_tokens'], c['output_tokens'], c['input_tokens'], c['cache_creation_input_tokens']) == (5, 3900, 211, 20, 200), dict(c)
        assert c['output_prima_riga'] == 162, dict(c)  # bug (a): con la prima riga m8 varrebbe 1 invece di 50
        assert c['car_Write'] == lw('x' * 30) + lw('abc'), dict(c)  # bug (b): il Write copiato in s2 si conta una volta
        assert 'Chiamate 5,' in out and 'cache letta 3900,' in out, out  # coincide con quota.py
        assert re.search(r"Write': " + str(lw('x' * 30) + lw('abc')) + r'\b', out), out  # quota.py: testi di Write una volta
        assert re.search(r'\bm\s+chiamate\s+5\s+uscita\s+211\b', out), out  # quota.py: uscita al massimo
        c, out, n = conta(escludi=('s3s3',), **k)  # B: senza la dubbia
        assert n == 2 and (c['chiamate'], c['cache_read_input_tokens']) == (4, 3800), dict(c)
        c, out, n = conta(dedup=False, **k)  # senza doppioni: m1 contata due volte, e il suo Write due volte (comportamento di prima)
        assert (c['chiamate'], c['cache_read_input_tokens']) == (6, 4900), dict(c)
        assert c['car_Write'] == 2 * lw('x' * 30) + lw('abc') and 'chiamate' in riassunto(c, out), dict(c)
        k['taglio'] = '2026-11-30T23:59:59'  # senza taglio m3 entra
        c, out, n = conta(**k); assert c['cache_read_input_tokens'] == 3900 + 99999, dict(c)
    print('prova quota-finestra: ok (taglio, doppioni, dubbie, accordo con quota.py, output al massimo, Write ed Edit una volta)')


def main():
    p = argparse.ArgumentParser(description='Quota di Claude Code in una finestra, solo AI locale.')
    p.add_argument('--da', type=datetime.date.fromisoformat)
    p.add_argument('--a', type=datetime.date.fromisoformat)
    p.add_argument('--elenco', action='store_true', help='solo l\'elenco delle sessioni')
    p.add_argument('--tutte', action='store_true', help='nessun filtro di progetto')
    p.add_argument('--escludi', default='', help='prefissi di sessione da togliere, separati da virgola')
    p.add_argument('--senza-dedup', action='store_true', help='non toglie i doppioni fra sessioni riprese')
    p.add_argument('--radice', default=os.path.expanduser('~/.claude/projects'))
    p.add_argument('--prova', action='store_true')
    # corretto il 2026-11-30, dopo le prove: opzioni nuove --cpt (anche per quota.py) e --marcatori (al posto dei marcatori scritti qui)
    p.add_argument('--cpt', type=float, help='caratteri per token (3,2 di base), anche per quota.py')
    p.add_argument('--marcatori', help='marcatori di progetto separati da virgola, al posto di quelli scritti qui')
    a = p.parse_args()
    global CPT, MARCATORI_CWD, MARCATORI_STRUMENTI
    if a.cpt: CPT = a.cpt; os.environ['QUOTA_CPT'] = str(a.cpt)
    if a.marcatori: MARCATORI_CWD = MARCATORI_STRUMENTI = tuple(x for x in a.marcatori.split(',') if x)
    if a.prova: return prova() or 0
    if not (a.da and a.a): p.error('servono --da e --a')
    conta(a.radice, a.da.isoformat(), a.a.isoformat(), a.a.isoformat() + 'T23:59:59', tuple(x for x in a.escludi.split(',') if x),
          not a.senza_dedup, a.tutte, a.elenco)
    return 0


if __name__ == '__main__':
    sys.exit(main())
