# Third-party notices

This repository is released under the MIT License (`LICENSE`), except for the parts listed here.

## Qwen Code 0.26.4

- Project: Qwen Code, https://github.com/QwenLM/qwen-code
- Version: 0.26.4 (tag `v0.26.4`)
- License: Apache License 2.0. A copy, as distributed with Qwen Code 0.26.4, is in `LICENSES/Apache-2.0.txt`.
- Copyright notices:
  - the two source files adapted here (`packages/core/src/utils/editHelper.ts` and `packages/core/src/services/loopDetectionService.ts`) carry the header `Copyright 2025 Google LLC`, `SPDX-License-Identifier: Apache-2.0`;
  - the project's `LICENSE` names `Copyright 2025 Google LLC` and `Copyright 2025 Qwen`.
  - Qwen Code's README says the project was originally based on Google Gemini CLI v0.8.2.
- NOTICE file: none at the root of the `v0.26.4` tag (checked on 2026-11-30).

### What was adapted, and where

`strumenti/harness/agente2.mjs` contains small re-implementations, in JavaScript and with Italian names, of three behaviours read in the Qwen Code source:

1. **Tolerant partial edit** (from `utils/editHelper.ts`): when the text to replace is not found exactly, the typographic characters (curly quotes, dashes) are normalised before matching again. The normalisation table was written after reading the original file.
2. **Loop detection** (from `services/loopDetectionService.ts`): a content made of one repeated block is treated as a loop. The constants in `agente2.mjs` (a 50-character chunk, 5 repetitions, a 1,000-character minimum) were chosen after reading the original; whether they are identical to it was not re-checked on 2026-11-30.
3. **Refusal of truncated writes**: when the model's answer is cut by the length limit, file writes are refused even if the tool call looks complete, as Qwen Code does.

Changes from the original: the code is rewritten in a much smaller form, without Qwen Code's types, services or configuration; it is wired into this repository's agent loop (`agente2.mjs`, derived from `agente.mjs`); messages to the model are in Italian. No other file in this repository contains code from Qwen Code. `strumenti/harness/qwen-code.mjs` only runs the installed `qwen` command and contains none of its code.
