# Third-party notice: Vibrato v2.2

This folder contains the upstream model code, checkpoint and model card for
**Vibrato v2.2**.

- Upstream project: <https://huggingface.co/Vibrato-ai/vibrato-v2>
- Maintainer: Anycompany LLC (Vibrato-ai)
- License: Apache License 2.0 (see `LICENSE-APACHE-2.0.txt`)
- Retrieved: 2026-12-14
- Upstream checkpoint: `vibrato-v2_2.2.pt` → file in this repo: `vibrato-v2_2.pt`
  (epoch 47, balanced checkpoint selection)
- Upstream model card: `MODEL_CARD.md` (copied unchanged from the model repo)

## Training data attribution

The upstream model was trained on **VocalSet**:

> Julia Wilkins, Prem Seetharaman, Alison Wahl, Bryan Pardo.
> "VocalSet: A Singing Voice Dataset." ISMIR 2018.
> <https://zenodo.org/records/1492453>

VocalSet is distributed under CC BY 4.0.

## Changes made for VOXA

The upstream project is not affiliated with and has not endorsed VOXA. Changes:

1. Only the shared encoder and the five-dimensional quality regression head are
   exported for in-browser inference. The voice-type, technique and vowel heads
   are intentionally omitted.
2. BatchNorm layers are folded into the preceding convolutions (eps = 1e-5).
3. Weights are stored as a little-endian float32 binary file plus a JSON layer
   manifest; inference is implemented in `js/vibrato.js` with plain JavaScript.
4. The local model card and the app de-emphasise the stability output because the
   upstream evaluation reports R² ≈ 0.05 for that dimension.

The export is reproducible with `training/export_vibrato.py`. The original
checkpoint is kept here for provenance and for re-exporting.
