# Can a local model on a 24 GB MacBook Air take work off Claude Code?

Code and commands behind my 12-day test of a local model on a 24 GB MacBook Air, used alongside Claude Code.

**Status:** a finished personal experiment, not maintained.

This repository goes with my article with the same title, [published on Medium](https://medium.com/@giuseppe.allo04/can-a-local-model-on-a-24-gb-macbook-air-take-work-off-claude-code-07ac40fd297a). From November 10 to 21, 2026, I tested whether an open-source model running on a fanless M5 MacBook Air with 24 GB of memory could take work off Claude Code, and I measured where my Claude Code usage really goes.

## Contents

- [Results](#results)
- [What is in this repository](#what-is-in-this-repository)
- [What is not here](#what-is-not-here)
- [Requirements](#requirements)
- [About the sandbox](#about-the-sandbox)
- [If you have the same Mac as me](#if-you-have-the-same-mac-as-me)
- [Technical details](#technical-details)
- [Where the numbers come from](#where-the-numbers-come-from)
- [Limits](#limits)
- [Changes after the runs](#changes-after-the-runs)
- [Contributing](#contributing)
- [How this was made](#how-this-was-made)
- [License](#license)

## Results

**Usage.** In the 19 sessions of this project that I measured on November 23, 98% of all the tokens were context that Claude reads again from the cache at every call. The text written with the `Write` and `Edit` tools, the part a local model could write instead, was worth between 2.8% and 4.7% of usage in the four variants of the calculation I tried. Those logs have since been partly cleaned up, so that measurement can no longer be rerun; on the 9 sessions still in the logs on November 30, measured with the corrected scripts, cache reads are 97.4% of the tokens and `Write` and `Edit` between 3.2% and 6.2% (up to 7.1% if a token is counted as 2.8 characters instead of 3.2). Either way, it is a few percent. The higher values of November 30 come from the smaller sample: the corrections to the scripts change the share by less than 0.1 points.

![Tokens of the 19 project sessions: almost all of them are context read again from the cache](figures/claude-usage.png)

![Share of Write and Edit in the four variants of the calculation, in the measurement of November 23 and on the 9 sessions left on November 30](figures/write-and-edit.png)

**Speed.** The MoE model, Qwen3.6-35B-A3B, runs at about 50 tokens per second with its MTP head; the dense Qwen3.8-27B reaches about 12 with MTP and about 16 with DFlash2.

**Reliability.** The baseline is a simple loop: the model writes the file, the visible tests run and, if they fail, the model gets the error and tries again. My harness is a cascade of extra checks around the same model. Tasks solved out of 60:

| Tasks | Baseline | My cascade, with the 27B |
|---|---|---|
| Development tasks, used to tune the harness | 45 | 53 |
| First evaluation, unseen tasks | 42 | 44 |
| Second evaluation, unseen tasks | 38 | 44 |

On the development tasks the cascade solves eight more tasks, but these are the tasks I used to build it, so they do not count as evidence. On unseen tasks the gain is two and six tasks, and with 60 tasks neither difference can be told apart from chance. The 44 of the cascade needs the 27B as a second opinion: on the MoE alone the cascade solved 41 in the second evaluation, while little-coder with my profile, also on the MoE alone, solved 44.

![Second evaluation: tasks solved out of 60. All runs use the MoE on the same server, except the cascade with the 27B, which adds a second opinion from the dense 27B model](figures/agents-compared.png)

**Time.** The full cascade is six to eight times slower than the baseline.

## What is in this repository

The file and folder names, the comments in the code, my prompts, the names of the tools given to the model and the 240 tasks are in Italian, because the project was born in Italian; the table below explains every file. The layout is the same as in my working folder, so the relative paths in the scripts still work.

| File | What it does |
|---|---|
| `strumenti/prova.sh` | Starts `llama-server`, runs a test and shuts the server down. It holds the watchdog: a memory cap checked once the server has loaded the model and before anything is generated, first on the memory predicted by `llama-server` and then on the real one, and a shutdown when macOS reports sustained memory pressure (three checks in a row at the warning level, about nine seconds, or one at the critical level) or swap grows by more than 1 GB. |
| `strumenti/banco/gira.mjs` | The benchmark runner: asks the model for the code, runs the tests and, if they fail, tries again with the test output. With `HARNESS=<file>` it lets a harness solve each task and then judges once on all the tests. |
| `strumenti/banco/prova.mjs` | The judge shared by the runner and the harness: writes solution and tests in a folder and runs them in a sandbox. |
| `strumenti/banco/gira_py.py`, `strumenti/banco/chiuso.sb` | The Python test runner and the macOS sandbox profile (`sandbox-exec`) for the tests. |
| `strumenti/prova-collegamenti.sh` | Attacks with symbolic links against the sandbox of the judge and of the adapters; fails if one of them succeeds. |
| `strumenti/harness/cascata2.mjs` | The full cascade on the MoE: step 0, an extra check with tests written by the model, a retry, the agent. The 27B runs as a second opinion in a separate run. |
| `strumenti/harness/pulita.mjs`, `agente2.mjs` | Step 0, the loop that stops repeated attempts and truncated answers; `agente2.mjs` provides a helper it uses and contains parts adapted from Qwen Code (Apache-2.0, see `THIRD_PARTY_NOTICES.md`). |
| `strumenti/harness/candidati.mjs` | The baseline: the model writes the file, the visible tests run, and on failure the model gets the error and tries again. |
| `strumenti/harness/segnali.mjs` | The extra checks: tests written by the model from the task description and the visible tests, without seeing the solution. |
| `strumenti/harness/scelta.mjs` | The cautious rule that decides whether a new solution replaces the old one. |
| `strumenti/harness/agente.mjs`, `agente.sb` | The agent that can open the file, edit it and run the visible tests, and its sandbox profile. |
| `strumenti/harness/leggero.mjs`, `esito-finale.mjs` | Rebuild the light profile and the final result of the cascade from the files of a run. |
| `strumenti/harness/qwen-code.mjs`, `little-coder.mjs` | Adapters that run Qwen Code and little-coder on the same tasks, the same model and the same server. |
| `strumenti/sceglie-27b.sh` | Chooses between DFlash2 and MTP for the 27B with a rule fixed before the tests. |
| `strumenti/previsione-27b.sh`, `se-previsione.sh` | Read the predicted memory of the 27B with DFlash2 without generating, and start a command only if the last prediction is under the cap. They need the patched build of `llama.cpp`. |
| `strumenti/confronta.mjs` | Paired comparison of two runs: tasks that change result, exact McNemar p, time ratio. |
| `strumenti/confronta-esterni-v2.py` | The same comparison for the runs of Qwen Code and little-coder, with the API errors per run. |
| `strumenti/mcnemar-holm.py` | Exact McNemar tests with the Holm correction over the seven comparisons of the second evaluation. |
| `strumenti/tempi-senza-sonno.mjs`, `sonni.mjs` | Time of each profile with the periods in which the Mac was asleep removed. |
| `strumenti/leggi-gradini.mjs`, `leggi-variante.mjs` | Read the steps of the cascade and the agent variant against the criteria written before the runs. |
| `strumenti/confronta-velocita.mjs`, `scambi.mjs`, `motivi-27b.mjs`, `unione-v27b.mjs`, `unione-d27.sh`, `idee-sorgenti.mjs` | Smaller scripts behind single numbers: speed comparison, swapped results, why the 27B solutions were not taken, merging of runs split in parts, ideas taken from other harnesses measured on my logs. |
| `strumenti/quota-finestra.py`, `quota.py` | Count the tokens of Claude Code from the logs in `~/.claude/projects`, read only. |
| `strumenti/delega.mjs` | My only bridge between Claude Code and the local model: sends a task, runs a check, tries up to three times and answers OK or NO. |
| `strumenti/elenco-variante-1118/LETTURA-v2.md`, `CRITERIO-variante2.md` | The rules for reading the second evaluation and the agent variant, written before the runs. They are in Italian and unchanged. |
| `articolo/figure.py`, `figures/` | The script that draws the figures of the article (the numbers are written in it) and the figures in English. |
| `esempi/` | Two example tasks in the format of the benchmark, one in TypeScript and one in Python, written for this repository; they are not among the 240 tasks. |
| `package.json`, `requirements.txt`, `LICENSES/`, `THIRD_PARTY_NOTICES.md` | Versions used, and the license of the parts adapted from Qwen Code. |

Many scripts have a self-test that needs no model. For example:

```bash
$ node strumenti/confronta.mjs --prova
prova senza modello: OK
$ python3 -I strumenti/mcnemar-holm.py --prova
prova mcnemar-holm: ok
```

Two self-tests need my unpublished data and fail on a clone: `strumenti/harness/leggero.mjs` and `strumenti/leggi-gradini.mjs`. `COMPITI=esempi node strumenti/banco/gira.mjs --riferimento` checks the two example tasks.

## What is not here

- **The tasks and their tests.** The 240 tasks written with Codex, with their visible and hidden tests and their wrong solutions, are not published, and neither are the results task by task.
- **The raw measurements.** The scripts that produce the numbers read the folders of the runs, which stay on my Mac. You can read how every number was computed, but you cannot recompute my numbers from this repository.
- **The patch to `llama.cpp`.** The 27B with DFlash2 ran on a version built from source with a fix to the memory estimate of the draft (see below), which is not included; without it, `previsione-27b.sh`, `se-previsione.sh` and the DFlash2 branch of `sceglie-27b.sh` do not work as in my runs.
- **The history of my working folder**, which contained personal information. In the code the path of my personal notes is renamed to `~/Desktop/private-notes`, and the folders outside the project that the sandbox denied are now a parameter; the other changes made after the runs are listed in [Changes after the runs](#changes-after-the-runs).
- **Some scripts of my working folder** that the comments mention, such as the separate tests `prova-cascata2.mjs`, `prova-pulita.mjs`, `prova-segnali.mjs` and `prova-esito-finale.mjs`.

What you can do is read the code, run the self-tests, and run the benchmark and the harness on tasks of your own. A task is a Markdown file whose name starts with a number (`001-name.md`, three digits work with every script), in the folder given with `COMPITI=`. It has three parts, separated by two lines that start exactly with `--- test` and `--- riferimento`: the text for the model, the test file, and a reference solution that is never shown to the model. The tests are in TypeScript, with `node:test` and importing from `./soluzione.ts`, or in Python, with a single `unittest.TestCase` that imports from `soluzione` and whose `def test_` methods are indented by four spaces; a task is Python when its test file has a line starting with `import unittest` or `from soluzione import`. The first, third, fifth… tests are shown to the model; the others stay hidden until the final judgement. TypeScript runs with Node's type stripping, so `enum` and `namespace` cannot be used. The two files in `esempi/` show the format.

## Requirements

- A Mac with Apple silicon and 24 GB of unified memory; mine is an M5 MacBook Air. The sandbox profiles use `sandbox-exec`, so the benchmark and the agent run only on macOS. My Mac runs macOS 27.2.1 today.
- `llama.cpp` release `b12110` for the MoE with MTP; the 27B with DFlash2 needs the patched build, which is not included.
- Node.js 26.12.0, the only version I tested; the TypeScript tests use its built-in type stripping.
- Python 3.12 for the tests of the Python tasks, because my prompts tell the model to write for Python 3.12. The judge uses `strumenti/python/bin/python` if it exists (in my runs, a virtual environment with Python 3.12.16, installed with uv 0.13.6, in my folder a link to a folder outside the project), otherwise `python3` from the `PATH`. The `python3` of macOS is 3.9.6: with it, solutions that are valid for 3.12 can fail. The analysis scripts run with it.
- `jq`, used by `prova.sh`; the one that comes with macOS (1.7.1) works.
- matplotlib 3.10.9, only for `articolo/figure.py`; with this version the script redraws the figures in `figures/` with the same data and layout; the bytes of the PNG files depend on the versions of Python and Pillow.
- Qwen Code 0.26.4 and little-coder 1.20.0, only to rerun their comparison, in `strumenti/agente/qwen-code/` and `strumenti/agente/little-coder/`.

## About the sandbox

The code written by the model runs on your Mac, so I limited what it can do. The Python tests, my agent and the Qwen Code and little-coder adapters run inside a macOS sandbox (`sandbox-exec`, with the profiles in this repository), and the TypeScript tests run with Node's permission model (`node --permission`). This is what I used in my runs, and a scan of the 30,490 files they saved found no code written by the model that created links, opened apps or sent signals. The sandbox is meant to stop a model's mistakes, not a model that tries on purpose to get around it. External reviews by Gemini, another AI, found ways to do that, and there are probably others. It does not protect the score either, and Apple marks `sandbox-exec` as deprecated. I give no guarantee, so if you run this code with a model, especially one you do not know, use a separate macOS user or a virtual machine.

## If you have the same Mac as me

I would start with the MoE with the MTP head, which runs at about 50 tokens per second, and keep the 27B for long and heavy tasks, to run at night when the Mac is not in use. Do not expect to save much Claude usage if, as in my case, most of it goes into context read again; a local model can still help with simple tasks that are easy to check, such as a translation or a function with its tests, and when the data must not leave the Mac.

### Files to download

| File | Size | Source |
|---|---|---|
| `Qwen3.6-35B-A3B-UD-IQ3_XXS.gguf`, the MoE | 13.2 GB | [unsloth/Qwen3.6-35B-A3B-GGUF](https://huggingface.co/unsloth/Qwen3.6-35B-A3B-GGUF) |
| `mtp-Qwen3.6-35B-A3B-Q4_0.gguf`, the MTP head of the MoE | 1.06 GB | [ggml-org/Qwen3.6-35B-A3B-GGUF](https://huggingface.co/ggml-org/Qwen3.6-35B-A3B-GGUF) |
| `Qwen3.8-27B-UD-Q3_K_XL.gguf`, the dense model (its MTP head is inside the file) | 13.1 GB | [unsloth/Qwen3.8-27B-GGUF](https://huggingface.co/unsloth/Qwen3.8-27B-GGUF) |
| DFlash2 draft for the 27B, Q4_K_M (saved as `dflash2-Qwen3.8-27B-Q4_K_M.gguf`) | 1.14 GB | [z-lab/Qwen3.8-27B-DFlash2-GGUF](https://huggingface.co/z-lab/Qwen3.8-27B-DFlash2-GGUF) |

The scripts expect the models in `modelli/` and the engine in `motore/`; in my folder both are links to a folder outside the project.

### The server

I used `llama.cpp` release `b12110`. This is the command for the MoE with the MTP head, as `prova.sh` builds it for the evaluations:

```bash
llama-server -m modelli/Qwen3.6-35B-A3B-UD-IQ3_XXS.gguf \
  -md modelli/mtp-Qwen3.6-35B-A3B-Q4_0.gguf --spec-type draft-mtp \
  --host 127.0.0.1 --port 8080 --ctx-size 32768 -ngl 99 --flash-attn on \
  --cache-type-k q8_0 --cache-type-v q8_0 --jinja --parallel 1 \
  --reasoning-budget 1000 --cache-ram 0 --ctx-checkpoints 4
```

- `--host 127.0.0.1` keeps the server reachable only from the Mac itself.
- `--cache-type-k q8_0 --cache-type-v q8_0` stores the attention cache (the KV cache) at 8 bits instead of 16, which roughly halves it. Both models are hybrids in which only some layers use attention; the state of the other layers is not affected by these options.
- `--cache-ram 0 --ctx-checkpoints 4` limit the caches that `llama-server` uses to reuse prompts it has already read; by default they can reach 8 GB, and they were the most insidious cause of memory pressure.
- `--reasoning-budget 1000` caps the tokens the model can spend reasoning before it answers.

For the 27B with DFlash2 the evaluation used `--ctx-size 16384` and `-m modelli/Qwen3.8-27B-UD-Q3_K_XL.gguf -md modelli/dflash2-Qwen3.8-27B-Q4_K_M.gguf --spec-type draft-dflash --spec-draft-n-max 7 -ub 64`, on the patched build. Without the patch, the memory estimate of the official build leaves the draft out (see below).

### The commands of the evaluations

The cascade on the second evaluation, from the root of the repository. In my runs a night queue, not included, set `B` and `MTP` and exported the variables of the third line; here they are written out:

```bash
B=motore/b12110/llama-b12110/llama-server
MTP=(-md modelli/mtp-Qwen3.6-35B-A3B-Q4_0.gguf --spec-type draft-mtp)
export MODELLO=modelli/Qwen3.6-35B-A3B-UD-IQ3_XXS.gguf BANCO=1 RAGIONA_DAL=2 BUDGET=1000 SEME=1
CONTROLLO=test COMPITI=<tasks folder> ELENCO=<file of task names> PRIMO_FREDDO=1 \
  HARNESS=strumenti/harness/cascata2.mjs CASCATA_AGENTE=./agente.mjs AGENTE_GREEDY=1 \
  TETTO=14500 ./strumenti/prova.sh v2-cascata "$B" 32768 0 --reasoning-budget 1000 "${MTP[@]}"
```

`MTP` is an array, so that the command works both in zsh, the default shell on macOS, and in bash. The MTP depth of 3 is the default of `--spec-draft-n-max` in build b12110, so the command does not set it. `BANCO=1` makes `prova.sh` run the benchmark; `BUDGET=1000` adds the reasoning budget to the 6,000 tokens allowed for the answer instead of taking it from them; `RAGIONA_DAL=2` turns reasoning on from the second attempt; `TETTO` is the memory cap in MiB; `ELENCO` is optional, a file with one task name per line, without `.md`, and without it all the tasks in `COMPITI` run. With the same exported variables, the baseline uses `HARNESS=strumenti/harness/candidati.mjs CANDIDATI=1 PRIMO_GREEDY=1`; little-coder and Qwen Code use `HARNESS=strumenti/harness/little-coder.mjs` and `strumenti/harness/qwen-code.mjs`, and little-coder with my profile also `LC_PACCHETTO=little-coder-nostro`, a copy of the package with my profile. The adapters deny folders outside the project given as absolute paths separated by `:` in `CARTELLE_NEGATE`. The usage count and the statistics:

```bash
python3 -I strumenti/quota-finestra.py --da 2026-11-10 --a 2026-11-21 --escludi <id1>,<id2>
python3 -I strumenti/mcnemar-holm.py
```

The first works only on your own Claude Code logs, and only until they are cleaned up: `--escludi` takes the first eight characters of the sessions to leave out, `--marcatori` the words that mark a session as part of the project, `--cpt` the characters per token (3.2 by default). The second needs the folders of the runs.

## Technical details

### Memory and context

The 24 GB are shared between the model and the rest of the Mac, so memory is the real limit. The default cap of my scripts is 13,640 MiB of predicted GPU memory; I raised it one step at a time up to 14,500 MiB for the MoE and 15,300 MiB for the 27B in the runs on the harness and in the evaluations; `sceglie-27b.sh` keeps the earlier step of 15,000 MiB for DFlash2, set on November 15. With the MoE loaded, at 32,768 tokens of context and with the MTP head, the predicted memory was 13,901 MiB and the real one 13,923. With the MoE loaded I can use the Mac for light tasks; during the day the watchdog almost always shut down the 27B, so I measured it at night.

I also tested long context. With a 64,000-token window and a text of about 50,000 tokens in which I had hidden five facts, each present only once, the MoE found all five; the first question took 103 seconds, because the whole document had to be processed, and each of the other four about two seconds, because the text was already in the cache. Finding a fact is easier than understanding a document: in a test closer to real work, where the model had to find 15 facts fixed in advance in a section of the project's technical diary, it found 10 when it answered all the questions in a single request, which took about seven minutes, and 4 when it answered one question at a time with at most five quotes each, in under a minute.

### How the memory estimate behaves

Before loading a model, `llama-server` estimates how much memory it will use, and my watchdog reads this estimate from the log, once the server is up, to stop a configuration that does not fit before anything is generated. I compared it with the memory really used and found two things.

The macOS tool `footprint` showed only 661 MiB with the MoE loaded, so it does not count the weights; my hypothesis, not verified, is that they sit in wired pages, memory that macOS cannot move to the disk. Measuring how much the wired pages grow, with `vm_stat`, I found 12,757 MiB against the 12,764 estimated. This is a single measurement taken by hand, without a measurement file, so it cannot be redone from my data.

With the DFlash draft on the MoE, the estimate said 12,953 MiB, but 14,747 were needed (14,706 in a first measurement the day before), 1,794 MiB more, enough to put the Mac under memory pressure. The draft model can only be created on top of the main model, which does not exist yet while the estimate is computed: the log says so (`dflash requires ctx_other to be set`, then `fitting without it`), but the total that my script reads leaves the draft out. I changed a local copy of `llama.cpp` so that, during the estimate, it prepares an empty version of the main model, which uses no memory but is enough to measure the draft on top of it; with this change the estimate rises to 14,215 MiB, enough for the watchdog to stop before generating anything. Adding the part that samples the proposed tokens, which runs on the GPU, gives about 14,708 MiB, 0.3% below the real value; I obtained this last number by adding the parts, not from a single test. The 27B with DFlash2 ran on this same patched build. On November 30 I found a pull request in `llama.cpp`, still a draft on December 1, [#30442](https://github.com/ggml-org/llama.cpp/pull/30442), that adds the draft model to the estimate of `llama-fit-params`; it does not mention DFlash, and I have not tested it.

### The numbers of the two evaluations

On the development tasks, out of 60: baseline 45; step 0 47; light version 49 (rebuilt from the files of the runs, without a run of its own); cascade without the 27B 52; cascade with the 27B 53.

Second evaluation, 60 unseen tasks (30 in TypeScript and 30 in Python), baseline 38 out of 60 with 89 seconds per task. Comparisons with the baseline, with the exact p before and after the Holm correction over seven comparisons (the family was fixed before the calculation, but with the results already known):

| Version | Solved | Gained / lost | p | p with Holm |
|---|---|---|---|---|
| Step 0 and light version (same result) | 39 | +1 / −0 | 1.000 | 1.000 |
| Without the agent | 40 | +3 / −1 | 0.625 | 1.000 |
| Cascade without the 27B | 41 | +4 / −1 | 0.375 | 1.000 |
| Cascade with the 27B | 44 | +7 / −1 | 0.070 | 0.492 |
| Qwen Code | 36 | +4 / −6 | 0.754 | 1.000 |
| little-coder, my profile | 44 | +9 / −3 | 0.146 | 0.876 |
| little-coder, its author's profile | 38 | +5 / −5 | 1.000 | 1.000 |

In the two runs of Qwen Code, 16 of the 60 tasks counted ended with an API error, all unsolved and not rerun.

First evaluation, 60 unseen tasks, baseline 42 out of 60: step 0 42; light version 43 (+1 −0); without the agent 42 (+2 −2); cascade without the 27B 43 (+4 −3); cascade with the 27B 44 (+5 −3), with a raw p of 0.727.

My profile for little-coder sets temperature 0, a reasoning budget of 1,000 tokens and a maximum of 6,000 tokens per answer, the base values of my harness (the cascade also adds the reasoning budget to the 6,000 tokens, turns reasoning on from the second attempt and samples at temperature 0.6 when a request repeats); the profile of its author uses temperature 0.3 and a reasoning budget of 4,096. In all runs the server capped reasoning at 1,000 tokens (`--reasoning-budget 1000`), for every harness.

### Paths I tried and dropped

- **Qwen Code as my harness.** On my first benchmark of 36 tasks it solved 22 against 24 for a simple loop, was about three times slower and failed easy tasks because of format errors. At every step it sends about 18,700 tokens of instructions, more than half of my 32,768 tokens of context.
- **Two requests at once** (`--parallel 2`): 1.3 times the throughput, less than MTP, with half the context per request.
- **The Neural Accelerators** of the M5 doubled the speed of reading the prompt, with no visible difference in generation.
- **A variant of the agent proposed by Codex**, with the task in the first message: 31 out of 40 against 32, and 1.87 times the time. A second variant, with a reading turn filled in advance, solved 35 out of 40 against 32 with 8% less time, but the same agent took very different times on different days, so I read it as probable noise and did not adopt it.
- **The 27B as the main executor**: with the same MTP setting the MoE is four to five times faster, and the 27B alone solved 41 of the 45 development tasks that the MoE solved. I kept the 27B as a second opinion at the end of the cascade.

## Where the numbers come from

| Number in the article | Script |
|---|---|
| Usage: share of cache reads and of `Write` and `Edit` | `strumenti/quota-finestra.py`, `strumenti/quota.py` |
| Tasks solved, gained and lost, p values | `strumenti/confronta.mjs`, `strumenti/leggi-gradini.mjs` |
| p values with the Holm correction | `strumenti/mcnemar-holm.py` |
| Qwen Code and little-coder, API errors | `strumenti/confronta-esterni-v2.py` |
| Time ratios (six to eight times) | `strumenti/tempi-senza-sonno.mjs` |
| Agent variants | `strumenti/leggi-variante.mjs` |
| Choice between DFlash2 and MTP | `strumenti/sceglie-27b.sh` |
| Figures | `articolo/figure.py` |

## Limits

The article lists them in full; in short: with 60 tasks only large differences can be seen; each configuration was run only once, and times change a lot from one day to the next; the tasks were written with Codex and checked only by the project's own validation, without comparison with a public benchmark; prompts and tasks are in Italian, which may change the results of a model; and in the first evaluation the sandbox was less locked down than in the later runs.

The support scripts also have limits, found by Gemini in an external review on December 1 and checked by me, that I have not fixed because the experiment is concluded: `delega.mjs` runs the verification command outside the sandbox, and when the answer is NO the output file keeps the last attempt; `quota-finestra.py` needs an absolute path for `--radice`; `sceglie-27b.sh` expects the benchmark variables of the cascade command (`BANCO=1` and the others) to be exported by whoever launches it, as my night queue did.

## Changes after the runs

The numbers in the article come from the code as it was during the runs (November 14–23, 2026, runs and usage measurement). Cleaning the repository on November 30 changed the following; changes to code behaviour are marked near the changed code with a comment «corretto il 2026-11-30, dopo le prove» (one comment can cover several lines of the same fix); comment-only edits, the inside of the self-tests, new files and file permissions are not marked one by one.

- **Claude usage scripts** (`quota-finestra.py`, `quota.py`): (1) `quota-finestra.py` now finds `quota.py` in the same folder; (2) the output tokens of a call are the maximum over its log lines, not the first line; (3) the text passed to `Write` and `Edit` is counted once per `tool_use.id` across all session files, so resumed sessions no longer count it twice. On the logs still present on November 30 (9 sessions in the original window, against 19 when the article's numbers were measured) the share of `Write` + `Edit` drops by 0.00–0.08 points; the original 19-session measurement can no longer be re-run, because the logs have changed. New options: `--cpt` (characters per token, also passed to `quota.py`) and `--marcatori` (project markers).
- **Test judge** (`banco/gira_py.py`, `banco/prova.mjs`): a solution now passes only if at least one test ran and none failed. Before, an exit code of 0 was enough, so a solution calling `sys.exit(0)`, `os._exit(0)` or `process.exit(0)` when imported would have passed without running any test. A scan of the saved results found no such case: no published result changes. Known limit: the solution runs in the same process as the tests, so a solution that prints a fake «Ran 3 tests / OK» and then exits with 0 would still pass. The sandbox does not protect the score; see [About the sandbox](#about-the-sandbox).
- **Visible tests in the Qwen Code and little-coder adapters**: TypeScript visible tests now run in the benchmark judge (`node --permission`) instead of directly with the user's permissions. This affects only the `visibili=` column, which is not used in any published number.
- **Python interpreter**: the judge uses `strumenti/python` if present, otherwise `python3` from the `PATH`; `strumenti/uv` is no longer required.
- **Clean clone**: the adapters no longer fail at import when `strumenti/agente` is missing; the self-tests use the two example tasks in `esempi/`.
- **Machine-specific paths** removed or turned into parameters: the folders outside the project that the adapters' sandbox denies are now given with `CARTELLE_NEGATE`; the same block in `agente.sb` is commented out as an example (the runs used it active); the Claude Code temporary folder uses the current uid.
- **Added**: `se-previsione.sh` and `previsione-27b.sh` (needed by `sceglie-27b.sh`; they also need a patched `llama.cpp` build that is not included), `LICENSES/Apache-2.0.txt` and `THIRD_PARTY_NOTICES.md` for the parts of `agente2.mjs` adapted from Qwen Code 0.26.4, `package.json`, `requirements.txt`, two example tasks.
- **Figures** (`articolo/figure.py`, `figures/`): output file names now match `figures/`. On November 30 two figures were redrawn: `write-and-edit.png` now shows both measurements of usage, and `agents-compared.png` adds the cascade on the MoE alone (41) and labels the 44 of the cascade as obtained with the 27B. The other figures are unchanged.
- **December 1**, after external reviews: `MTP` in the command of the cascade is an array, so the command also works in zsh; `chiuso.sb` also denies the project folder, which matters when the clone is outside the home folder (its paths must be given as real paths, for example `/private/tmp` and not `/tmp`: with a path through a symbolic link it does not deny the project and gives no warning, which is why `prova.mjs` passes the real path); the agents refuse to write through a symbolic link also when it points to a file that does not exist (before, the self-test of `agente.mjs` and `agente2.mjs` could create `~/.zshrc` on a Mac that did not have one); the paths in `CARTELLE_NEGATE` are resolved to real paths; the sandbox self-tests read folders as folders and skip, with a message, the files and folders that do not exist on a clean clone or on a Mac without `~/.ssh`; the label of the 0.05 weight in `write-and-edit.png` names Opus 5.5 and Sonnet 5.5; the license section names the Apache-licensed parts; comments with paths of my machine removed. No published number changes.
- **December 2 and 3**, after external reviews: code written by the model could leave a symbolic link in the folder where it runs, and the scripts outside the sandbox followed it. A Python solution could point `test.txt`, `risposta.json` or `prova_test.py` to a file of the machine, and the judge then overwrote that file. In the Qwen Code and little-coder adapters the agent could do the same with `.visibili`, in TypeScript tasks too. It could also make the adapter copy into the results a file that the sandbox did not let it read. The work folder of the adapters was reused, so links left by an earlier run, or added later by a process that run left behind, took effect in the next one. The sandboxed code could also remove its own work folder and put a link in its place. Through `open`, it could start an app written in its folder outside the sandbox, and it could send signals to the user's processes. Now every read and write in a folder where model code runs goes through two functions in `prova.mjs` that do not follow links (so `leggi_file` in the agents gives a different message when the file is missing). The adapters use a new work folder for each run and check `.visibili`. The four sandbox profiles forbid removing the work folder itself, signals to processes outside the sandbox, and the LaunchServices and Apple Events services. `strumenti/prova-collegamenti.sh` reproduces 19 such attacks with a fake home folder and harmless targets; none succeeds now. In the saved results of all runs (30,490 files) no code written by the model creates a link, opens an app or sends a signal. No published number changes.
- **This README** was corrected on November 30 after an external review: the description of the watchdog and of the memory estimate, the full command of the cascade, the requirements, the format of the tasks and the numbers on usage.

## Contributing

Questions and corrections are welcome as issues; I do not plan to develop the project further.

## How this was made

I used AI throughout this project. Claude, in Claude Code, wrote the code and the scripts in this repository from my instructions, ran the tests, including overnight, and prepared the reports, which I read and checked. Codex wrote the 240 tasks with their tests and their wrong solutions, and proposed one of the agent variants. The external reviews mentioned in this README were done by Gemini, another AI, which reviewed the code and this README several times. Claude also helped me write this README. The questions, the decisions and the criteria for reading the results are mine.

## License

[MIT](LICENSE) © 2026 Giuseppe Allocca, except for the parts of `strumenti/harness/agente2.mjs` adapted from Qwen Code 0.26.4, which are under the [Apache License 2.0](LICENSES/Apache-2.0.txt); see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
