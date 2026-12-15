import assert from "node:assert/strict";

import {
  midiNoteName,
  midiToHz,
  parseMidi,
  parseUltraStar,
} from "../js/note-files.js";

/* -------------------------------------------------------------------------- */
/* Tiny test harness                                                          */
/* -------------------------------------------------------------------------- */

const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

function close(actual, expected, message = "value", epsilon = 1e-9) {
  assert.ok(
    typeof actual === "number" && Number.isFinite(actual) && Math.abs(actual - expected) <= epsilon,
    `${message}: expected ${expected}, got ${actual}`
  );
}

function assertNotes(actual, expected) {
  assert.equal(actual.length, expected.length, "note count");
  expected.forEach((item, index) => {
    const note = actual[index];
    close(note.start, item.start, `note ${index} start`);
    close(note.end, item.end, `note ${index} end`);
    assert.equal(note.midi, item.midi, `note ${index} midi`);
    assert.equal(note.text, item.text, `note ${index} text`);
    assert.equal(note.lineIndex, item.lineIndex, `note ${index} lineIndex`);
  });
}

function assertLines(actual, expected) {
  assert.equal(actual.length, expected.length, "line count");
  expected.forEach((item, index) => {
    const line = actual[index];
    assert.equal(line.index, index, `line ${index} index`);
    close(line.start, item.start, `line ${index} start`);
    close(line.end, item.end, `line ${index} end`);
    assert.equal(line.text, item.text, `line ${index} text`);
  });
}

/* -------------------------------------------------------------------------- */
/* Inline MIDI file builder (used only by these tests)                        */
/* -------------------------------------------------------------------------- */

function u16(value) {
  return [(value >> 8) & 0xff, value & 0xff];
}

function u32(value) {
  return [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];
}

function ascii(text) {
  return Array.from(text, (ch) => ch.charCodeAt(0));
}

/** Encode a non-negative integer as a MIDI variable-length quantity. */
function vlq(value) {
  let remaining = Math.max(0, Math.floor(value));
  const out = [remaining & 0x7f];
  remaining = Math.floor(remaining / 128);
  while (remaining > 0) {
    out.unshift((remaining & 0x7f) | 0x80);
    remaining = Math.floor(remaining / 128);
  }
  return out;
}

/**
 * Build a whole SMF. Each track is { events: [{ delta, bytes }], endDelta }.
 * An end-of-track meta event is appended automatically.
 */
function buildMidi({ format = 0, division = 480, tracks }) {
  const data = [
    ...ascii("MThd"),
    ...u32(6),
    ...u16(format),
    ...u16(tracks.length),
    ...u16(division),
  ];
  for (const track of tracks) {
    const body = [];
    for (const event of track.events) {
      body.push(...vlq(event.delta), ...event.bytes);
    }
    body.push(...vlq(track.endDelta || 0), 0xff, 0x2f, 0x00);
    data.push(...ascii("MTrk"), ...u32(body.length), ...body);
  }
  return new Uint8Array(data);
}

function tempoMeta(usPerQuarter) {
  return [0xff, 0x51, 0x03, (usPerQuarter >> 16) & 0xff, (usPerQuarter >> 8) & 0xff, usPerQuarter & 0xff];
}

function nameMeta(text) {
  const bytes = ascii(text);
  return [0xff, 0x03, ...vlq(bytes.length), ...bytes];
}

/* -------------------------------------------------------------------------- */
/* UltraStar                                                                  */
/* -------------------------------------------------------------------------- */

test("UltraStar: tags, BPM/GAP timing, lines, lyric concat, golden notes, skipped-event warning", () => {
  const chart = [
    "\uFEFF#TITLE:测试歌曲 Test Song",
    "#ARTIST : 测试歌手",
    "#BPM : 120,0",
    "#GAP:500",
    "#MP3:test.mp3",
    "#AUDIO:test.ogg",
    "#VERSION:1.0.0",
    "#UNKNOWN:ignored",
    "",
    ": 0 2 60 Hello",
    "* 2 2 62  world",
    ": 4 4 64 !   ",
    "-",
    "R 8 2 60 {rap}",
    "G 8 2 62 {golden rap}",
    "F 9 2 63 {freestyle}",
    "P 10 2 65 {phrase}",
    ": 8 2 67 Again",
    "-",
    ": 12 5 69 High",
    "-",
    "-",
    ": 20 1 71 End",
    "-",
  ].join("\r\n");

  const result = parseUltraStar(chart, "fixture.us.txt");

  assert.deepEqual(Object.keys(result), [
    "source",
    "fileName",
    "title",
    "artist",
    "bpm",
    "gapSec",
    "audioFileName",
    "warnings",
    "tracks",
  ]);
  assert.equal(result.source, "ultrastar");
  assert.equal(result.fileName, "fixture.us.txt");
  assert.equal(result.title, "测试歌曲 Test Song");
  assert.equal(result.artist, "测试歌手");
  assert.equal(result.bpm, 120);
  assert.equal(result.gapSec, 0.5);
  assert.equal(result.audioFileName, "test.ogg"); // #AUDIO wins over #MP3
  assert.equal(result.tracks.length, 1);

  // One warning for all skipped event types, not one per line.
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0], /跳过 4 行/);
  assert.match(result.warnings[0], /R×1/);
  assert.match(result.warnings[0], /G×1/);
  assert.match(result.warnings[0], /F×1/);
  assert.match(result.warnings[0], /P×1/);

  const track = result.tracks[0];
  assert.deepEqual(Object.keys(track), [
    "index",
    "name",
    "channel",
    "isDrum",
    "noteCount",
    "notes",
    "lines",
  ]);
  assert.equal(track.index, 0);
  assert.equal(track.name, "主旋律");
  assert.equal(track.channel, 0);
  assert.equal(track.isDrum, false);
  assert.equal(track.noteCount, 6);
  assert.equal(track.notes.length, 6);

  // Note shape is fixed (no extra keys).
  assert.deepEqual(Object.keys(track.notes[0]), ["start", "end", "midi", "text", "lineIndex"]);

  // bpm 120 -> 0.5 s per beat, gap 500 ms -> 0.5 s.
  // Golden note "* 2 2 62  world" is a pitched note and keeps its leading space.
  assertNotes(track.notes, [
    { start: 0.5, end: 1.5, midi: 60, text: "Hello", lineIndex: 0 },
    { start: 1.5, end: 2.5, midi: 62, text: " world", lineIndex: 0 },
    { start: 2.5, end: 4.5, midi: 64, text: "!", lineIndex: 0 },
    { start: 4.5, end: 5.5, midi: 67, text: "Again", lineIndex: 1 },
    { start: 6.5, end: 9.0, midi: 69, text: "High", lineIndex: 2 },
    { start: 10.5, end: 11.0, midi: 71, text: "End", lineIndex: 3 },
  ]);

  // The empty segment between the two consecutive "-" markers is skipped.
  assertLines(track.lines, [
    { start: 0.5, end: 4.5, text: "Hello world!" },
    { start: 4.5, end: 5.5, text: "Again" },
    { start: 6.5, end: 9.0, text: "High" },
    { start: 10.5, end: 11.0, text: "End" },
  ]);
});

test("UltraStar: no '-' markers groups phrases on silence gaps > 2 s; MP3 fallback", () => {
  const chart = [
    "#TITLE:Tempo",
    "#ARTIST:A",
    "#BPM:60",
    "#GAP:0",
    "#MP3:backing.mp3",
    ": 0 1 60 你",
    ": 2 1 62 好",
    ": 6 1 64 呀",
    ": 8 2 65 ！",
  ].join("\n");

  const result = parseUltraStar(chart, "gaps.txt");
  assert.equal(result.bpm, 60);
  assert.equal(result.gapSec, 0);
  assert.equal(result.audioFileName, "backing.mp3"); // #MP3 fallback
  assert.deepEqual(result.warnings, []);

  const track = result.tracks[0];
  assert.equal(track.noteCount, 4);
  // bpm 60 -> 1 s per beat:
  // 你 0..1, 好 2..3 (gap 1 s -> same line), 呀 6..7 (gap 3 s -> new line), ！ 8..10.
  assertNotes(track.notes, [
    { start: 0, end: 1, midi: 60, text: "你", lineIndex: 0 },
    { start: 2, end: 3, midi: 62, text: "好", lineIndex: 0 },
    { start: 6, end: 7, midi: 64, text: "呀", lineIndex: 1 },
    { start: 8, end: 10, midi: 65, text: "！", lineIndex: 1 },
  ]);
  assertLines(track.lines, [
    { start: 0, end: 3, text: "你好" },
    { start: 6, end: 10, text: "呀！" },
  ]);
});

test("UltraStar: a silence gap of exactly 2 s does not split, a larger gap does", () => {
  const chart = [
    "#BPM:60",
    "#GAP:0",
    ": 0 2 60 A", // 0..2 s
    ": 4 2 62  B", // 4..6 s: gap from 2 s is exactly 2 s -> same line
    ": 9 1 64  C", // 9..10 s: gap from 6 s is 3 s -> new line
  ].join("\n");

  const result = parseUltraStar(chart);
  const track = result.tracks[0];
  assertNotes(track.notes, [
    { start: 0, end: 2, midi: 60, text: "A", lineIndex: 0 },
    { start: 4, end: 6, midi: 62, text: " B", lineIndex: 0 },
    { start: 9, end: 10, midi: 64, text: " C", lineIndex: 1 },
  ]);
  assertLines(track.lines, [
    { start: 0, end: 6, text: "A B" },
    { start: 9, end: 10, text: "C" },
  ]);
});

test("UltraStar: decimal-comma BPM with unit suffix and millisecond GAP", () => {
  const chart = [
    "#TITLE:Decimal",
    "#ARTIST:X",
    "#BPM: 120,5 BPM",
    "#GAP:1000",
    ": 0 2 60 A",
  ].join("\n");

  const result = parseUltraStar(chart);
  assert.equal(result.fileName, "");
  assert.equal(result.bpm, 120.5);
  assert.equal(result.gapSec, 1);
  assert.equal(result.audioFileName, "");
  assert.equal(result.title, "Decimal");
  assert.equal(result.artist, "X");
  assert.deepEqual(result.warnings, []);

  const track = result.tracks[0];
  assert.equal(track.noteCount, 1);
  const note = track.notes[0];
  close(note.start, 1, "note start");
  close(note.end, 1 + (2 * 60) / 120.5, "note end");
  assert.equal(note.midi, 60);
  assert.equal(note.text, "A");
  assert.equal(note.lineIndex, 0);
  assertLines(track.lines, [{ start: 1, end: 1 + (2 * 60) / 120.5, text: "A" }]);
});

test("UltraStar: malformed note lines are skipped with a single warning; tags and blanks ignored", () => {
  const chart = [
    "#TITLE:Bad lines",
    "#BPM:120",
    ": 0 1 60 ok",
    ": 1 1 200 bad-pitch",
    ": 2 1.5",
    "this is not a note line",
    ": 4 2 64  fine",
  ].join("\n");

  const result = parseUltraStar(chart);
  const track = result.tracks[0];
  assert.equal(track.noteCount, 2);
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0], /跳过 3 行/);
  assert.match(result.warnings[0], /无效音符×2/);
  assert.match(result.warnings[0], /无法识别×1/);
  assertNotes(track.notes, [
    { start: 0, end: 0.5, midi: 60, text: "ok", lineIndex: 0 },
    { start: 2, end: 3, midi: 64, text: " fine", lineIndex: 0 }, // two spaces after pitch: one separator + one lyric space
  ]);
  assert.equal(track.lines[0].text, "ok fine");
  // No "-" markers -> gap 1.5 s between notes 1 end 0.5 and note 2 start 2 is
  // not > 2 s, so both notes stay in one phrase.
  assert.equal(track.lines.length, 1);
});

test("UltraStar: throws for missing/invalid BPM and for charts with no pitched notes", () => {
  assert.throws(() => parseUltraStar("#TITLE:X\n: 0 1 60 A\n"), /BPM/, "missing BPM");
  assert.throws(() => parseUltraStar("#BPM:0\n: 0 1 60 A\n"), /BPM/, "zero BPM");
  assert.throws(() => parseUltraStar("#BPM:not-a-number\n: 0 1 60 A\n"), /BPM/, "non-numeric BPM");
  assert.throws(() => parseUltraStar(""), /BPM|音符|note/i, "empty chart");
  assert.throws(
    () => parseUltraStar("#TITLE:X\n#BPM:120\n#ARTIST:Y\n-\n: 0\n"),
    /音符|note/i,
    "only malformed notes"
  );
  assert.throws(
    () => parseUltraStar("#BPM:120\nR 0 0 60 rap\nF 1 1 62 free\n-\n"),
    /音符|note/i,
    "only skipped events"
  );
  assert.throws(
    () => parseUltraStar("#BPM:120\n-\n"),
    /音符|note/i,
    "markers but no notes"
  );
});

/* -------------------------------------------------------------------------- */
/* Standard MIDI File                                                         */
/* -------------------------------------------------------------------------- */

test("MIDI format 0: tempo map, running status, system events, velocity-0 offs, pairing and phrase lines", () => {
  const midi = buildMidi({
    format: 0,
    division: 480,
    tracks: [
      {
        events: [
          { delta: 0, bytes: nameMeta("Piano") },
          { delta: 0, bytes: tempoMeta(500000) }, // 120 BPM at tick 0
          { delta: 0, bytes: [0xc0, 0x05] }, // program change (1 data byte)
          { delta: 0, bytes: [0x90, 0x3c, 0x64] }, // C4 on at tick 0 (0.00 s)
          { delta: 240, bytes: [0x90, 0x3c, 0x00] }, // C4 off at tick 240 (0.25 s)
          { delta: 0, bytes: [0x90, 0x3e, 0x50] }, // D4 on at tick 240
          { delta: 240, bytes: [0x3e, 0x00] }, // running-status D4 off at tick 480 (0.50 s)
          { delta: 0, bytes: tempoMeta(250000) }, // tempo change at tick 480 (0.50 s)
          { delta: 0, bytes: [0xf0, 0x03, 0x7e, 0x01, 0xf7] }, // SysEx
          { delta: 0, bytes: [0xf2, 0x00, 0x01] }, // song position pointer (2 data bytes)
          { delta: 0, bytes: [0xf1, 0x00] }, // MTC quarter frame (1 data byte)
          { delta: 0, bytes: [0xf3, 0x00] }, // song select (1 data byte)
          { delta: 0, bytes: [0xf6] }, // tune request (0 data bytes)
          { delta: 0, bytes: [0xf7, 0x02, 0x01, 0x02] }, // SysEx continuation
          { delta: 0, bytes: [0x90, 0x3c, 0x40] }, // C4 on at tick 480 (0.50 s)
          { delta: 480, bytes: [0x90, 0x3c, 0x00] }, // C4 off at tick 960 (0.75 s)
          { delta: 0, bytes: [0x90, 0x40, 0x60] }, // E4 on at tick 960 (0.75 s)
          { delta: 960, bytes: [0x80, 0x40, 0x00] }, // E4 off at tick 1920 (1.25 s)
          { delta: 3840, bytes: [0x90, 0x43, 0x60] }, // G4 on at tick 5760 (3.25 s)
          { delta: 480, bytes: [0x80, 0x43, 0x00] }, // G4 off at tick 6240 (3.50 s)
        ],
        endDelta: 0,
      },
    ],
  });

  const snapshot = midi.slice();
  const arrayBuffer = midi.buffer;
  const result = parseMidi(arrayBuffer, "piano.mid");

  // Input must not be mutated.
  assert.deepEqual(midi, snapshot);

  assert.equal(result.source, "midi");
  assert.equal(result.fileName, "piano.mid");
  assert.equal(result.title, "Piano");
  assert.equal(result.artist, "");
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(Object.keys(result), ["source", "fileName", "title", "artist", "warnings", "tracks"]);
  assert.equal(result.tracks.length, 1);

  const track = result.tracks[0];
  assert.deepEqual(Object.keys(track), [
    "index",
    "name",
    "channel",
    "isDrum",
    "noteCount",
    "notes",
    "lines",
  ]);
  assert.equal(track.index, 0);
  assert.equal(track.name, "Piano");
  assert.equal(track.channel, 0);
  assert.equal(track.isDrum, false);
  assert.equal(track.noteCount, 5);
  assert.deepEqual(Object.keys(track.notes[0]), ["start", "end", "midi", "text", "lineIndex"]);
  assert.equal("channel" in track.notes[0], false);

  // Tempo is 120 BPM until tick 480 (0.5 s) and 240 BPM afterwards.
  assertNotes(track.notes, [
    { start: 0, end: 0.25, midi: 60, text: "", lineIndex: 0 },
    { start: 0.25, end: 0.5, midi: 62, text: "", lineIndex: 0 },
    { start: 0.5, end: 0.75, midi: 60, text: "", lineIndex: 0 },
    { start: 0.75, end: 1.25, midi: 64, text: "", lineIndex: 0 },
    { start: 3.25, end: 3.5, midi: 67, text: "", lineIndex: 1 },
  ]);

  // G4 starts 2.0 s after the farthest end so far (1.25 s) -> a new line.
  assertLines(track.lines, [
    { start: 0, end: 1.25, text: "第 1 句" },
    { start: 3.25, end: 3.5, text: "第 2 句" },
  ]);

  // The same bytes also parse when passed as a view with a non-zero offset.
  const padded = new Uint8Array(midi.length + 6);
  padded.set(midi, 3);
  const viaView = parseMidi(padded.subarray(3, 3 + midi.length));
  assert.equal(viaView.tracks[0].noteCount, 5);
});

test("MIDI: a silence gap of exactly 1.5 s does not split, a larger gap does", () => {
  const midi = buildMidi({
    format: 0,
    division: 480,
    tracks: [
      {
        events: [
          { delta: 0, bytes: tempoMeta(500000) }, // 120 BPM: 480 ticks = 0.5 s
          { delta: 0, bytes: [0x90, 0x3c, 0x64] }, // C4 on at tick 0 (0.0 s)
          { delta: 480, bytes: [0x80, 0x3c, 0x00] }, // C4 off at tick 480 (0.5 s)
          { delta: 1440, bytes: [0x90, 0x3e, 0x64] }, // D4 on at tick 1920 (2.0 s): gap exactly 1.5 s
          { delta: 480, bytes: [0x80, 0x3e, 0x00] }, // D4 off at tick 2400 (2.5 s)
          { delta: 2400, bytes: [0x90, 0x40, 0x64] }, // E4 on at tick 4800 (5.0 s): gap 2.5 s
          { delta: 480, bytes: [0x80, 0x40, 0x00] }, // E4 off at tick 5280 (5.5 s)
        ],
        endDelta: 0,
      },
    ],
  });

  const result = parseMidi(midi.buffer);
  const track = result.tracks[0];
  assertNotes(track.notes, [
    { start: 0, end: 0.5, midi: 60, text: "", lineIndex: 0 },
    { start: 2.0, end: 2.5, midi: 62, text: "", lineIndex: 0 },
    { start: 5.0, end: 5.5, midi: 64, text: "", lineIndex: 1 },
  ]);
  assertLines(track.lines, [
    { start: 0, end: 2.5, text: "第 1 句" },
    { start: 5.0, end: 5.5, text: "第 2 句" },
  ]);
});

test("MIDI format 1: cross-track tempo map, running status, skipped conductor/percussion tracks, fallback name", () => {
  const midi = buildMidi({
    format: 1,
    division: 480,
    tracks: [
      {
        // Conductor track: tempo only, no notes.
        events: [
          { delta: 0, bytes: nameMeta("Conductor") },
          { delta: 0, bytes: tempoMeta(600000) }, // 100 BPM at tick 0
          { delta: 480, bytes: tempoMeta(300000) }, // 200 BPM at tick 480
        ],
        endDelta: 0,
      },
      {
        // Unnamed melody track on channel 0 (zero-based), using running status.
        events: [
          { delta: 0, bytes: [0x90, 0x3c, 0x64] }, // C4 on at tick 0 (0.0 s)
          { delta: 480, bytes: [0x3c, 0x00] }, // running-status C4 off at tick 480 (0.6 s)
          { delta: 0, bytes: [0x90, 0x40, 0x64] }, // E4 on at tick 480 (0.6 s)
          { delta: 480, bytes: [0x40, 0x00] }, // running-status E4 off at tick 960 (0.9 s)
          { delta: 3840, bytes: [0x90, 0x43, 0x64] }, // G4 on at tick 4800 (3.3 s)
          { delta: 480, bytes: [0x80, 0x43, 0x00] }, // G4 off at tick 5280 (3.6 s)
        ],
        endDelta: 0,
      },
      {
        // Percussion-only track on MIDI channel 10 (zero-based 9): skipped.
        events: [
          { delta: 0, bytes: [0x99, 0x24, 0x64] },
          { delta: 240, bytes: [0x24, 0x00] }, // running status (0x99)
          { delta: 240, bytes: [0x99, 0x26, 0x64] },
          { delta: 240, bytes: [0x26, 0x00] }, // running status (0x99)
        ],
        endDelta: 0,
      },
    ],
  });

  const result = parseMidi(midi.buffer, "band.mid");

  assert.equal(result.title, "Conductor"); // first track name in the file
  assert.equal(result.artist, "");
  assert.equal(result.tracks.length, 1);

  // Track index is the 0-based MTrk chunk ordinal, so the melody track is 1.
  const track = result.tracks[0];
  assert.equal(track.index, 1);
  assert.equal(track.name, "轨道 2"); // unnamed -> 轨道 (index + 1)
  assert.equal(track.channel, 0);
  assert.equal(track.isDrum, false);
  assert.equal(track.noteCount, 3);

  // 100 BPM (0.6 s/qn) until tick 480, then 200 BPM (0.3 s/qn).
  assertNotes(track.notes, [
    { start: 0, end: 0.6, midi: 60, text: "", lineIndex: 0 },
    { start: 0.6, end: 0.9, midi: 64, text: "", lineIndex: 0 },
    { start: 3.3, end: 3.6, midi: 67, text: "", lineIndex: 1 },
  ]);
  assertLines(track.lines, [
    { start: 0, end: 0.9, text: "第 1 句" },
    { start: 3.3, end: 3.6, text: "第 2 句" },
  ]);

  // Exactly one warning summarizing the two skipped percussion notes.
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0], /打击乐/);
  assert.match(result.warnings[0], /2 个/);
});

test("MIDI: stack pairing of overlapping same-pitch notes, open-note closure at track end, default tempo", () => {
  const midi = buildMidi({
    format: 0,
    division: 96,
    tracks: [
      {
        // No track name and no tempo meta: default 120 BPM, division 96 ->
        // 96 ticks per quarter note -> 0.5 s per 96 ticks.
        events: [
          { delta: 0, bytes: [0x90, 0x3c, 0x64] }, // C4 on at tick 0
          { delta: 96, bytes: [0x3c, 0x64] }, // C4 on at tick 96 (running status)
          { delta: 96, bytes: [0x3c, 0x00] }, // C4 off at tick 192 -> closes tick 96 (LIFO)
          { delta: 96, bytes: [0x90, 0x40, 0x64] }, // E4 on at tick 288 (left open)
        ],
        endDelta: 96, // end of track at tick 384 (2.0 s)
      },
    ],
  });

  const result = parseMidi(midi.buffer, "open.mid");
  assert.equal(result.title, ""); // no track name anywhere
  assert.equal(result.tracks.length, 1);

  const track = result.tracks[0];
  assert.equal(track.index, 0);
  assert.equal(track.name, "轨道 1");
  assert.equal(track.channel, 0);
  assert.equal(track.noteCount, 3);

  assertNotes(track.notes, [
    // Stack closes the newer C4 (96..192) first; the older C4 runs on to the
    // track's final tick (384), and the open E4 is closed there too.
    { start: 0, end: 2.0, midi: 60, text: "", lineIndex: 0 },
    { start: 0.5, end: 1.0, midi: 60, text: "", lineIndex: 0 },
    { start: 1.5, end: 2.0, midi: 64, text: "", lineIndex: 0 },
  ]);
  assertLines(track.lines, [{ start: 0, end: 2.0, text: "第 1 句" }]);
  assert.deepEqual(result.warnings, []);
});

test("MIDI: percussion notes alone are excluded with a warning and leave no tracks", () => {
  const midi = buildMidi({
    format: 0,
    division: 480,
    tracks: [
      {
        events: [
          { delta: 0, bytes: [0x99, 0x24, 0x64] },
          { delta: 240, bytes: [0x99, 0x24, 0x00] },
        ],
        endDelta: 0,
      },
    ],
  });

  const result = parseMidi(midi.buffer);
  assert.deepEqual(result.tracks, []);
  assert.equal(result.title, "");
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0], /打击乐/);
  assert.match(result.warnings[0], /1 个/);
});

test("MIDI: rejects format 2, SMPTE division, non-MIDI data and truncated chunks", () => {
  const minimalTrack = {
    events: [
      { delta: 0, bytes: [0x90, 0x3c, 0x64] },
      { delta: 48, bytes: [0x80, 0x3c, 0x00] },
    ],
    endDelta: 0,
  };

  const format2 = buildMidi({ format: 2, division: 480, tracks: [minimalTrack] });
  assert.throws(() => parseMidi(format2.buffer), /Format 2|格式 2/);

  const smpte = buildMidi({ format: 0, division: 0xe728, tracks: [minimalTrack] });
  assert.throws(() => parseMidi(smpte.buffer), /SMPTE/);

  const notMidi = new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  ]);
  assert.throws(() => parseMidi(notMidi.buffer), /MThd/);
  assert.throws(() => parseMidi(new ArrayBuffer(0)), /过短|short|MIDI/);

  const valid = buildMidi({ format: 0, division: 480, tracks: [minimalTrack] });
  const truncatedChunk = valid.slice(0, valid.length - 2);
  assert.throws(() => parseMidi(truncatedChunk.buffer), /MIDI/);

  // Header declares two MTrk chunks but only one is present.
  const missingTrackHeader = new Uint8Array([
    ...ascii("MThd"),
    ...u32(6),
    ...u16(0),
    ...u16(2),
    ...u16(480),
    ...valid.slice(14), // the single real track chunk
  ]);
  assert.throws(() => parseMidi(missingTrackHeader.buffer), /MTrk|音轨|track/i);

  // Garbage where the MIDI data should be.
  assert.throws(() => parseMidi(new Uint8Array([1, 2, 3]).buffer), /过短|short|MIDI/);
  // Running status without a status byte.
  const badRunningStatus = new Uint8Array([
    ...ascii("MThd"),
    ...u32(6),
    ...u16(0),
    ...u16(1),
    ...u16(480),
    ...ascii("MTrk"),
    ...u32(4),
    0x00,
    0x3c,
    0x64,
    0xff,
  ]);
  assert.throws(() => parseMidi(badRunningStatus.buffer), /running status|运行状态/i);
});

/* -------------------------------------------------------------------------- */
/* Pitch helpers                                                              */
/* -------------------------------------------------------------------------- */

test("midiToHz and midiNoteName helpers", () => {
  close(midiToHz(69), 440, "A4");
  close(midiToHz(81), 880, "A5");
  close(midiToHz(60), 261.6255653005986, "C4");
  assert.equal(midiNoteName(69), "A4");
  assert.equal(midiNoteName(60), "C4");
  assert.equal(midiNoteName(61), "C#4");
  assert.equal(midiNoteName(0), "C-1");
  assert.equal(midiNoteName(127), "G9");
  assert.equal(midiNoteName(Number.NaN), "");
});

/* -------------------------------------------------------------------------- */
/* Runner                                                                     */
/* -------------------------------------------------------------------------- */

let failed = 0;
for (const { name, fn } of tests) {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (error) {
    failed += 1;
    console.error(`not ok - ${name}`);
    console.error(error && error.stack ? error.stack : error);
  }
}
console.log(`\n${tests.length - failed}/${tests.length} tests passed`);
if (failed > 0) process.exitCode = 1;
