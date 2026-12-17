import {
  PALETTE,
  CLIENT_ID,
  esc,
  spaceRef,
  onValue,
  onChildAdded,
  onChildChanged,
  onChildRemoved,
  set,
  update,
  push,
  remove,
  onDisconnect,
  serverTimestamp
} from "./db.js?v=3";

const WB_COLORS = [...PALETTE, "#1e2a44", "#ffffff"];
const WIDTHS = [2, 5, 10];

const round1 = (v) => Math.round(v * 10) / 10;

function distToSeg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function getBox(el) {
  if (el.t === "path") {
    const pts = el.pts || [];
    if (pts.length < 2) return { x: 0, y: 0, w: 0, h: 0 };
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < pts.length; i += 2) {
      if (pts[i] < minX) minX = pts[i];
      if (pts[i] > maxX) maxX = pts[i];
      if (pts[i + 1] < minY) minY = pts[i + 1];
      if (pts[i + 1] > maxY) maxY = pts[i + 1];
    }
    const pad = (el.sw || 3) / 2;
    return { x: minX - pad, y: minY - pad, w: maxX - minX + pad * 2, h: maxY - minY + pad * 2 };
  }
  if (el.t === "line" || el.t === "arrow") {
    const x1 = el.x || 0, y1 = el.y || 0;
    const x2 = x1 + (el.w || 0), y2 = y1 + (el.h || 0);
    return {
      x: Math.min(x1, x2),
      y: Math.min(y1, y2),
      w: Math.abs(x2 - x1),
      h: Math.abs(y2 - y1)
    };
  }
  return { x: el.x || 0, y: el.y || 0, w: el.w || 0, h: el.h || 0 };
}

function hitTest(el, wx, wy, tol) {
  if (el.t === "path") {
    const pts = el.pts || [];
    const r = tol + (el.sw || 3) / 2;
    if (pts.length === 2) return Math.hypot(wx - pts[0], wy - pts[1]) <= r;
    for (let i = 0; i < pts.length - 2; i += 2) {
      if (distToSeg(wx, wy, pts[i], pts[i + 1], pts[i + 2], pts[i + 3]) <= r) return true;
    }
    return false;
  }
  if (el.t === "line" || el.t === "arrow") {
    const x1 = el.x || 0, y1 = el.y || 0;
    return distToSeg(wx, wy, x1, y1, x1 + (el.w || 0), y1 + (el.h || 0)) <= tol + (el.sw || 3) / 2;
  }
  const b = getBox(el);
  if (el.t === "ellipse") {
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    const rx = Math.max(4, b.w / 2 + tol), ry = Math.max(4, b.h / 2 + tol);
    const nx = (wx - cx) / rx, ny = (wy - cy) / ry;
    return nx * nx + ny * ny <= 1;
  }
  return wx >= b.x - tol && wx <= b.x + b.w + tol && wy >= b.y - tol && wy <= b.y + b.h + tol;
}

function wrapLines(ctx, text, maxW) {
  const out = [];
  const paragraphs = String(text || "").split("\n");
  for (const para of paragraphs) {
    if (!para) { out.push(""); continue; }
    const words = para.split(" ");
    let line = "";
    for (const word of words) {
      const test = line ? line + " " + word : word;
      if (ctx.measureText(test).width <= maxW) {
        line = test;
      } else {
        if (line) out.push(line);
        if (ctx.measureText(word).width <= maxW) {
          line = word;
        } else {
          let part = "";
          for (const ch of word) {
            if (ctx.measureText(part + ch).width > maxW && part) {
              out.push(part);
              part = ch;
            } else {
              part += ch;
            }
          }
          line = part;
        }
      }
    }
    if (line) out.push(line);
  }
  return out;
}

function textColorFor(bg) {
  const hex = String(bg || "#c9a227").replace("#", "");
  if (hex.length !== 6) return "#162235";
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.56 ? "#162235" : "#ffffff";
}

function compressImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Lesen fehlgeschlagen"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Ungültiges Bild"));
      img.onload = () => {
        let maxSide = 1600;
        let q = 0.72;
        const canvas = document.createElement("canvas");
        const c2d = canvas.getContext("2d");

        for (let attempt = 0; attempt < 8; attempt++) {
          const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          canvas.width = w;
          canvas.height = h;
          c2d.fillStyle = "#ffffff";
          c2d.fillRect(0, 0, w, h);
          c2d.drawImage(img, 0, 0, w, h);
          const src = canvas.toDataURL("image/jpeg", q);
          if (src.length < 1400000) {
            resolve({ src, w, h });
            return;
          }
          q = Math.max(0.35, q - 0.1);
          maxSide = Math.round(maxSide * 0.8);
        }
        reject(new Error("Bild ist auch komprimiert zu groß."));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

const TOOLS = [
  { id: "select", label: "Auswahl", svg: `<path d="M5 3l14 9-7 2-3 7z"/>` },
  { id: "hand", label: "Hand", svg: `<path d="M18 11V6a2 2 0 0 0-4 0v4M14 10V4a2 2 0 0 0-4 0v6M10 10V5a2 2 0 0 0-4 0v9l-1.6-1.6a2 2 0 0 0-2.8 2.8l5.4 5.4A5 5 0 0 0 10.5 22H14a6 6 0 0 0 6-6v-5a2 2 0 0 0-4 0z"/>` },
  { id: "pen", label: "Stift", svg: `<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>` },
  { id: "eraser", label: "Radierer", svg: `<path d="M7 21h10M5.5 13.5l8-8a2 2 0 0 1 2.8 0l4.2 4.2a2 2 0 0 1 0 2.8L12 21H7l-1.5-1.5a2 2 0 0 1 0-2.8z"/>` },
  { id: "rect", label: "Rechteck", svg: `<rect x="4" y="5" width="16" height="14" rx="2"/>` },
  { id: "ellipse", label: "Kreis", svg: `<ellipse cx="12" cy="12" r="8" rx="8" ry="8"/>` },
  { id: "line", label: "Linie", svg: `<line x1="5" y1="19" x2="19" y2="5"/>` },
  { id: "arrow", label: "Pfeil", svg: `<line x1="5" y1="19" x2="19" y2="5"/><polyline points="10 5 19 5 19 14"/>` },
  { id: "text", label: "Text", svg: `<polyline points="4 7 4 4 20 4 20 7"/><line x1="9" y1="20" x2="15" y2="20"/><line x1="12" y1="4" x2="12" y2="20"/>` },
  { id: "note", label: "Notiz", svg: `<path d="M15 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10l6-6V5a2 2 0 0 0-2-2z"/><polyline points="15 21 15 15 21 15"/>` },
  { id: "image", label: "Foto", svg: `<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 15l-5-5L5 20"/>` }
];

export function mountWhiteboard(root, ctx) {
  const { sid, pid, getProject, session, showToast, canClearWb } = ctx;
  const project = getProject();
  if (!project) {
    root.innerHTML = `<div style="padding:18px"><p class="muted">Projekt nicht gefunden. <a href="#/">Zurück</a></p></div>`;
    return { refresh() {}, destroy() {} };
  }

  document.body.classList.add("is-wb");

  root.innerHTML = `
    <div class="wb-head">
      <div class="ph-left">
        <a class="btn small" href="#/p/${esc(pid)}">‹ Board</a>
        <h2 style="display:flex;align-items:center;gap:8px">
          <span class="dot" style="--pc:${esc(project.color || PALETTE[6])}"></span>
          <span>${esc(project.name)}</span>
        </h2>
      </div>
      <div class="ph-right">
        <div class="segmented" role="tablist" aria-label="Ansicht">
          <a href="#/p/${esc(pid)}" role="tab" aria-selected="false">Board</a>
          <button type="button" class="on" role="tab" aria-selected="true">Whiteboard</button>
        </div>
      </div>
    </div>
    <div class="wb-stage" id="wbStage">
      <canvas class="wb-canvas" id="wbCanvas"></canvas>
      <div class="wb-cursors" id="wbCursors"></div>
      <div class="wb-topright">
        <button class="btn small danger" id="wbDelSel" type="button" hidden title="Auswahl löschen (Entf)">Löschen</button>
        <button class="btn small" id="wbUndo" type="button" disabled title="Rückgängig">↶ Rückgängig</button>
        <button class="btn small" id="wbFit" type="button" title="Ansicht anpassen">⊡ Einpassen</button>
        <button class="btn small" id="wbZoomLbl" type="button" title="Zoom zurücksetzen">100 %</button>
        <button class="btn small danger" id="wbClear" type="button" title="Board leeren">Leeren</button>
      </div>
      <div class="wb-subbar" id="wbSubbar"></div>
      <div class="wb-toolbar" id="wbToolbar" role="toolbar" aria-label="Whiteboard-Werkzeuge"></div>
      <input type="file" id="wbImgInput" accept="image/*" hidden>
    </div>
  `;

  const stage = document.getElementById("wbStage");
  const canvas = document.getElementById("wbCanvas");
  const g = canvas.getContext("2d");
  const cursorsEl = document.getElementById("wbCursors");
  const toolbarEl = document.getElementById("wbToolbar");
  const subbarEl = document.getElementById("wbSubbar");
  const imgInput = document.getElementById("wbImgInput");
  const undoBtn = document.getElementById("wbUndo");
  const delSelBtn = document.getElementById("wbDelSel");
  const clearBtn = document.getElementById("wbClear");
  const zoomLbl = document.getElementById("wbZoomLbl");

  function syncPermissions() {
    if (clearBtn) clearBtn.hidden = typeof canClearWb === "function" ? !canClearWb() : false;
  }

  const elements = new Map();
  const imgCache = new Map();
  let liveStrokes = {};
  let cursors = {};

  let tool = "pen";
  let color = "#1e2a44";
  let strokeWidth = 5;
  let selectedId = null;
  let spaceDown = false;
  let dirty = true;
  let rafId = 0;

  const cam = { x: 0, y: 0, z: 1 };
  const activePointers = new Map();
  let pinchStart = null;
  let interaction = null; // { kind, ... }
  let draftEl = null;
  let inlineEditor = null;
  const undoStack = [];

  const liveRef = spaceRef(sid, `wb/${pid}/live/${CLIENT_ID}`);
  const cursorRef = spaceRef(sid, `wb/${pid}/cursors/${CLIENT_ID}`);
  onDisconnect(liveRef).remove().catch(() => {});
  onDisconnect(cursorRef).remove().catch(() => {});

  let lastLiveSent = 0;
  let lastCursorSent = 0;
  let lastDragSent = 0;

  function scheduleDraw() {
    dirty = true;
    if (!rafId) {
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        if (dirty) {
          dirty = false;
          draw();
        }
      });
    }
  }

  function resizeCanvas() {
    const rect = stage.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    canvas.width = Math.max(1, Math.round(rect.width * dpr));
    canvas.height = Math.max(1, Math.round(rect.height * dpr));
    canvas._dpr = dpr;
    canvas._w = rect.width;
    canvas._h = rect.height;
    scheduleDraw();
  }

  const ro = new ResizeObserver(resizeCanvas);
  ro.observe(stage);
  resizeCanvas();

  function toScreen(wx, wy) {
    return { x: wx * cam.z + cam.x, y: wy * cam.z + cam.y };
  }
  function toWorld(sx, sy) {
    return { x: (sx - cam.x) / cam.z, y: (sy - cam.y) / cam.z };
  }
  function stageCoords(e) {
    const r = canvas.getBoundingClientRect();
    return { sx: e.clientX - r.left, sy: e.clientY - r.top };
  }

  function pushUndo(entry) {
    undoStack.push(entry);
    if (undoStack.length > 40) undoStack.shift();
    undoBtn.disabled = undoStack.length === 0;
  }

  async function doUndo() {
    const entry = undoStack.pop();
    undoBtn.disabled = undoStack.length === 0;
    if (!entry) return;
    try {
      if (entry.type === "create") {
        if (selectedId === entry.eid) selectElement(null);
        await remove(spaceRef(sid, `wb/${pid}/el/${entry.eid}`));
      } else if (entry.type === "delete") {
        await set(spaceRef(sid, `wb/${pid}/el/${entry.eid}`), entry.data);
      } else if (entry.type === "update") {
        await set(spaceRef(sid, `wb/${pid}/el/${entry.eid}`), entry.prev);
      }
    } catch {
      showToast("Rückgängig fehlgeschlagen.");
    }
  }

  function selectElement(eid) {
    selectedId = eid;
    delSelBtn.hidden = !eid;
    renderSubbar();
    scheduleDraw();
  }

  async function deleteSelected() {
    if (!selectedId) return;
    const prev = elements.get(selectedId);
    const eid = selectedId;
    selectElement(null);
    if (prev) pushUndo({ type: "delete", eid, data: { ...prev } });
    try {
      await remove(spaceRef(sid, `wb/${pid}/el/${eid}`));
    } catch {
      showToast("Löschen fehlgeschlagen.");
    }
  }

  function renderToolbar() {
    toolbarEl.innerHTML = "";
    TOOLS.forEach((t, idx) => {
      if (idx === 2 || idx === 4 || idx === 8) {
        const sep = document.createElement("div");
        sep.className = "wb-sep";
        toolbarEl.appendChild(sep);
      }
      const b = document.createElement("button");
      b.type = "button";
      b.className = "wb-tool" + (tool === t.id ? " on" : "");
      b.dataset.tool = t.id;
      b.title = t.label;
      b.innerHTML = `<svg viewBox="0 0 24 24">${t.svg}</svg><span>${t.label}</span>`;
      b.addEventListener("click", () => {
        if (t.id === "image") {
          imgInput.click();
          return;
        }
        tool = t.id;
        if (tool !== "select") selectElement(null);
        renderToolbar();
        renderSubbar();
        updateCursorStyle();
      });
      toolbarEl.appendChild(b);
    });
  }

  function renderSubbar() {
    const selEl = selectedId ? elements.get(selectedId) : null;
    const showColor = ["pen", "rect", "ellipse", "line", "arrow", "text", "note"].includes(tool) || (tool === "select" && selEl && selEl.t !== "image");
    const showWidth = ["pen", "rect", "ellipse", "line", "arrow"].includes(tool) || (tool === "select" && selEl && ["path", "rect", "ellipse", "line", "arrow"].includes(selEl.t));

    if (!showColor && !showWidth) {
      subbarEl.hidden = true;
      return;
    }
    subbarEl.hidden = false;
    subbarEl.innerHTML = "";
    const curColor = selEl ? selEl.c : color;
    const curW = selEl ? (selEl.sw || 5) : strokeWidth;

    if (showColor) {
      WB_COLORS.forEach((c) => {
        const sw = document.createElement("button");
        sw.type = "button";
        sw.className = "wb-swatch" + (c === curColor ? " on" : "");
        sw.style.background = c;
        sw.title = c;
        sw.addEventListener("click", async () => {
          color = c;
          if (selEl && selectedId) {
            const prev = { ...selEl };
            const next = { ...selEl, c };
            elements.set(selectedId, next);
            pushUndo({ type: "update", eid: selectedId, prev, next });
            scheduleDraw();
            update(spaceRef(sid, `wb/${pid}/el/${selectedId}`), { c }).catch(() => {});
          }
          renderSubbar();
        });
        subbarEl.appendChild(sw);
      });
    }

    if (showWidth) {
      WIDTHS.forEach((w) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "wb-width" + (w === curW ? " on" : "");
        b.title = `Strichstärke ${w}`;
        const px = w === 2 ? 4 : w === 5 ? 8 : 13;
        b.innerHTML = `<i style="width:${px}px;height:${px}px"></i>`;
        b.addEventListener("click", async () => {
          strokeWidth = w;
          if (selEl && selectedId) {
            const prev = { ...selEl };
            const next = { ...selEl, sw: w };
            elements.set(selectedId, next);
            pushUndo({ type: "update", eid: selectedId, prev, next });
            scheduleDraw();
            update(spaceRef(sid, `wb/${pid}/el/${selectedId}`), { sw: w }).catch(() => {});
          }
          renderSubbar();
        });
        subbarEl.appendChild(b);
      });
    }
  }

  function updateCursorStyle() {
    if (spaceDown || tool === "hand") canvas.style.cursor = "grab";
    else if (tool === "select") canvas.style.cursor = "default";
    else if (tool === "text") canvas.style.cursor = "text";
    else canvas.style.cursor = "crosshair";
  }

  function closeInlineEditor(commit) {
    if (!inlineEditor) return;
    const ed = inlineEditor;
    inlineEditor = null;
    const val = ed.ta.value.trim();
    ed.ta.remove();
    if (!commit) return;

    if (ed.eid) {
      const prev = elements.get(ed.eid);
      if (!prev) return;
      if (!val && prev.t === "text") {
        pushUndo({ type: "delete", eid: ed.eid, data: { ...prev } });
        remove(spaceRef(sid, `wb/${pid}/el/${ed.eid}`)).catch(() => {});
      } else {
        const w = prev.t === "text" ? Math.max(120, Math.min(480, ed.ta.scrollWidth / cam.z + 16)) : prev.w;
        const h = prev.t === "text" ? Math.max(40, ed.ta.scrollHeight / cam.z + 8) : prev.h;
        const next = { ...prev, text: val, w: round1(w), h: round1(h), ts: Date.now() };
        elements.set(ed.eid, next);
        pushUndo({ type: "update", eid: ed.eid, prev: { ...prev }, next });
        update(spaceRef(sid, `wb/${pid}/el/${ed.eid}`), { text: val, w: next.w, h: next.h, ts: serverTimestamp() }).catch(() => {});
        scheduleDraw();
      }
    } else if (val || ed.kind === "note") {
      const newRef = push(spaceRef(sid, `wb/${pid}/el`));
      const data = ed.kind === "note"
        ? {
            t: "note", x: round1(ed.wx), y: round1(ed.wy), w: 200, h: 200,
            c: ed.c, text: val, z: Date.now(), by: session.nameKey, ts: serverTimestamp()
          }
        : {
            t: "text", x: round1(ed.wx), y: round1(ed.wy),
            w: round1(Math.max(140, ed.ta.scrollWidth / cam.z + 16)),
            h: round1(Math.max(36, ed.ta.scrollHeight / cam.z + 8)),
            c: ed.c, fs: 20, text: val, z: Date.now(), by: session.nameKey, ts: serverTimestamp()
          };
      set(newRef, data).catch(() => showToast("Speichern fehlgeschlagen."));
      pushUndo({ type: "create", eid: newRef.key });
    }
  }

  function openInlineEditor({ eid = null, kind = "text", wx, wy, w = 200, h = 44, c, initialText = "" }) {
    closeInlineEditor(true);
    const ta = document.createElement("textarea");
    ta.className = "wb-inline-edit";
    const sc = toScreen(wx, wy);
    ta.style.left = Math.max(8, Math.min((canvas._w || 400) - 220, sc.x)) + "px";
    ta.style.top = Math.max(8, Math.min((canvas._h || 400) - 160, sc.y)) + "px";
    ta.style.width = Math.max(160, w * cam.z) + "px";
    ta.style.minHeight = Math.max(kind === "note" ? 160 : 44, h * cam.z) + "px";
    ta.style.fontSize = Math.max(14, (kind === "note" ? 16 : 20) * cam.z) + "px";
    if (kind === "note") {
      ta.style.background = c;
      ta.style.color = textColorFor(c);
    }
    ta.placeholder = kind === "note" ? "Notiz schreiben …" : "Text eingeben …";
    ta.value = initialText;
    stage.appendChild(ta);

    inlineEditor = { eid, kind, wx, wy, c, ta };
    ta.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { e.preventDefault(); closeInlineEditor(false); }
      else if (e.key === "Enter" && !e.shiftKey && kind === "text") { e.preventDefault(); closeInlineEditor(true); }
    });
    ta.addEventListener("blur", () => closeInlineEditor(true));
    setTimeout(() => ta.focus(), 20);
  }

  function sortedElements() {
    return Array.from(elements.entries())
      .map(([id, el]) => ({ id, ...el }))
      .sort((a, b) => (a.z || 0) - (b.z || 0));
  }

  function topElementAt(wx, wy) {
    const tol = 10 / cam.z;
    const list = sortedElements();
    for (let i = list.length - 1; i >= 0; i--) {
      if (hitTest(list[i], wx, wy, tol)) return list[i];
    }
    return null;
  }

  function eraseAt(wx, wy) {
    const tol = 10 / cam.z;
    for (const [eid, el] of Array.from(elements.entries())) {
      if (hitTest(el, wx, wy, tol)) {
        elements.delete(eid);
        if (selectedId === eid) selectElement(null);
        pushUndo({ type: "delete", eid, data: { ...el } });
        remove(spaceRef(sid, `wb/${pid}/el/${eid}`)).catch(() => {});
        scheduleDraw();
      }
    }
  }

  function drawElement(el, id) {
    g.save();
    if (el.t === "path") {
      const pts = el.pts || [];
      if (pts.length >= 2) {
        g.strokeStyle = el.c || "#1e2a44";
        g.lineWidth = el.sw || 4;
        g.lineCap = "round";
        g.lineJoin = "round";
        g.beginPath();
        g.moveTo(pts[0], pts[1]);
        if (pts.length === 2) {
          g.lineTo(pts[0] + 0.01, pts[1] + 0.01);
        } else {
          for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
        }
        g.stroke();
      }
    } else if (el.t === "rect") {
      g.strokeStyle = el.c || "#1e2a44";
      g.lineWidth = el.sw || 4;
      g.lineJoin = "round";
      g.strokeRect(el.x, el.y, el.w, el.h);
    } else if (el.t === "ellipse") {
      g.strokeStyle = el.c || "#1e2a44";
      g.lineWidth = el.sw || 4;
      g.beginPath();
      g.ellipse(el.x + el.w / 2, el.y + el.h / 2, Math.abs(el.w) / 2, Math.abs(el.h) / 2, 0, 0, Math.PI * 2);
      g.stroke();
    } else if (el.t === "line" || el.t === "arrow") {
      const x1 = el.x || 0, y1 = el.y || 0;
      const x2 = x1 + (el.w || 0), y2 = y1 + (el.h || 0);
      const sw = el.sw || 4;
      g.strokeStyle = el.c || "#1e2a44";
      g.fillStyle = el.c || "#1e2a44";
      g.lineWidth = sw;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(x1, y1);
      g.lineTo(x2, y2);
      g.stroke();
      if (el.t === "arrow") {
        const ang = Math.atan2(y2 - y1, x2 - x1);
        const head = Math.max(12, sw * 3);
        g.beginPath();
        g.moveTo(x2, y2);
        g.lineTo(x2 - head * Math.cos(ang - Math.PI / 6), y2 - head * Math.sin(ang - Math.PI / 6));
        g.lineTo(x2 - head * Math.cos(ang + Math.PI / 6), y2 - head * Math.sin(ang + Math.PI / 6));
        g.closePath();
        g.fill();
      }
    } else if (el.t === "note") {
      const x = el.x || 0, y = el.y || 0, w = el.w || 200, h = el.h || 200;
      const bg = el.c || "#c9a227";
      g.shadowColor = "rgba(0,0,0,0.16)";
      g.shadowBlur = 12;
      g.shadowOffsetY = 4;
      g.fillStyle = bg;
      g.beginPath();
      g.roundRect ? g.roundRect(x, y, w, h, 10) : g.rect(x, y, w, h);
      g.fill();
      g.shadowColor = "transparent";
      g.fillStyle = textColorFor(bg);
      g.font = "600 16px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
      g.textBaseline = "top";
      const pad = 14;
      const lines = wrapLines(g, el.text || "", Math.max(40, w - pad * 2));
      const lh = 22;
      lines.forEach((line, idx) => {
        if (pad + (idx + 1) * lh <= h - 8) g.fillText(line, x + pad, y + pad + idx * lh);
      });
    } else if (el.t === "text") {
      const fs = el.fs || 20;
      g.fillStyle = el.c || "#1e2a44";
      g.font = `600 ${fs}px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`;
      g.textBaseline = "top";
      const lines = String(el.text || "").split("\n");
      lines.forEach((line, idx) => g.fillText(line, el.x || 0, (el.y || 0) + idx * (fs * 1.3)));
    } else if (el.t === "image" && el.src) {
      let entry = imgCache.get(id);
      if (!entry || entry.src !== el.src) {
        const im = new Image();
        im.onload = () => scheduleDraw();
        im.src = el.src;
        entry = { src: el.src, img: im };
        imgCache.set(id, entry);
      }
      if (entry.img.complete && entry.img.naturalWidth > 0) {
        g.drawImage(entry.img, el.x || 0, el.y || 0, el.w || 200, el.h || 200);
      } else {
        g.fillStyle = "rgba(140,160,190,0.2)";
        g.fillRect(el.x || 0, el.y || 0, el.w || 200, el.h || 200);
      }
    }
    g.restore();
  }

  function drawGrid() {
    const step = 32 * cam.z;
    if (step < 10) return;
    const w = canvas._w || 800, h = canvas._h || 600;
    const ox = ((cam.x % step) + step) % step;
    const oy = ((cam.y % step) + step) % step;
    const isDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    g.fillStyle = isDark ? "rgba(147,165,191,0.16)" : "rgba(94,109,132,0.18)";
    for (let x = ox; x < w; x += step) {
      for (let y = oy; y < h; y += step) {
        g.fillRect(x - 1, y - 1, 2, 2);
      }
    }
  }

  function drawSelectionBox(el) {
    const b = getBox(el);
    g.save();
    g.strokeStyle = "#3b6fd8";
    g.lineWidth = 1.5 / cam.z;
    g.setLineDash([6 / cam.z, 4 / cam.z]);
    g.strokeRect(b.x - 4 / cam.z, b.y - 4 / cam.z, b.w + 8 / cam.z, b.h + 8 / cam.z);
    g.setLineDash([]);
    if (el.t !== "path") {
      const hs = 10 / cam.z;
      const hx = (el.t === "line" || el.t === "arrow") ? (el.x + el.w) : (b.x + b.w);
      const hy = (el.t === "line" || el.t === "arrow") ? (el.y + el.h) : (b.y + b.h);
      g.fillStyle = "#ffffff";
      g.strokeStyle = "#3b6fd8";
      g.lineWidth = 2 / cam.z;
      g.fillRect(hx - hs / 2, hy - hs / 2, hs, hs);
      g.strokeRect(hx - hs / 2, hy - hs / 2, hs, hs);
    }
    g.restore();
  }

  function draw() {
    const dpr = canvas._dpr || 1;
    const w = canvas._w || 800, h = canvas._h || 600;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);

    drawGrid();

    g.save();
    g.translate(cam.x, cam.y);
    g.scale(cam.z, cam.z);

    for (const item of sortedElements()) {
      drawElement(item, item.id);
    }

    for (const [cid, st] of Object.entries(liveStrokes)) {
      if (cid === CLIENT_ID || !st?.pts) continue;
      drawElement({ t: "path", pts: st.pts, c: st.c, sw: st.sw }, "live-" + cid);
    }

    if (draftEl) drawElement(draftEl, "draft");

    if (selectedId && elements.has(selectedId)) {
      drawSelectionBox(elements.get(selectedId));
    }

    g.restore();
    zoomLbl.textContent = Math.round(cam.z * 100) + " %";
    renderCursors();
  }

  function renderCursors() {
    const now = Date.now();
    cursorsEl.innerHTML = "";
    for (const [cid, c] of Object.entries(cursors)) {
      if (cid === CLIENT_ID || !c || typeof c.x !== "number") continue;
      if (c.ts && now - c.ts > 12000) continue;
      const sc = toScreen(c.x, c.y);
      const tag = document.createElement("div");
      tag.className = "wb-cursor";
      tag.style.left = sc.x + "px";
      tag.style.top = sc.y + "px";
      tag.style.background = c.color || "#3b6fd8";
      tag.textContent = "↖ " + (c.name || "Gast");
      cursorsEl.appendChild(tag);
    }
  }

  function fitAll() {
    if (!elements.size) {
      cam.x = 0; cam.y = 0; cam.z = 1;
      scheduleDraw();
      return;
    }
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const el of elements.values()) {
      const b = getBox(el);
      if (b.x < minX) minX = b.x;
      if (b.y < minY) minY = b.y;
      if (b.x + b.w > maxX) maxX = b.x + b.w;
      if (b.y + b.h > maxY) maxY = b.y + b.h;
    }
    const w = canvas._w || 800, h = canvas._h || 600;
    const bw = Math.max(80, maxX - minX);
    const bh = Math.max(80, maxY - minY);
    const pad = 80;
    cam.z = Math.max(0.2, Math.min(2, Math.min((w - pad) / bw, (h - pad) / bh)));
    cam.x = w / 2 - (minX + bw / 2) * cam.z;
    cam.y = h / 2 - (minY + bh / 2) * cam.z;
    scheduleDraw();
  }

  function sendCursor(wx, wy) {
    const now = Date.now();
    if (now - lastCursorSent < 100) return;
    lastCursorSent = now;
    set(cursorRef, {
      name: session.name,
      color: session.color,
      x: round1(wx),
      y: round1(wy),
      ts: now
    }).catch(() => {});
  }

  function sendLiveStroke(pts) {
    const now = Date.now();
    if (now - lastLiveSent < 68) return;
    lastLiveSent = now;
    set(liveRef, { name: session.name, c: color, sw: strokeWidth, pts }).catch(() => {});
  }

  let lastTap = { time: 0, eid: null };

  canvas.addEventListener("pointerdown", (e) => {
    if (inlineEditor) {
      closeInlineEditor(true);
      return;
    }
    canvas.setPointerCapture(e.pointerId);
    const { sx, sy } = stageCoords(e);
    activePointers.set(e.pointerId, { sx, sy });

    if (activePointers.size === 2) {
      // Zwei Finger: Pinch-Zoom & Pan, laufende Einzelaktion abbrechen
      if (interaction?.kind === "pen") remove(liveRef).catch(() => {});
      interaction = null;
      draftEl = null;
      const pts = Array.from(activePointers.values());
      const cx = (pts[0].sx + pts[1].sx) / 2;
      const cy = (pts[0].sy + pts[1].sy) / 2;
      const dist = Math.hypot(pts[1].sx - pts[0].sx, pts[1].sy - pts[0].sy);
      pinchStart = { cx, cy, dist, camX: cam.x, camY: cam.y, camZ: cam.z };
      scheduleDraw();
      return;
    }

    const { x: wx, y: wy } = toWorld(sx, sy);

    if (spaceDown || tool === "hand" || e.button === 1) {
      interaction = { kind: "pan", sx, sy, camX: cam.x, camY: cam.y };
      canvas.style.cursor = "grabbing";
      return;
    }

    if (tool === "pen") {
      const pts = [round1(wx), round1(wy)];
      draftEl = { t: "path", pts, c: color, sw: strokeWidth };
      interaction = { kind: "pen", pts };
      sendLiveStroke(pts);
      scheduleDraw();
      return;
    }

    if (tool === "eraser") {
      interaction = { kind: "eraser" };
      eraseAt(wx, wy);
      return;
    }

    if (["rect", "ellipse", "line", "arrow"].includes(tool)) {
      draftEl = { t: tool, x: round1(wx), y: round1(wy), w: 0, h: 0, c: color, sw: strokeWidth };
      interaction = { kind: "shape", sx0: wx, sy0: wy };
      scheduleDraw();
      return;
    }

    if (tool === "text") {
      openInlineEditor({ kind: "text", wx, wy, c: color });
      return;
    }

    if (tool === "note") {
      const noteColor = (color === "#1e2a44" || color === "#ffffff") ? "#c9a227" : color;
      openInlineEditor({ kind: "note", wx: wx - 100, wy: wy - 100, w: 200, h: 200, c: noteColor });
      return;
    }

    if (tool === "select") {
      // Prüfe zuerst Resize-Griff des ausgewählten Elements
      if (selectedId && elements.has(selectedId)) {
        const cur = elements.get(selectedId);
        if (cur.t !== "path") {
          const b = getBox(cur);
          const hx = (cur.t === "line" || cur.t === "arrow") ? (cur.x + cur.w) : (b.x + b.w);
          const hy = (cur.t === "line" || cur.t === "arrow") ? (cur.y + cur.h) : (b.y + b.h);
          if (Math.hypot(wx - hx, wy - hy) <= 14 / cam.z) {
            interaction = { kind: "resize", eid: selectedId, prev: { ...cur }, wx0: wx, wy0: wy };
            return;
          }
        }
      }

      const hit = topElementAt(wx, wy);
      if (hit) {
        const now = Date.now();
        if (lastTap.eid === hit.id && now - lastTap.time < 360 && (hit.t === "text" || hit.t === "note")) {
          openInlineEditor({
            eid: hit.id, kind: hit.t, wx: hit.x, wy: hit.y,
            w: hit.w || 200, h: hit.h || 200, c: hit.c, initialText: hit.text || ""
          });
          lastTap = { time: 0, eid: null };
          return;
        }
        lastTap = { time: now, eid: hit.id };
        selectElement(hit.id);
        const orig = elements.get(hit.id);
        interaction = {
          kind: "move",
          eid: hit.id,
          prev: { ...orig, pts: orig.pts ? orig.pts.slice() : undefined },
          wx0: wx,
          wy0: wy,
          moved: false
        };
      } else {
        selectElement(null);
      }
    }
  });

  canvas.addEventListener("pointermove", (e) => {
    const { sx, sy } = stageCoords(e);
    if (activePointers.has(e.pointerId)) {
      activePointers.set(e.pointerId, { sx, sy });
    }

    if (activePointers.size === 2 && pinchStart) {
      const pts = Array.from(activePointers.values());
      const cx = (pts[0].sx + pts[1].sx) / 2;
      const cy = (pts[0].sy + pts[1].sy) / 2;
      const dist = Math.max(10, Math.hypot(pts[1].sx - pts[0].sx, pts[1].sy - pts[0].sy));
      const nz = Math.max(0.2, Math.min(4, pinchStart.camZ * (dist / pinchStart.dist)));
      const worldX = (pinchStart.cx - pinchStart.camX) / pinchStart.camZ;
      const worldY = (pinchStart.cy - pinchStart.camY) / pinchStart.camZ;
      cam.z = nz;
      cam.x = cx - worldX * nz;
      cam.y = cy - worldY * nz;
      scheduleDraw();
      return;
    }

    const { x: wx, y: wy } = toWorld(sx, sy);
    sendCursor(wx, wy);

    if (!interaction) return;

    if (interaction.kind === "pan") {
      cam.x = interaction.camX + (sx - interaction.sx);
      cam.y = interaction.camY + (sy - interaction.sy);
      scheduleDraw();
    } else if (interaction.kind === "pen") {
      const pts = interaction.pts;
      const lx = pts[pts.length - 2], ly = pts[pts.length - 1];
      if (Math.hypot(wx - lx, wy - ly) >= 1.8 / cam.z) {
        pts.push(round1(wx), round1(wy));
        sendLiveStroke(pts);
        scheduleDraw();
      }
    } else if (interaction.kind === "eraser") {
      eraseAt(wx, wy);
    } else if (interaction.kind === "shape") {
      const x0 = interaction.sx0, y0 = interaction.sy0;
      if (tool === "line" || tool === "arrow") {
        draftEl.x = round1(x0);
        draftEl.y = round1(y0);
        draftEl.w = round1(wx - x0);
        draftEl.h = round1(wy - y0);
      } else {
        draftEl.x = round1(Math.min(x0, wx));
        draftEl.y = round1(Math.min(y0, wy));
        draftEl.w = round1(Math.abs(wx - x0));
        draftEl.h = round1(Math.abs(wy - y0));
      }
      scheduleDraw();
    } else if (interaction.kind === "move") {
      const dx = wx - interaction.wx0, dy = wy - interaction.wy0;
      if (Math.hypot(dx, dy) > 1) interaction.moved = true;
      const prev = interaction.prev;
      const cur = elements.get(interaction.eid);
      if (!cur) return;
      if (prev.t === "path") {
        const movedPts = [];
        for (let i = 0; i < prev.pts.length; i += 2) {
          movedPts.push(round1(prev.pts[i] + dx), round1(prev.pts[i + 1] + dy));
        }
        elements.set(interaction.eid, { ...cur, pts: movedPts });
      } else {
        elements.set(interaction.eid, { ...cur, x: round1((prev.x || 0) + dx), y: round1((prev.y || 0) + dy) });
      }
      scheduleDraw();
      const now = Date.now();
      if (now - lastDragSent >= 125) {
        lastDragSent = now;
        const latest = elements.get(interaction.eid);
        const patch = latest.t === "path" ? { pts: latest.pts } : { x: latest.x, y: latest.y };
        update(spaceRef(sid, `wb/${pid}/el/${interaction.eid}`), patch).catch(() => {});
      }
    } else if (interaction.kind === "resize") {
      const prev = interaction.prev;
      const cur = elements.get(interaction.eid);
      if (!cur) return;
      const dx = wx - interaction.wx0, dy = wy - interaction.wy0;
      let nw = (prev.w || 0) + dx;
      let nh = (prev.h || 0) + dy;
      if (prev.t !== "line" && prev.t !== "arrow") {
        nw = Math.max(24, nw);
        nh = Math.max(24, nh);
      }
      elements.set(interaction.eid, { ...cur, w: round1(nw), h: round1(nh) });
      scheduleDraw();
    }
  });

  async function endPointer(e) {
    activePointers.delete(e.pointerId);
    if (activePointers.size < 2) pinchStart = null;
    if (!interaction) return;

    const act = interaction;
    interaction = null;
    updateCursorStyle();

    if (act.kind === "pen") {
      remove(liveRef).catch(() => {});
      const elData = {
        t: "path", pts: act.pts, c: color, sw: strokeWidth,
        z: Date.now(), by: session.nameKey, ts: serverTimestamp()
      };
      draftEl = null;
      const newRef = push(spaceRef(sid, `wb/${pid}/el`));
      elements.set(newRef.key, elData);
      pushUndo({ type: "create", eid: newRef.key });
      scheduleDraw();
      set(newRef, elData).catch(() => showToast("Strich konnte nicht gespeichert werden."));
    } else if (act.kind === "shape") {
      const elData = draftEl;
      draftEl = null;
      const len = Math.hypot(elData.w || 0, elData.h || 0);
      if (len >= 4) {
        const payload = { ...elData, z: Date.now(), by: session.nameKey, ts: serverTimestamp() };
        const newRef = push(spaceRef(sid, `wb/${pid}/el`));
        elements.set(newRef.key, payload);
        pushUndo({ type: "create", eid: newRef.key });
        set(newRef, payload).catch(() => showToast("Form konnte nicht gespeichert werden."));
      }
      scheduleDraw();
    } else if (act.kind === "move" && act.moved) {
      const cur = elements.get(act.eid);
      if (cur) {
        pushUndo({ type: "update", eid: act.eid, prev: act.prev, next: { ...cur } });
        const patch = cur.t === "path" ? { pts: cur.pts, ts: serverTimestamp() } : { x: cur.x, y: cur.y, ts: serverTimestamp() };
        update(spaceRef(sid, `wb/${pid}/el/${act.eid}`), patch).catch(() => {});
      }
    } else if (act.kind === "resize") {
      const cur = elements.get(act.eid);
      if (cur) {
        pushUndo({ type: "update", eid: act.eid, prev: act.prev, next: { ...cur } });
        update(spaceRef(sid, `wb/${pid}/el/${act.eid}`), { w: cur.w, h: cur.h, ts: serverTimestamp() }).catch(() => {});
      }
    }
  }

  canvas.addEventListener("pointerup", endPointer);
  canvas.addEventListener("pointercancel", endPointer);

  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    const { sx, sy } = stageCoords(e);
    if (e.ctrlKey || e.metaKey) {
      const factor = Math.exp(-e.deltaY * 0.004);
      const nz = Math.max(0.2, Math.min(4, cam.z * factor));
      const wx = (sx - cam.x) / cam.z;
      const wy = (sy - cam.y) / cam.z;
      cam.z = nz;
      cam.x = sx - wx * nz;
      cam.y = sy - wy * nz;
    } else {
      cam.x -= e.deltaX;
      cam.y -= e.deltaY;
    }
    scheduleDraw();
  }, { passive: false });

  imgInput.addEventListener("change", async () => {
    const file = imgInput.files && imgInput.files[0];
    imgInput.value = "";
    if (!file) return;
    try {
      const { src, w, h } = await compressImage(file);
      const maxDraw = 420;
      const sc = Math.min(1, maxDraw / Math.max(w, h));
      const dw = round1(w * sc), dh = round1(h * sc);
      const center = toWorld((canvas._w || 800) / 2, (canvas._h || 600) / 2);
      const elData = {
        t: "image",
        x: round1(center.x - dw / 2),
        y: round1(center.y - dh / 2),
        w: dw,
        h: dh,
        src,
        z: Date.now(),
        by: session.nameKey,
        ts: serverTimestamp()
      };
      const newRef = push(spaceRef(sid, `wb/${pid}/el`));
      elements.set(newRef.key, elData);
      pushUndo({ type: "create", eid: newRef.key });
      scheduleDraw();
      await set(newRef, elData);
    } catch (err) {
      showToast(err.message || "Foto konnte nicht eingefügt werden.");
    }
  });

  function onKeyDown(e) {
    const tag = document.activeElement?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    if (e.code === "Space" && !spaceDown) {
      e.preventDefault();
      spaceDown = true;
      updateCursorStyle();
    } else if ((e.key === "Delete" || e.key === "Backspace") && selectedId) {
      e.preventDefault();
      deleteSelected();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
      e.preventDefault();
      doUndo();
    }
  }
  function onKeyUp(e) {
    if (e.code === "Space") {
      spaceDown = false;
      updateCursorStyle();
    }
  }
  document.addEventListener("keydown", onKeyDown);
  document.addEventListener("keyup", onKeyUp);

  undoBtn.addEventListener("click", doUndo);
  delSelBtn.addEventListener("click", deleteSelected);
  document.getElementById("wbFit").addEventListener("click", fitAll);
  zoomLbl.addEventListener("click", () => { cam.z = 1; cam.x = 0; cam.y = 0; scheduleDraw(); });
  document.getElementById("wbClear").addEventListener("click", async () => {
    if (!confirm("Das gesamte Whiteboard dieses Projekts leeren?")) return;
    if (!confirm("Wirklich alle Zeichnungen, Notizen und Fotos löschen?")) return;
    selectElement(null);
    elements.clear();
    scheduleDraw();
    try {
      await remove(spaceRef(sid, `wb/${pid}/el`));
      showToast("Whiteboard geleert.");
    } catch {
      showToast("Leeren fehlgeschlagen.");
    }
  });

  const elRef = spaceRef(sid, `wb/${pid}/el`);
  const unsubAdd = onChildAdded(elRef, (s) => { elements.set(s.key, s.val()); scheduleDraw(); });
  const unsubChg = onChildChanged(elRef, (s) => { elements.set(s.key, s.val()); scheduleDraw(); });
  const unsubRem = onChildRemoved(elRef, (s) => {
    elements.delete(s.key);
    imgCache.delete(s.key);
    if (selectedId === s.key) selectElement(null);
    scheduleDraw();
  });
  const unsubLive = onValue(spaceRef(sid, `wb/${pid}/live`), (s) => {
    liveStrokes = s.val() || {};
    scheduleDraw();
  });
  const unsubCur = onValue(spaceRef(sid, `wb/${pid}/cursors`), (s) => {
    cursors = s.val() || {};
    renderCursors();
  });
  const curPruneTimer = setInterval(renderCursors, 4000);

  renderToolbar();
  renderSubbar();
  syncPermissions();
  updateCursorStyle();

  return {
    refresh() {
      syncPermissions();
    },
    destroy() {
      document.body.classList.remove("is-wb");
      closeInlineEditor(false);
      ro.disconnect();
      clearInterval(curPruneTimer);
      if (rafId) cancelAnimationFrame(rafId);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("keyup", onKeyUp);
      unsubAdd();
      unsubChg();
      unsubRem();
      unsubLive();
      unsubCur();
      remove(liveRef).catch(() => {});
      remove(cursorRef).catch(() => {});
    }
  };
}
