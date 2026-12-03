#!/usr/bin/env python3
# McNemar esatto bilaterale con correzione di Holm (2026-11-23, Claude). Solo lettura dei banco.txt.
#
# FAMIGLIA DEI CONFRONTI (scritta prima di calcolare): tutti i confronti con la base sui 60 compiti di verifica
# del secondo lotto (v2), cioè le sette righe della tabella di diario/RESOCONTO-2026-11-21.md:
#   1. strato 0 / leggero (le due passate hanno lo stesso esito, +1 -0: contano come un confronto; prova di sensibilità
#      con il leggero come ottavo confronto)  2. casa  3. cascata senza 27B  4. cascata con 27B (nostra)
#   5. Qwen Code  6. little-coder profilo nostro  7. little-coder profilo suo.
# La variante 2 dell'agente (sviluppo, 40 compiti, O contro C) NON è un confronto con la base: fuori famiglia.
# Il p grezzo è quello bilaterale esatto: p = min(1, 2 * somma_{i<=min(b,c)} C(n,i) / 2^n), n = b + c coppie discordanti.
# Holm: p ordinati in modo crescente, p_corr(i) = max_{j<=i} min(1, (m - j + 1) * p(j)), m = numero dei confronti.
# Uso, dalla radice del repository:  python3 -I strumenti/mcnemar-holm.py [--prova]
import os, re, sys
from math import comb

M = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'misure')
BASE = ['1119-0000-v2-base-ts', '1119-0031-v2-base-py', '1120-0238-v2-base-py-ripresa']  # per un compito doppio vale l'ultima
FAMIGLIA = [  # nome, cartelle, (guadagnati, persi) dalla tabella del resoconto
    ('strato 0 / leggero', ['1119-0750-v2-cascata-strato0'], (1, 0)),
    ('casa', ['1119-0750-v2-cascata-casa'], (3, 1)),
    ('cascata senza 27B', ['1119-0750-v2-cascata-finale-senza27b-lettura'], (4, 1)),
    ('cascata con 27B (nostra)', ['1119-0750-v2-cascata-finale'], (7, 1)),
    ('Qwen Code', ['1120-0241-v2-qwen', '1120-0534-v2-qwen-ripresa'], (4, 6)),
    ('little-coder, profilo nostro', ['1120-0721-v2-lc-nostro', '1120-2202-v2-lc-nostro-ripresa', '1120-2218-v2-lc-nostro-ripresa2', '1121-0114-v2-lc-nostro-ripresa3'], (9, 3)),
    ('little-coder, profilo suo', ['1121-0445-v2-lc-suo'], (5, 5)),
]
LEGGERO = ('leggero (solo sensibilità)', ['1119-0750-v2-cascata-leggero'], (1, 0))


def mcnemar(g, p):
    n = g + p
    return 1.0 if n == 0 else min(1.0, 2 * sum(comb(n, i) for i in range(min(g, p) + 1)) / 2**n)


def holm(ps):
    m = len(ps); ordine = sorted(range(m), key=lambda i: ps[i]); out = [0.0] * m; corr = 0.0
    for r, i in enumerate(ordine):
        corr = max(corr, min(1.0, (m - r) * ps[i])); out[i] = corr
    return out


def leggi(cartelle):
    d = {}
    for c in cartelle:
        for l in open(os.path.join(M, c, 'banco.txt')):
            m = re.match(r'^(\d+-\S+) (OK|NO) ', l)
            if m: d[m.group(1)] = m.group(2) == 'OK'
    return d


def coppie(cartelle, base):
    q = leggi(cartelle)
    return sum(1 for k in base if q.get(k) and not base[k]), sum(1 for k in base if base[k] and not q.get(k)), len(q), sum(q.values())


def prova():
    for g, p, atteso in ((7, 1, 0.070), (9, 3, 0.146), (5, 5, 1.000), (4, 6, 0.754)):
        assert round(mcnemar(g, p), 3) == atteso, (g, p, mcnemar(g, p))
    assert mcnemar(0, 0) == 1.0
    # Holm su un caso a mano: p = 0.01, 0.04, 0.03, m = 3 -> ordinati 0.01 (x3 = 0.03), 0.03 (x2 = 0.06), 0.04 (x1 = 0.04 -> max 0.06)
    assert [round(x, 3) for x in holm([0.01, 0.04, 0.03])] == [0.03, 0.06, 0.06]
    assert holm([0.5]) == [0.5] and holm([0.9, 0.9]) == [1.0, 1.0]
    print('prova mcnemar-holm: ok')


def main():
    if '--prova' in sys.argv: return prova()
    prova()
    base = leggi(BASE); assert len(base) == 60, len(base)
    print(f'base: {sum(base.values())}/60 (cartelle {", ".join(BASE)})\n')
    for famiglia in (FAMIGLIA, FAMIGLIA + [LEGGERO]):
        righe = []
        for nome, cart, atteso in famiglia:
            g, p, n, ok = coppie(cart, base)
            assert n == 60, (nome, n)
            assert (g, p) == atteso, f'{nome}: dai file +{g} -{p}, nella tabella del resoconto +{atteso[0]} -{atteso[1]}'
            righe.append((nome, ok, g, p, mcnemar(g, p)))
        pc = holm([r[4] for r in righe])
        print(f'Famiglia di {len(famiglia)} confronti' + (' (con il leggero come ottavo)' if len(famiglia) > 7 else '') + ':')
        print('| Confronto con la base | Risolti | Guadagnati | Persi | p grezzo | p con Holm |'); print('|---|---|---|---|---|---|')
        for r, c in zip(righe, pc): print(f'| {r[0]} | {r[1]}/60 | {r[2]} | {r[3]} | {r[4]:.3f} | {c:.3f} |')
        print()
    print('Le coppie discordanti dai file coincidono con la tabella di RESOCONTO-2026-11-21.md in tutte le righe.')


if __name__ == '__main__':
    main()
