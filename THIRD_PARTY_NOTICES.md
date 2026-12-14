# Third-party notices

VOXA includes the following third-party work:

## Vibrato v2.2

- Source: <https://huggingface.co/Vibrato-ai/vibrato-v2>
- Author / maintainer: Anycompany LLC (Vibrato-ai)
- License: Apache License 2.0
- Included files: `third_party/vibrato-v2/`
- Changes: only the shared encoder and quality regression head are exported for
  local in-browser inference; BatchNorm is folded into the convolutions; other
  heads are omitted; weights are converted to a custom float32 binary format.

## VocalSet

- Citation: Julia Wilkins, Prem Seetharaman, Alison Wahl, Bryan Pardo,
  "VocalSet: A Singing Voice Dataset", ISMIR 2018.
- Dataset: <https://zenodo.org/records/1492453>
- License: CC BY 4.0. VocalSet was used to train the upstream Vibrato model; no
  VocalSet audio is redistributed in VOXA.

VOXA is an independent project and is not endorsed by the Vibrato or VocalSet
authors.
