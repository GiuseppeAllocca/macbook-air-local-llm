"""Figure dell'articolo, in italiano e in inglese (scritto da Claude il 2026-11-26).

Uso, dalla radice del repository (serve matplotlib):
    python3 -B articolo/figure.py <cartella di uscita>

I numeri sono scritti qui, presi dalle misure descritte nell'articolo; si cambiano solo qui.
Corretto il 2026-11-30, dopo le prove: nomi inglesi dei file uguali a quelli di figures/ e tolti i rimandi a file che non sono
nel repository (NUMERI.md, il diario della quota, il percorso della cartella di lavoro). Lo stesso giorno sono state
ridisegnate due figure: «Write and Edit», con le due misure della quota, e «Agents compared», con la cascata sul solo MoE.
"""
import sys, os
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

GRIGIO_BARRA = "#b8bcc4"; GRIGIO_PUNTO = "#6b7280"; BLU = "#2f6fde"; TESTO = "#222222"; TENUE = "#6b7280"
plt.rcParams.update({"font.family": "DejaVu Sans", "font.size": 12, "svg.hashsalt": "articolo"})

T = {
 "it": dict(
  f1="Quota di Claude.png", t1="Il 98% dei token è contesto che Claude rilegge",
  a1="contesto riletto dalla cache: 98%", b1="tutto il resto, compreso il testo scritto: 2%",
  f2="Gradini della cascata.png", t2="Ogni gradino della cascata aggiunge qualche compito", s2="compiti di sviluppo risolti",
  su="su", x2=["ciclo semplice", "+ stop ai giri a vuoto\n+ agente", "+ allarme\n+ 27B"],
  f3="Compiti mai visti.png", t3="Sui compiti mai visti il vantaggio si riduce",
  s3="compiti guadagnati meno persi rispetto alla versione di partenza, su 60",
  x3=["compiti di sviluppo", "prima verifica\n(mai visti)", "seconda verifica\n(mai visti)"],
  f4="Agenti a confronto.png", t4="Due approcci arrivano a 44: little-coder con il solo MoE,\nla mia cascata solo aggiungendo il 27B",
  b4="versione di partenza: 38", q4="Qwen Code\n(16 compiti interrotti\nda errori)", c4="cascata (mia)\n+ 27B", c41="cascata (mia),\nsolo MoE", la4="little-coder,\nprofilo dell'autore",
  lm4="little-coder,\nprofilo mio", x4="compiti risolti su 60, seconda verifica",
  f5="Write ed Edit.png", t5="In ogni variante, Write ed Edit valgono qualche per cento",
  g5=["23/11: 19 sessioni", "30/11: le 9 rimaste nei log"],
  s5="quota di Write ed Edit sul totale pesato",
  y5=["cache letta a peso 1 (estremo)", "cache letta a 0,1", "cache letta a 0,05 (Opus 5.5, Sonnet 5.5)", "cache letta a peso 0 (estremo)"], dec=","),
 "en": dict(
  f1="claude-usage.png", t1="98% of the tokens are context that Claude reads again",
  a1="context read again from the cache: 98%", b1="everything else, including the written text: 2%",
  f2="cascade-steps.png", t2="Each step of the cascade adds a few tasks", s2="development tasks solved",
  su="of", x2=["simple loop", "+ stop wasted loops\n+ agent", "+ alarm\n+ 27B"],
  f3="unseen-tasks.png", t3="On unseen tasks the advantage shrinks",
  s3="tasks gained minus tasks lost against the baseline, out of 60",
  x3=["development tasks", "first evaluation\n(unseen)", "second evaluation\n(unseen)"],
  f4="agents-compared.png", t4="Two approaches reach 44: little-coder on the MoE alone,\nmy cascade only with the 27B added",
  b4="baseline: 38", q4="Qwen Code\n(16 tasks stopped\nby errors)", c4="cascade (mine)\n+ 27B", c41="cascade (mine),\nMoE only", la4="little-coder,\nauthor's profile",
  lm4="little-coder,\nmy profile", x4="tasks solved out of 60, second evaluation",
  f5="write-and-edit.png", t5="In every variant, Write and Edit are a few percent of usage",
  g5=["Nov 23: 19 sessions", "Nov 30: the 9 left in the logs"],
  s5="share of Write and Edit in the weighted total",
  y5=["cache reads weighted 1 (extreme)", "cache reads at 0.1", "cache reads at 0.05 (Opus 5.5, Sonnet 5.5)", "cache reads weighted 0 (extreme)"], dec="."),
}

def pulisci(ax, sinistra=False):
    for s in ("top", "right", "left"):
        ax.spines[s].set_visible(False)
    ax.spines["bottom"].set_color("#b8bcc4")
    ax.set_yticks([])

def salva(fig, cart, nome):
    fig.savefig(os.path.join(cart, nome), dpi=200, metadata={"Software": None})
    plt.close(fig)

def f1(d, cart):
    fig, ax = plt.subplots(figsize=(7.8, 2.2))
    fig.subplots_adjust(left=0.01, right=0.99, top=0.78, bottom=0.05)
    ax.barh(0, 98.0, color=GRIGIO_BARRA, height=0.5)
    ax.barh(0, 2.0, left=98.0, color=BLU, height=0.5)
    ax.text(1.5, 0, d["a1"], va="center", color=TESTO, fontsize=13)
    ax.annotate(d["b1"], xy=(99, -0.27), xytext=(99.5, -0.75), ha="right", va="center", color=BLU, fontsize=12,
                arrowprops=dict(arrowstyle="-", color=BLU, lw=1))
    ax.set_xlim(0, 100); ax.set_ylim(-1, 0.5); ax.axis("off")
    fig.suptitle(d["t1"], x=0.01, ha="left", fontsize=15, fontweight="bold", color=TESTO)
    salva(fig, cart, d["f1"])

def f2(d, cart):
    fig, ax = plt.subplots(figsize=(7.8, 3.2))
    fig.subplots_adjust(left=0.03, right=0.97, top=0.80, bottom=0.2)
    xs, ys = [0, 1, 2], [45, 49, 53]
    ax.step(xs, ys, where="post", color="#b8bcc4", lw=2)
    for x, y, c in zip(xs, ys, [GRIGIO_PUNTO, GRIGIO_PUNTO, BLU]):
        ax.plot(x, y, "o", ms=11, color=c, zorder=3)
        ax.text(x, y + 1.3, f"{y} {d['su']} 60", ha="center", fontsize=14, fontweight="bold", color=TESTO)
    ax.set_xticks(xs); ax.set_xticklabels(d["x2"], fontsize=11.5)
    ax.tick_params(axis="x", length=0, pad=8)
    ax.set_xlim(-0.4, 2.4); ax.set_ylim(42, 57); pulisci(ax); ax.spines["bottom"].set_visible(False)
    ax.text(-0.35, 56.2, d["s2"], color=TENUE, fontsize=11.5)
    fig.suptitle(d["t2"], x=0.01, ha="left", fontsize=15, fontweight="bold", color=TESTO)
    salva(fig, cart, d["f2"])

def f3(d, cart):
    fig, ax = plt.subplots(figsize=(7.8, 3.3))
    fig.subplots_adjust(left=0.06, right=0.98, top=0.78, bottom=0.2)
    v = [8, 2, 6]; col = [GRIGIO_BARRA, BLU, BLU]
    ax.bar(range(3), v, color=col, width=0.55)
    for i, x in enumerate(v):
        ax.text(i, x + 0.2, f"+{x}", ha="center", fontsize=14, fontweight="bold", color=TESTO)
    ax.set_xticks(range(3)); ax.set_xticklabels(d["x3"], fontsize=11.5)
    ax.set_ylim(0, 10); pulisci(ax)
    ax.text(-0.45, 9.8, d["s3"], color=TENUE, fontsize=11.5)
    fig.suptitle(d["t3"], x=0.01, ha="left", fontsize=15, fontweight="bold", color=TESTO)
    salva(fig, cart, d["f3"])

def f4(d, cart):
    fig, ax = plt.subplots(figsize=(7.8, 3.4))
    fig.subplots_adjust(left=0.02, right=0.98, top=0.74, bottom=0.2)
    ax.axvline(38, color=GRIGIO_PUNTO, ls=(0, (2, 2)), lw=1.2, ymax=0.92)
    ax.text(38.25, 0.12, d["b4"], color=TENUE, fontsize=11.5, va="center")
    # corretto il 2026-11-30, dopo la revisione: il 44 della cascata include il 27B; aggiunto il 41 della cascata sul solo MoE
    punti = [(36, 1.5, GRIGIO_PUNTO, d["q4"], "sx"), (41, 1.5, GRIGIO_PUNTO, d["c41"], "su"), (44, 1.5, BLU, d["c4"], "dx"),
             (38, 0.6, GRIGIO_PUNTO, d["la4"], "dx"), (44, 0.6, BLU, d["lm4"], "dx")]
    for x, y, c, lab, lato in punti:
        ax.plot(x, y, "o", ms=11, color=c, zorder=3)
        if lato == "su":
            ax.text(x, y + 0.2, lab, ha="center", va="bottom", fontsize=11.5, color=TESTO)
        elif lato == "sx":
            ax.text(x - 0.35, y, lab, ha="right", va="center", fontsize=11.5, color=TESTO)
        else:
            ax.text(x + 0.35, y, lab, ha="left", va="center", fontsize=11.5, color=TESTO)
    ax.set_xlim(30.5, 48.5); ax.set_ylim(0, 2.35)
    ax.set_xticks([36, 38, 40, 42, 44]); ax.tick_params(axis="x", colors=TENUE)
    ax.set_xlabel(d["x4"], color=TENUE, fontsize=11.5); pulisci(ax)
    fig.suptitle(d["t4"], x=0.01, ha="left", fontsize=15, fontweight="bold", color=TESTO, linespacing=1.2)
    salva(fig, cart, d["f4"])

def f5(d, cart):
    # corretto il 2026-11-30, dopo la revisione: due campioni. 23/11: misura dell'articolo (19 sessioni, script di allora);
    # 30/11: le 9 sessioni ancora nei log, con gli script corretti (3,2 caratteri per token in tutti e due)
    v = [[2.8, 3.4, 3.7, 4.7], [3.23, 4.36, 4.91, 6.20]]
    col = [BLU, GRIGIO_BARRA]
    fig, ax = plt.subplots(figsize=(7.8, 4.2))
    fig.subplots_adjust(left=0.43, right=0.97, top=0.76, bottom=0.04)
    h = 0.36; ys = list(range(4))[::-1]
    for k in range(2):
        yy = [y + (h / 2 if k == 0 else -h / 2) for y in ys]
        ax.barh(yy, v[k], color=col[k], height=h * 0.92)
        for y, x in zip(yy, v[k]):
            ax.text(x + 0.06, y, (f"{x:.1f}%").replace(".", d["dec"]), va="center", ha="left", fontsize=11.5, fontweight="bold", color=TESTO)
    ax.set_yticks(ys); ax.set_yticklabels(d["y5"], fontsize=11)
    ax.tick_params(axis="y", length=0)
    ax.set_xlim(0, 7.2); ax.set_xticks([])
    for s in ("top", "right", "bottom", "left"): ax.spines[s].set_visible(False)
    fig.text(0.01, 0.855, d["s5"], color=TENUE, fontsize=11.5)
    for k in range(2):
        fig.patches.append(plt.Rectangle((0.43 + k * 0.25, 0.80), 0.018, 0.025, transform=fig.transFigure, color=col[k]))
        fig.text(0.453 + k * 0.25, 0.812, d["g5"][k], color=TESTO, fontsize=10.5, va="center")
    fig.suptitle(d["t5"], x=0.01, ha="left", fontsize=15, fontweight="bold", color=TESTO)
    salva(fig, cart, d["f5"])

if __name__ == "__main__":
    cart = sys.argv[1] if len(sys.argv) > 1 else "."
    for lingua in ("it", "en"):
        d = T[lingua]
        f1(d, cart); f2(d, cart); f3(d, cart); f4(d, cart); f5(d, cart)
        print(lingua, "ok")
