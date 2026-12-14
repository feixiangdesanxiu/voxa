/**
 * Local-only history in localStorage. A complete scored result is stored so a
 * saved report can be revisited later. Nothing leaves the browser.
 */

import { TASK_ORDER } from "./exercises.js";

const STORAGE_KEY = "voxa.history.v1";
const MAX_SESSIONS = 30;

function safeRead() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry) =>
        entry &&
        typeof entry.id === "string" &&
        typeof entry.savedAt === "string" &&
        entry.result &&
        typeof entry.result.score === "number" &&
        TASK_ORDER.includes(entry.result.taskId)
    );
  } catch {
    return [];
  }
}

function safeWrite(sessions) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions));
    return true;
  } catch {
    return false;
  }
}

export function loadSessions() {
  return safeRead().sort((a, b) => new Date(b.savedAt) - new Date(a.savedAt));
}

export function saveSession(result, savedAt = new Date()) {
  if (!result || result.demo) return null;
  const sessions = loadSessions();
  const id =
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `s_${savedAt.getTime()}_${Math.random().toString(36).slice(2, 8)}`;
  const entry = {
    id,
    savedAt: savedAt.toISOString(),
    taskId: result.taskId,
    score: result.score,
    result,
  };
  sessions.unshift(entry);
  if (sessions.length > MAX_SESSIONS) sessions.length = MAX_SESSIONS;
  safeWrite(sessions);
  return entry;
}

export function getSession(id) {
  return loadSessions().find((entry) => entry.id === id) || null;
}

export function deleteSession(id) {
  const sessions = loadSessions().filter((entry) => entry.id !== id);
  safeWrite(sessions);
  return sessions;
}

export function clearSessions() {
  safeWrite([]);
}

export function dateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function formatDateLabel(iso) {
  const date = new Date(iso);
  const now = new Date();
  const today = startOfDay(now);
  const target = startOfDay(date);
  const diff = Math.round((today - target) / 86400000);
  if (diff === 0) return "今天";
  if (diff === 1) return "昨天";
  if (diff > 1 && diff < 7) return `${diff} 天前`;
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日`;
}

export function formatClock(iso) {
  return new Intl.DateTimeFormat("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
}

export function formatDateTime(iso) {
  const date = new Date(iso);
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日 ${formatClock(iso)}`;
}

export function statsFor(sessions) {
  const total = sessions.length;
  const avgScore = total ? sessions.reduce((sum, s) => sum + s.result.score, 0) / total : null;
  const byTask = {};
  for (const taskId of TASK_ORDER) {
    const list = sessions.filter((s) => s.taskId === taskId);
    const scores = list.map((s) => s.result.score);
    byTask[taskId] = {
      count: list.length,
      last: list[0] || null,
      best: scores.length ? Math.max(...scores) : null,
      avg: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null,
      scores,
    };
  }

  const days = new Set(sessions.map((s) => dateKey(new Date(s.savedAt))));
  const today = new Date();
  const todayKey = dateKey(today);
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const yesterdayKey = dateKey(yesterday);
  let streak = 0;
  if (days.has(todayKey) || days.has(yesterdayKey)) {
    const cursor = new Date(days.has(todayKey) ? today : yesterday);
    while (days.has(dateKey(cursor))) {
      streak++;
      cursor.setDate(cursor.getDate() - 1);
    }
  }

  const weekDays = [];
  for (let i = 6; i >= 0; i--) {
    const day = new Date(today);
    day.setDate(today.getDate() - i);
    const key = dateKey(day);
    const count = sessions.filter((s) => dateKey(new Date(s.savedAt)) === key).length;
    weekDays.push({
      key,
      label: i === 0 ? "今天" : ["日", "一", "二", "三", "四", "五", "六"][day.getDay()],
      count,
      isToday: i === 0,
    });
  }
  return {
    total,
    avgScore,
    streak,
    todayCount: sessions.filter((s) => dateKey(new Date(s.savedAt)) === todayKey).length,
    practiceDays: days.size,
    byTask,
    weekDays,
  };
}

export function latestByTask(sessions) {
  const newest = new Map();
  for (const session of sessions) {
    if (!newest.has(session.taskId)) newest.set(session.taskId, session);
  }
  return newest;
}
