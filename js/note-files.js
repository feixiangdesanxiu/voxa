/**
 * VOXA note-file parsers.
 *
 * Pure ESM with no dependencies and no Node-specific APIs, so the same module
 * runs in the browser and under Node 18+ tests.
 *
 * - parseUltraStar(text, sourceName): UltraStar .txt charts
 * - parseMidi(arrayBuffer, sourceName): Standard MIDI Files (format 0 / 1)
 * - midiToHz(midi), midiNoteName(midi): small pitch helpers
 */

const DEFAULT_MICROS_PER_QUARTER = 500000;
const ULTRASTAR_PHRASE_GAP_SEC = 2;
const MIDI_PHRASE_GAP_SEC = 1.5;
// Absolute tolerance so a mathematically exact 2 s / 1.5 s gap is not split
// because of floating-point rounding in tempo conversions.
const PHRASE_GAP_EPSILON = 1e-9;
const MIDI_CHANNEL_DATA_LENGTH = {
  0x80: 2, // note off
  0x90: 2, // note on
  0xa0: 2, // polyphonic key pressure
  0xb0: 2, // control change
  0xc0: 1, // program change
  0xd0: 1, // channel pressure
  0xe0: 2, // pitch bend
};
const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

/* -------------------------------------------------------------------------- */
/* UltraStar                                                                  */
/* -------------------------------------------------------------------------- */

function compareNotesByTime(a, b) {
  return a.start - b.start || a.midi - b.midi;
}

/** Read the leading number of a tag value, accepting "120.5", "120,5" and trailing units. */
function readLooseNumber(raw) {
  const match = String(raw ?? "")
    .trim()
    .match(/[-+]?\d+(?:[.,]\d+)?/);
  if (!match) return NaN;
  return Number(match[0].replace(",", "."));
}

/**
 * Parse one pitched UltraStar note line:
 *   : startBeat durationBeats pitch lyric
 *   * startBeat durationBeats pitch lyric   (golden note)
 * Only the single separator character after the pitch is removed; any further
 * leading whitespace belongs to the lyric fragment (UltraStar fragments carry
 * their own leading spaces).
 */
function parseUltraStarNoteLine(line) {
  const match = /^([:*])\s*(\d+(?:[.,]\d+)?)\s+(\d+(?:[.,]\d+)?)\s+(-?\d+)(?:[ \t](.*))?$/.exec(line);
  if (!match) return null;
  const startBeat = Number(match[2].replace(",", "."));
  const durationBeats = Number(match[3].replace(",", "."));
  const midi = Number(match[4]);
  if (!Number.isFinite(startBeat) || startBeat < 0) return null;
  if (!Number.isFinite(durationBeats) || durationBeats <= 0) return null;
  if (!Number.isInteger(midi) || midi < 0 || midi > 127) return null;
  const text = match[5] == null ? "" : match[5].replace(/[ \t]+$/, "");
  return { startBeat, durationBeats, midi, text };
}

/**
 * Parse an UltraStar .txt chart.
 *
 * Times are seconds: start = gapSec + startBeat * 60 / bpm,
 * end = start + durationBeats * 60 / bpm.
 * Lines come from "-" markers when at least one marker exists; otherwise
 * notes are grouped into phrases whenever a silence gap exceeds 2 seconds.
 *
 * @param {string} text chart source
 * @param {string} [sourceName]
 */
export function parseUltraStar(text, sourceName = "") {
  if (typeof text !== "string") {
    throw new Error("UltraStar 解析失败：输入必须是文本字符串（input must be a string）。");
  }
  const fileName = sourceName == null ? "" : String(sourceName);
  const warnings = [];
  const skipped = new Map();
  const countSkipped = (label) => skipped.set(label, (skipped.get(label) ?? 0) + 1);

  const rawLines = text.replace(/^\uFEFF/, "").split(/\r\n|\n|\r/);

  let title = "";
  let artist = "";
  let bpm = NaN;
  let gapMs = 0;
  let audioTag = "";
  let mp3Tag = "";
  let hasDashMarker = false;

  const segments = [];
  let segment = [];

  for (const rawLine of rawLines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line[0] === "#") {
      const tagMatch = /^#\s*([A-Za-z0-9_.\-]+)\s*:\s*(.*)$/.exec(line);
      if (!tagMatch) continue;
      const tag = tagMatch[1].toLowerCase();
      const value = tagMatch[2].trim();
      if (tag === "title") {
        if (value && !title) title = value;
      } else if (tag === "artist") {
        if (value && !artist) artist = value;
      } else if (tag === "bpm") {
        const parsed = readLooseNumber(value);
        if (Number.isFinite(parsed) && parsed > 0) bpm = parsed;
      } else if (tag === "gap") {
        const parsed = readLooseNumber(value);
        if (Number.isFinite(parsed)) gapMs = parsed;
      } else if (tag === "mp3") {
        if (value && !mp3Tag) mp3Tag = value;
      } else if (tag === "audio") {
        if (value && !audioTag) audioTag = value;
      }
      // Every other tag is metadata we do not need: ignore it.
      continue;
    }

    if (line === "-") {
      hasDashMarker = true;
      segments.push(segment);
      segment = [];
      continue;
    }

    const first = line[0];
    if (first === ":" || first === "*") {
      const note = parseUltraStarNoteLine(line);
      if (note) segment.push(note);
      else countSkipped("无效音符");
      continue;
    }

    // Non-pitched event types: F (freestyle), R (rap), G, P, E ... are single
    // letters followed by whitespace (or a bare letter). Summarize them all.
    const eventMatch = /^([A-Za-z])(?:\s|$)/.exec(line);
    if (eventMatch) {
      countSkipped(eventMatch[1].toUpperCase());
      continue;
    }

    countSkipped("无法识别");
  }
  segments.push(segment);

  if (!Number.isFinite(bpm) || bpm <= 0) {
    throw new Error("UltraStar 解析失败：缺少有效的 #BPM（missing or invalid BPM）。");
  }

  let rawNoteCount = 0;
  for (const item of segments) rawNoteCount += item.length;
  if (rawNoteCount === 0) {
    throw new Error("UltraStar 解析失败：未找到有效的演唱音符（no valid pitched notes found）。");
  }

  const gapSec = gapMs / 1000;
  const secondsPerBeat = 60 / bpm;
  const toNote = (raw) => {
    const start = gapSec + raw.startBeat * secondsPerBeat;
    return {
      start,
      end: start + raw.durationBeats * secondsPerBeat,
      midi: raw.midi,
      text: raw.text,
      lineIndex: -1,
    };
  };

  let buckets;
  if (hasDashMarker) {
    // One segment per "-" marker; empty segments are dropped later.
    buckets = segments.map((item) => item.map(toNote));
  } else {
    // No markers: phrase-like lines split on silence gaps > 2 s.
    const sorted = segments.flat().map(toNote).sort(compareNotesByTime);
    buckets = [];
    let current = null;
    let maxEnd = -Infinity;
    for (const note of sorted) {
      if (current === null || note.start - maxEnd > ULTRASTAR_PHRASE_GAP_SEC + PHRASE_GAP_EPSILON) {
        current = [];
        buckets.push(current);
        maxEnd = note.end;
      } else if (note.end > maxEnd) {
        maxEnd = note.end;
      }
      current.push(note);
    }
  }

  const notes = [];
  const lines = [];
  for (const bucket of buckets) {
    if (bucket.length === 0) continue;
    const lineIndex = lines.length;
    // Concatenate in fragment order (chart order, or time order for gap mode).
    const lineText = bucket
      .map((note) => note.text)
      .join("")
      .trim();
    const sorted = bucket.slice().sort(compareNotesByTime);
    let start = Infinity;
    let end = -Infinity;
    for (const note of sorted) {
      note.lineIndex = lineIndex;
      if (note.start < start) start = note.start;
      if (note.end > end) end = note.end;
    }
    lines.push({ index: lineIndex, start, end, text: lineText });
    for (const note of sorted) notes.push(note);
  }
  notes.sort(compareNotesByTime);

  let skippedTotal = 0;
  const skippedParts = [];
  for (const [label, count] of skipped) {
    skippedTotal += count;
    skippedParts.push(`${label}×${count}`);
  }
  if (skippedTotal > 0) {
    warnings.push(
      `UltraStar：已跳过 ${skippedTotal} 行非演唱或无法解析的内容（${skippedParts.join("，")}）；skipped ${skippedTotal} line(s)。`
    );
  }

  return {
    source: "ultrastar",
    fileName,
    title,
    artist,
    bpm,
    gapSec,
    audioFileName: audioTag || mp3Tag,
    warnings,
    tracks: [
      {
        index: 0,
        name: "主旋律",
        channel: 0,
        isDrum: false,
        noteCount: notes.length,
        notes,
        lines,
      },
    ],
  };
}

/* -------------------------------------------------------------------------- */
/* Standard MIDI File                                                         */
/* -------------------------------------------------------------------------- */

function toMidiBytes(input) {
  if (input != null) {
    if (ArrayBuffer.isView(input)) {
      return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    }
    const kind = Object.prototype.toString.call(input);
    if (kind === "[object ArrayBuffer]" || kind === "[object SharedArrayBuffer]") {
      return new Uint8Array(input);
    }
  }
  throw new Error(
    "MIDI 解析失败：输入必须是 ArrayBuffer 或 TypedArray（input must be an ArrayBuffer or ArrayBufferView）。"
  );
}

function matchesAscii(bytes, offset, text) {
  if (offset < 0 || offset + text.length > bytes.length) return false;
  for (let i = 0; i < text.length; i += 1) {
    if (bytes[offset + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

function readU16(bytes, offset) {
  return (bytes[offset] << 8) | bytes[offset + 1];
}

function readU32(bytes, offset) {
  return (
    bytes[offset] * 0x1000000 +
    (bytes[offset + 1] << 16) +
    (bytes[offset + 2] << 8) +
    bytes[offset + 3]
  );
}

/** Variable-length quantity, at most 4 bytes. */
function readVlq(bytes, state, end, what = "variable-length quantity") {
  let value = 0;
  for (let i = 0; i < 4; i += 1) {
    if (state.pos >= end) {
      throw new Error(`MIDI 解析失败：${what}被截断（truncated ${what}）。`);
    }
    const byte = bytes[state.pos];
    state.pos += 1;
    value = value * 128 + (byte & 0x7f);
    if ((byte & 0x80) === 0) return value;
  }
  throw new Error(`MIDI 解析失败：${what}超过 4 字节（invalid ${what}）。`);
}

function readDataByte(bytes, state, end) {
  if (state.pos >= end) {
    throw new Error("MIDI 解析失败：事件数据被截断（truncated event data）。");
  }
  const byte = bytes[state.pos];
  state.pos += 1;
  if (byte & 0x80) {
    throw new Error("MIDI 解析失败：通道消息的数据字节无效（invalid data byte）。");
  }
  return byte;
}

/** Decode a meta-event text payload as UTF-8, falling back to Latin-1 if needed. */
function decodeMidiText(bytes, start, end) {
  if (end <= start) return "";
  let text = "";
  if (typeof TextDecoder === "function") {
    try {
      text = new TextDecoder("utf-8").decode(bytes.subarray(start, end));
    } catch {
      text = "";
    }
  }
  if (!text || text.includes("\uFFFD")) {
    // Legacy files may store Latin-1 (or another single-byte encoding) names.
    text = "";
    for (let i = start; i < end; i += 1) text += String.fromCharCode(bytes[i]);
  }
  return text.replace(/\u0000/g, "").replace(/^\uFEFF/, "").trim();
}

/**
 * Parse one MTrk chunk's event stream.
 * Notes are paired per channel + pitch with a stack (LIFO), so overlapping
 * notes of the same pitch pair in the usual nested order.
 */
function parseMidiTrack(bytes, start, end, trackIndex, tempoEvents, sequence) {
  const state = { pos: start };
  let tick = 0;
  let latestTick = 0;
  let runningStatus = 0;
  let name = "";
  const rawNotes = [];
  const openNotes = new Map(); // key = channel * 128 + pitch -> stack of start ticks
  let drumNoteCount = 0;

  while (state.pos < end) {
    const delta = readVlq(bytes, state, end, "delta time");
    tick += delta;
    if (tick > latestTick) latestTick = tick;

    if (state.pos >= end) {
      throw new Error("MIDI 解析失败：音轨事件被截断（truncated event）。");
    }
    const statusOrData = bytes[state.pos];
    let status;
    let firstData = -1;
    if (statusOrData & 0x80) {
      status = statusOrData;
      state.pos += 1;
    } else {
      if (runningStatus === 0) {
        throw new Error(
          "MIDI 解析失败：运行状态缺少前置状态字节（running status without a preceding status byte）。"
        );
      }
      status = runningStatus;
      firstData = statusOrData;
      state.pos += 1;
    }

    // Meta event (0xFF). Meta and SysEx events cancel running status.
    if (status === 0xff) {
      runningStatus = 0;
      if (state.pos >= end) {
        throw new Error("MIDI 解析失败：元事件被截断（truncated meta event）。");
      }
      const metaType = bytes[state.pos];
      state.pos += 1;
      const length = readVlq(bytes, state, end, "meta event length");
      if (state.pos + length > end) {
        throw new Error("MIDI 解析失败：元事件超出音轨范围（truncated meta event）。");
      }
      const dataStart = state.pos;
      const dataEnd = dataStart + length;
      if (metaType === 0x2f) {
        // End of track.
        state.pos = dataEnd;
        break;
      }
      if (metaType === 0x51 && length >= 3) {
        const usPerQuarter =
          bytes[dataStart] * 65536 + bytes[dataStart + 1] * 256 + bytes[dataStart + 2];
        if (usPerQuarter > 0) {
          tempoEvents.push({ tick, usPerQuarter, sequence: sequence.value });
          sequence.value += 1;
        }
      } else if (metaType === 0x03 && length > 0 && !name) {
        const decoded = decodeMidiText(bytes, dataStart, dataEnd);
        if (decoded) name = decoded;
      }
      state.pos = dataEnd;
      continue;
    }

    // SysEx events: F0 / F7 followed by a VLQ length and that many bytes.
    if (status === 0xf0 || status === 0xf7) {
      runningStatus = 0;
      const length = readVlq(bytes, state, end, "SysEx length");
      if (state.pos + length > end) {
        throw new Error("MIDI 解析失败：SysEx 事件超出音轨范围（truncated SysEx event）。");
      }
      state.pos += length;
      continue;
    }

    // System common / real-time messages. System common messages cancel
    // running status; real-time messages (0xF8..0xFE) do not.
    if (status >= 0xf0) {
      let dataLength = 0;
      if (status === 0xf1 || status === 0xf3) dataLength = 1; // MTC quarter frame, song select
      else if (status === 0xf2) dataLength = 2; // song position pointer
      // 0xF4/0xF5 undefined, 0xF6 tune request, 0xF8..0xFE real-time: no data bytes.
      if (status < 0xf8) runningStatus = 0;
      for (let i = 0; i < dataLength; i += 1) readDataByte(bytes, state, end);
      continue;
    }

    // Channel voice message.
    runningStatus = status;
    const type = status & 0xf0;
    const channel = status & 0x0f;
    const dataLength = MIDI_CHANNEL_DATA_LENGTH[type];
    let data1 = 0;
    let data2 = 0;
    if (dataLength === 1) {
      data1 = firstData >= 0 ? firstData : readDataByte(bytes, state, end);
    } else if (dataLength === 2) {
      if (firstData >= 0) {
        data1 = firstData;
        data2 = readDataByte(bytes, state, end);
      } else {
        data1 = readDataByte(bytes, state, end);
        data2 = readDataByte(bytes, state, end);
      }
    } else {
      throw new Error("MIDI 解析失败：无法识别的通道消息状态（unknown channel message status）。");
    }

    if (type === 0x90 && data2 > 0) {
      const key = channel * 128 + data1;
      let stack = openNotes.get(key);
      if (!stack) {
        stack = [];
        openNotes.set(key, stack);
      }
      stack.push(tick);
    } else if (type === 0x80 || (type === 0x90 && data2 === 0)) {
      const key = channel * 128 + data1;
      const stack = openNotes.get(key);
      if (stack && stack.length > 0) {
        const startTick = stack.pop();
        if (channel === 9) {
          // MIDI channel 10 (zero-based 9) is percussion: never returned.
          drumNoteCount += 1;
        } else {
          rawNotes.push({ startTick, endTick: tick, midi: data1, channel });
        }
      }
    }
  }

  // Anything still sounding is closed at the last tick reached by this track.
  for (const [key, stack] of openNotes) {
    while (stack.length > 0) {
      const startTick = stack.pop();
      const channel = Math.floor(key / 128);
      const midi = key % 128;
      if (channel === 9) drumNoteCount += 1;
      else rawNotes.push({ startTick, endTick: latestTick, midi, channel });
    }
  }

  return { index: trackIndex, name, rawNotes, drumNoteCount, lastTick: latestTick };
}

/**
 * Build a global tempo map from tempo meta events on all tracks.
 * Returns points sorted by tick, each with the absolute time of that tick in
 * seconds. The first point is always at tick 0 (default 120 BPM if no event).
 */
function buildTempoMap(tempoEvents, division) {
  const sorted = tempoEvents
    .slice()
    .sort((a, b) => a.tick - b.tick || a.sequence - b.sequence);
  const points = [{ tick: 0, usPerQuarter: DEFAULT_MICROS_PER_QUARTER, sec: 0 }];
  let lastTick = 0;
  let lastUs = DEFAULT_MICROS_PER_QUARTER;
  let lastSec = 0;

  for (const event of sorted) {
    const sec = lastSec + ((event.tick - lastTick) * lastUs) / (division * 1000000);
    lastTick = event.tick;
    lastUs = event.usPerQuarter;
    lastSec = sec;
    const point = { tick: event.tick, usPerQuarter: event.usPerQuarter, sec };
    const previous = points[points.length - 1];
    if (previous.tick === event.tick) points[points.length - 1] = point; // later event wins
    else points.push(point);
  }
  return points;
}

function tickToSeconds(tempoMap, tick, division) {
  let low = 0;
  let high = tempoMap.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (tempoMap[mid].tick <= tick) low = mid;
    else high = mid - 1;
  }
  const point = tempoMap[low];
  return point.sec + ((tick - point.tick) * point.usPerQuarter) / (division * 1000000);
}

/**
 * Parse a Standard MIDI File (format 0 or 1).
 *
 * - Times are seconds, derived from the global tempo map (default 120 BPM).
 * - Channel 10 (zero-based 9) percussion notes are skipped with a warning.
 * - Tracks without pitched notes are omitted; `index` is the 0-based MTrk
 *   chunk ordinal in the file, and unnamed tracks fall back to `轨道 N`
 *   with N = index + 1.
 * - Notes are grouped into phrases split at gaps > 1.5 s between a note's
 *   start and the farthest end heard so far in the current phrase.
 * - The input buffer is only read through views and is never mutated.
 *
 * @param {ArrayBuffer|ArrayBufferView} arrayBuffer
 * @param {string} [sourceName]
 */
export function parseMidi(arrayBuffer, sourceName = "") {
  const fileName = sourceName == null ? "" : String(sourceName);
  const bytes = toMidiBytes(arrayBuffer);
  if (bytes.length < 14) {
    throw new Error("MIDI 解析失败：文件过短，不是有效的 Standard MIDI File（input is too short）。");
  }
  if (!matchesAscii(bytes, 0, "MThd")) {
    throw new Error("MIDI 解析失败：缺少 MThd 文件头（missing MThd header）。");
  }

  const headerLength = readU32(bytes, 4);
  if (headerLength < 6 || 8 + headerLength > bytes.length) {
    throw new Error("MIDI 解析失败：MThd 文件头长度无效（invalid header length）。");
  }
  const format = readU16(bytes, 8);
  const declaredTrackCount = readU16(bytes, 10);
  const division = readU16(bytes, 12);

  if (format === 2) {
    throw new Error("MIDI 解析失败：不支持 Format 2 多序列文件（format 2 is not supported）。");
  }
  if (format !== 0 && format !== 1) {
    throw new Error(`MIDI 解析失败：不支持的文件格式 ${format}（unsupported SMF format）。`);
  }
  // High bit set means SMPTE time division (not ticks per quarter note).
  if ((division & 0x8000) !== 0) {
    throw new Error("MIDI 解析失败：不支持 SMPTE 时间格式（SMPTE division is not supported）。");
  }
  if (division === 0) {
    throw new Error("MIDI 解析失败：division 不能为 0（invalid division）。");
  }

  // Walk chunks. Unknown chunk types are skipped by their declared length.
  const trackChunks = [];
  let pos = 8 + headerLength;
  while (pos + 8 <= bytes.length) {
    const chunkLength = readU32(bytes, pos + 4);
    const chunkStart = pos + 8;
    const chunkEnd = chunkStart + chunkLength;
    if (chunkEnd > bytes.length) {
      throw new Error("MIDI 解析失败：数据块长度超出文件末尾（truncated chunk）。");
    }
    if (matchesAscii(bytes, pos, "MTrk")) {
      trackChunks.push({ start: chunkStart, end: chunkEnd });
    }
    pos = chunkEnd;
  }

  if (trackChunks.length === 0 && declaredTrackCount > 0) {
    throw new Error("MIDI 解析失败：未找到 MTrk 音轨数据块（no MTrk chunks found）。");
  }
  if (trackChunks.length < declaredTrackCount) {
    throw new Error(
      `MIDI 解析失败：文件头声明 ${declaredTrackCount} 个音轨，但只找到 ${trackChunks.length} 个（missing track chunks）。`
    );
  }

  const tempoEvents = [];
  const sequence = { value: 0 };
  const parsedTracks = trackChunks.map((chunk, index) =>
    parseMidiTrack(bytes, chunk.start, chunk.end, index, tempoEvents, sequence)
  );
  const tempoMap = buildTempoMap(tempoEvents, division);

  // Title = first track name found anywhere in the file, else "".
  let title = "";
  for (const track of parsedTracks) {
    if (track.name) {
      title = track.name;
      break;
    }
  }

  const warnings = [];
  const tracks = [];
  let drumNotesSkipped = 0;

  for (const parsed of parsedTracks) {
    drumNotesSkipped += parsed.drumNoteCount;
    if (parsed.rawNotes.length === 0) continue; // includes tempo-only and percussion-only tracks

    // Primary channel = the one carrying the most pitched notes (ties: lowest channel).
    const channelCounts = new Map();
    for (const raw of parsed.rawNotes) {
      channelCounts.set(raw.channel, (channelCounts.get(raw.channel) ?? 0) + 1);
    }
    let primaryChannel = -1;
    let primaryCount = -1;
    for (const [channel, count] of channelCounts) {
      if (
        count > primaryCount ||
        (count === primaryCount && (primaryChannel === -1 || channel < primaryChannel))
      ) {
        primaryChannel = channel;
        primaryCount = count;
      }
    }

    const timedNotes = parsed.rawNotes.map((raw) => ({
      start: tickToSeconds(tempoMap, raw.startTick, division),
      end: tickToSeconds(tempoMap, raw.endTick, division),
      midi: raw.midi,
      channel: raw.channel,
    }));
    timedNotes.sort((a, b) => a.start - b.start || a.midi - b.midi || a.channel - b.channel);

    // Phrase-like lines: split when the next note starts more than 1.5 s after
    // the farthest end heard so far in the current phrase.
    const buckets = [];
    let bucket = null;
    let bucketMaxEnd = -Infinity;
    for (const note of timedNotes) {
      if (bucket === null || note.start - bucketMaxEnd > MIDI_PHRASE_GAP_SEC + PHRASE_GAP_EPSILON) {
        bucket = [];
        buckets.push(bucket);
        bucketMaxEnd = note.end;
      } else if (note.end > bucketMaxEnd) {
        bucketMaxEnd = note.end;
      }
      bucket.push(note);
    }

    const notes = [];
    const lines = [];
    for (let index = 0; index < buckets.length; index += 1) {
      const current = buckets[index];
      let lineStart = Infinity;
      let lineEnd = -Infinity;
      for (const note of current) {
        if (note.start < lineStart) lineStart = note.start;
        if (note.end > lineEnd) lineEnd = note.end;
        notes.push({
          start: note.start,
          end: note.end,
          midi: note.midi,
          text: "",
          lineIndex: index,
        });
      }
      lines.push({ index, start: lineStart, end: lineEnd, text: `第 ${index + 1} 句` });
    }

    tracks.push({
      index: parsed.index,
      name: parsed.name || `轨道 ${parsed.index + 1}`,
      channel: primaryChannel < 0 ? 0 : primaryChannel,
      isDrum: false,
      noteCount: notes.length,
      notes,
      lines,
    });
  }

  if (drumNotesSkipped > 0) {
    warnings.push(
      `MIDI：已跳过 ${drumNotesSkipped} 个第 10 通道（打击乐）音符；skipped ${drumNotesSkipped} percussion note(s) on channel 10。`
    );
  }

  return {
    source: "midi",
    fileName,
    title,
    artist: "",
    warnings,
    tracks,
  };
}

/* -------------------------------------------------------------------------- */
/* Pitch helpers                                                              */
/* -------------------------------------------------------------------------- */

/** Convert a MIDI note number to frequency in Hz (A4 = MIDI 69 = 440 Hz). */
export function midiToHz(midi) {
  return 440 * 2 ** ((Number(midi) - 69) / 12);
}

/** Convert a MIDI note number to scientific pitch notation, e.g. 60 -> "C4". */
export function midiNoteName(midi) {
  const value = Math.round(Number(midi));
  if (!Number.isFinite(value)) return "";
  const name = NOTE_NAMES[((value % 12) + 12) % 12];
  const octave = Math.floor(value / 12) - 1;
  return `${name}${octave}`;
}
