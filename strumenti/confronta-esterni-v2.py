#!/usr/bin/env python3
# Confronto di una passata esterna (Qwen Code, little-coder) con la base del secondo lotto, sui 60 compiti: risolti, guadagnati e persi con i nomi,
# McNemar esatto, secondi a compito, errori API per passata. Per un compito in più cartelle vale l'ultima della lista (la ripresa).
# uso: python3 strumenti/confronta-esterni-v2.py <base1,base2,...> <passata1,passata2,...> [uscita-banco-unito.txt]
import re, sys, os
from math import comb
def leggi(cartelle):
    d = {}
    for c in cartelle.split(','):
        for l in open(os.path.join(c, 'banco.txt')):
            m = re.match(r'^(\d+-\S+) (OK|NO) (\d+) (\d+)', l)
            if m: d[m.group(1)] = (m.group(2) == 'OK', int(m.group(4)), l.rstrip())
    return d
base, q = leggi(sys.argv[1]), leggi(sys.argv[2])
g = sorted(k for k in base if q.get(k, (0,))[0] and not base[k][0]); p = sorted(k for k in base if base[k][0] and not q.get(k, (0,))[0])
n = len(g) + len(p); pv = min(1, 2 * sum(comb(n, i) for i in range(min(len(g), len(p)) + 1)) / 2**n) if n else 1.0
print(f"base {sum(v[0] for v in base.values())}/{len(base)}; passata {sum(v[0] for v in q.values())}/{len(q)} (TS {sum(v[0] for k, v in q.items() if k.endswith('.ts'))}/{sum(k.endswith('.ts') for k in q)}, Python {sum(v[0] for k, v in q.items() if k.endswith('.py'))}/{sum(k.endswith('.py') for k in q)})")
print(f"guadagnati {len(g)}: {' '.join(g)}"); print(f"persi {len(p)}: {' '.join(p)}"); print(f"McNemar esatto p = {pv:.3f}")
print(f"secondi a compito: base {sum(v[1] for v in base.values())/len(base):.0f}, passata {sum(v[1] for v in q.values())/len(q):.0f}")
for c in sys.argv[2].split(','):
    dirs = [x for x in os.listdir(c) if re.match(r'^\d+-', x)]
    err = [x for x in dirs if os.path.exists(f'{c}/{x}/qwen-uscita.txt') and 'API Error' in open(f'{c}/{x}/qwen-uscita.txt', errors='replace').read()]
    ok = {l.split()[0] for l in open(f'{c}/banco.txt') if re.match(r'^\d+-\S+ OK ', l)}
    print(f"{c}: {len(err)} cartelle con «API Error» su {len(dirs)}; di cui OK al banco: {sum(e in ok for e in err)}")
if len(sys.argv) > 3: open(sys.argv[3], 'w').write('\n'.join(q[k][2] for k in sorted(q)) + '\n')
