# Changelog

## v1.1.0 (2026-12-15)

### Added

- **Voice Lab**: pentatonic scale, arpeggio, sustained tone/vibrato and approximate
  range glissando exercises, with target playback and a live pitch lane.
- **Ear training**: interval identification, scale-degree identification and a
  four-note sing-back game.
- **Song Practice**: local UltraStar `.txt` / MIDI import, optional local accompaniment,
  30/60-second practice segments, live pitch lane, line-by-line pitch report and
  song-level Vibrato/quality observations.
- **Recording replay and export**: in-session WAV replay/download plus report JSON,
  note-level CSV and pitch-trace CSV exports.
- **Extended acoustic metrics**: LPC F1/F2 estimates, Jitter/Shimmer and a
  CPPS-like cepstral prominence value, displayed as supplementary observations.
- **Calibration toolkit**: blind-rating protocol, CSV templates and an ICC/Spearman/
  MAE analysis script under `tools/calibration/`.
- **Project hygiene**: MIT license, GitHub Actions test workflow, issue forms,
  pull-request template and contribution notes.

### Changed

- The core report's model indicator now says whether Vibrato actually ran.
- The home page and navigation expose the new Practice Lab and Song Practice.
- The service worker caches the new modules under a fresh cache version.

### Known and intentional limits

- Expert calibration has not yet been carried out with real voice teachers; the
  toolkit is ready for that study.
- CREPE/SwiftF0 comparisons are not yet included; YIN remains the real-time engine.
- Song Practice requires a note chart and does not extract a melody from arbitrary
  audio. Each segment is capped at 60 seconds.
- Practice Lab and Song Practice results are not written to the Voice Journal.
