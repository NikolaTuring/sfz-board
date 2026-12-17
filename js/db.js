import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getDatabase,
  ref,
  onValue,
  onChildAdded,
  onChildChanged,
  onChildRemoved,
  get,
  set,
  update,
  push,
  remove,
  onDisconnect,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

export const FIREBASE_CONFIG = {
  apiKey: "AIzaSyCkgwWf8Pn9Oc8_4nI_mwymzrSF1AOlc_E",
  authDomain: "sfz-board-4829.firebaseapp.com",
  databaseURL: "https://sfz-board-4829-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "sfz-board-4829",
  storageBucket: "sfz-board-4829.firebasestorage.app",
  messagingSenderId: "1086837741280",
  appId: "1:1086837741280:web:c3128dfe0823bee7672285"
};

const app = initializeApp(FIREBASE_CONFIG);
export const db = getDatabase(app);

export {
  ref,
  onValue,
  onChildAdded,
  onChildChanged,
  onChildRemoved,
  get,
  set,
  update,
  push,
  remove,
  onDisconnect,
  serverTimestamp
};

export const PALETTE = [
  "#8b949e", "#c9a227", "#d07a3c", "#c95f5f", "#c46aa1",
  "#8f78c9", "#5b8fd1", "#3fa3a3", "#5a9f6a", "#9c7a5b"
];
export const PALETTE_NAMES = [
  "Grau", "Gelb", "Orange", "Rot", "Rosa",
  "Lila", "Blau", "Türkis", "Grün", "Braun"
];

export const CLIENT_ID = (() => {
  if (crypto.randomUUID) return crypto.randomUUID().replace(/-/g, "").slice(0, 16);
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
})();

export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

export function normCode(s) {
  return String(s || "").trim().toUpperCase().replace(/\s+/g, "");
}

export async function hashSpaceId(code) {
  const bytes = new TextEncoder().encode("sfz-board-v1|" + code);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function normNameKey(s) {
  return String(s || "")
    .trim()
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32) || "gast";
}

export function colorForName(nameKey) {
  let h = 0;
  for (let i = 0; i < nameKey.length; i++) h = (h * 31 + nameKey.charCodeAt(i)) >>> 0;
  // Nicht Grau (#8b949e) für Personen-Chips nehmen, wenn möglich
  return PALETTE[1 + (h % (PALETTE.length - 1))];
}

export function todayLocal() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
}

export function sortedColumns(columnsObj) {
  const entries = Object.entries(columnsObj || {}).map(([id, c]) => ({
    id,
    name: c?.name || "Spalte",
    pos: typeof c?.pos === "number" ? c.pos : 0
  }));
  entries.sort((a, b) => a.pos - b.pos || a.id.localeCompare(b.id));
  return entries;
}

export const ADMIN_HASH = "a8fa57aa8fbe397e2f0d9a828546148dcb7dd524b552d9bb72f609f9a03703c1";
export const LEITUNG_CODE_PREFIX = "LEITUNG-";

export async function checkAdminPassword(pw) {
  const bytes = new TextEncoder().encode("sfz-board-admin-v1|" + String(pw || "").trim());
  const buf = await crypto.subtle.digest("SHA-256", bytes);
  const hex = Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
  return hex === ADMIN_HASH;
}

export function spaceRef(sid, sub = "") {
  return ref(db, sub ? `spaces/${sid}/${sub}` : `spaces/${sid}`);
}

export function watchConnected(cb) {
  return onValue(ref(db, ".info/connected"), (snap) => cb(!!snap.val()));
}
