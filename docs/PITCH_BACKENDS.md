# Pitch backend evaluation notes

VOXA currently uses a JavaScript **YIN** tracker for every task, live lane and
song analysis. The P1 roadmap also asked for a review of neural pitch backends
such as CREPE and SwiftF0. This note records what was done and what still needs
an external experiment.

## What is implemented

- `js/dsp.js`: YIN with parabolic interpolation, 64 ms frames at 12 kHz voice
  rate, 10 ms hop for core tasks and 20 ms hop for song analysis.
- The live lane and worker analysis share the same tracker.
- The app reports confidence/HNR proxies derived from YIN; no neural pitch
  backend is loaded.

## YIN baseline measured in this repository

Measured in Node 24 on a 60-second synthetic vibrato tone at 12 kHz with 64 ms
frames:

| Hop | Pitch frames | Pitch-track time | Time per second of audio |
| --- | ---: | ---: | ---: |
| 20 ms (songs) | 2,997 | ≈ 750 ms | ≈ 12.5 ms |
| 10 ms (core drills) | 5,994 | ≈ 1,420 ms | ≈ 23.6 ms |

This is a single-machine synthetic benchmark, not a browser benchmark. It
shows why YIN is a good default for the current offline, lightweight use case:
one minute of song analysis takes well under a second just for pitch tracking.
The remaining song analysis work (line windows, chart generation, optional
Vibrato) is separate.

## What is not measured yet

- **CREPE** or **SwiftF0** accuracy on VOXA's vocal material.
- Real-browser inference time and model/asset size.
- Octave-error rate under keyboard/fan noise, background music and breathy
  tones.
- Whether a neural tracker should replace YIN or run as an optional offline
  refinement pass after recording.

The local experiment environment had no working TensorFlow/ONNX/Torch runtime
for these packages; a credible comparison should not be based on synthetic
numbers presented as real-voice validation. No such comparison numbers are
claimed here.

## Proposed comparison protocol

1. **Data**: 30–50 consented takes per task plus 20–30 song excerpts, with a
   mixture of clean and noisy recordings. Include octave-down singers and
   vibrato/breathy samples. Keep a speaker/task hold-out split.
2. **Ground truth**: for synthetic probes, use exact f0; for real takes,
   combine a high-quality offline reference (e.g., manually corrected pitch
   contours) with teacher agreement. Report how ground truth was generated.
3. **Metrics**:
   - median absolute cents error and 90th percentile;
   - octave-error rate;
   - voiced-frame F1 and note-onset timing error;
   - per-note hit-rate impact on VOXA's current scoring;
   - runtime per minute audio, load time and peak memory in Chrome;
   - model/asset size and license/redistribution constraints.
4. **Decision gate**: a replacement must improve octave-error rate and
   real-voice pitch error without making the worker too slow or the offline
   asset too large for the app's lightweight PWA promise. Otherwise keep YIN
   for live/worker use and consider a neural offline refinement pass only when
   the user explicitly invokes it.

## Current decision

Keep YIN as the default real-time and worker backend. Revisit a neural backend
when there is a compatible browser/CPU runtime and a consented, labeled
evaluation set. A dual mode (live YIN + optional offline refinement) is the
lowest-risk path.
