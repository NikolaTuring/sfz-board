import {
  PALETTE,
  PALETTE_NAMES,
  LEITUNG_CODE_PREFIX,
  checkAdminPassword,
  esc,
  normCode,
  hashSpaceId,
  normNameKey,
  colorForName,
  todayLocal,
  sortedColumns,
  spaceRef,
  watchConnected,
  onValue,
  get,
  set,
  update,
  push,
  serverTimestamp
} from "./db.js?v=4";
import { mountBoard } from "./board.js?v=4";
import { mountMine } from "./mine.js?v=4";
import { mountWhiteboard } from "./whiteboard.js?v=4";
import { mountAdmin } from "./admin.js?v=4";

const SESSION_KEY = "sfzb-session";
const PREV_SESSION_KEY = "sfzb-prev-session";
const ADMIN_SESSION_KEY = "sfzb-admin-sid";
const ALIVE_KEY = "sfzb-alive";
const LEITUNG_CODE = `${LEITUNG_CODE_PREFIX}SFZ2020`;
const DEFAULT_SETTINGS = {
  adminOnlyDelete: true,
  adminOnlyClearWb: true,
  adminOnlyCreate: false
};

const mainEl = document.getElementById("main");
const topbarEl = document.getElementById("topbar");
const tbBack = document.getElementById("tbBack");
const tbSpace = document.getElementById("tbSpace");
const tbAdminBadge = document.getElementById("tbAdminBadge");
const tbPresence = document.getElementById("tbPresence");
const tbAdminBtn = document.getElementById("tbAdminBtn");
const tbLogoutBtn = document.getElementById("tbLogoutBtn");
const tbUserBtn = document.getElementById("tbUserBtn");
const tbMenu = document.getElementById("tbMenu");
const actAdminLogout = document.getElementById("actAdminLogout");
const offlineBanner = document.getElementById("offlineBanner");
const modalRoot = document.getElementById("modalRoot");
const toastEl = document.getElementById("toast");

let session = null;
let isAdmin = false;
let projectsMap = {};
let projectsLoaded = false;
let cardsByProj = {};
let membersMap = {};
let spaceSettings = {};
let unsubs = [];
let activeView = null;
let currentRouteKey = "";
let toastTimer = null;

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, 2800);
}

function purgeLegacyLocalStorage() {
  try {
    localStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(PREV_SESSION_KEY);
  } catch {}
}

function clearClientState() {
  try {
    sessionStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(PREV_SESSION_KEY);
    sessionStorage.removeItem(ADMIN_SESSION_KEY);
    sessionStorage.removeItem(ALIVE_KEY);
  } catch {}
  purgeLegacyLocalStorage();
}

function markAlive() {
  try {
    if (session) sessionStorage.setItem(ALIVE_KEY, String(Date.now()));
  } catch {}
}

function loadSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw);
    if (s && /^[a-f0-9]{64}$/.test(s.sid) && s.name) {
      return {
        sid: s.sid,
        code: s.code || "",
        name: s.name,
        nameKey: s.nameKey || normNameKey(s.name),
        color: s.color || colorForName(normNameKey(s.name))
      };
    }
  } catch {}
  return null;
}

function saveSession(s) {
  session = s;
  try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(s)); } catch {}
  markAlive();
}

function loadPrevSession() {
  try {
    const raw = sessionStorage.getItem(PREV_SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw);
    return s && /^[a-f0-9]{64}$/.test(s.sid) && s.name ? s : null;
  } catch {
    return null;
  }
}

function savePrevSession(s) {
  try {
    if (s) sessionStorage.setItem(PREV_SESSION_KEY, JSON.stringify(s));
    else sessionStorage.removeItem(PREV_SESSION_KEY);
  } catch {}
}

function setAdminState(active) {
  isAdmin = !!active;
  try {
    if (isAdmin && session?.sid) sessionStorage.setItem(ADMIN_SESSION_KEY, session.sid);
    else sessionStorage.removeItem(ADMIN_SESSION_KEY);
  } catch {}
}

function restoreAdminForSession(s) {
  try {
    isAdmin = !!(s?.sid && sessionStorage.getItem(ADMIN_SESSION_KEY) === s.sid);
  } catch {
    isAdmin = false;
  }
}

function getSettings() {
  return { ...DEFAULT_SETTINGS, ...(spaceSettings || {}) };
}

function isLeitungSession(s = session) {
  return !!(s && s.code && s.code.startsWith(LEITUNG_CODE_PREFIX));
}

function canCreateProject() {
  return isAdmin || !getSettings().adminOnlyCreate;
}

function canDeleteProject() {
  return isAdmin || !getSettings().adminOnlyDelete;
}

function canClearWb() {
  return isAdmin || !getSettings().adminOnlyClearWb;
}

function clearSubscriptions() {
  unsubs.forEach((u) => { try { u(); } catch {} });
  unsubs = [];
}

function unmountView() {
  if (activeView && activeView.destroy) {
    try { activeView.destroy(); } catch {}
  }
  activeView = null;
  currentRouteKey = "";
}

function parseRoute() {
  const h = (location.hash || "#/").replace(/^#/, "");
  if (h === "/meine") return { name: "mine" };
  if (h === "/admin") return { name: "admin" };
  const wb = h.match(/^\/p\/([^/]+)\/wb$/);
  if (wb) return { name: "wb", pid: decodeURIComponent(wb[1]) };
  const brd = h.match(/^\/p\/([^/]+)$/);
  if (brd) return { name: "board", pid: decodeURIComponent(brd[1]) };
  return { name: "dash" };
}

function updateTopbar(route) {
  if (!session) {
    topbarEl.hidden = true;
    return;
  }
  topbarEl.hidden = false;
  tbBack.hidden = route.name === "dash";
  const leitung = isLeitungSession();
  tbSpace.textContent = leitung ? "🔒 Leitungsraum" : (session.code ? `Code: ${session.code}` : "Raum aktiv");
  tbSpace.classList.toggle("leitung", leitung);
  tbSpace.hidden = !session.code;
  tbAdminBadge.hidden = !isAdmin;
  tbAdminBtn.textContent = isAdmin ? "Verwaltung" : "🔒 Admin";
  actAdminLogout.hidden = !isAdmin;

  tbUserBtn.innerHTML = `<span class="udot" style="--uc:${esc(session.color)}"></span><span>${esc(session.name)}</span> ▾`;
  document.querySelectorAll("#tbNav a[data-nav]").forEach((a) => {
    const isDash = a.dataset.nav === "dash" && route.name === "dash";
    const isMine = a.dataset.nav === "mine" && route.name === "mine";
    a.classList.toggle("active", isDash || isMine);
  });

  renderPresence();
}

function renderPresence() {
  if (!session) return;
  const now = Date.now();
  const recent = Object.entries(membersMap)
    .filter(([, m]) => m && m.name && (!m.lastSeen || now - m.lastSeen < 15 * 60 * 1000))
    .slice(0, 6);
  tbPresence.innerHTML = recent.map(([k, m]) => {
    const ch = (m.name || k).trim().slice(0, 1).toUpperCase();
    return `<span class="av" style="background:${esc(m.color || colorForName(k))}" title="${esc(m.name)}">${esc(ch)}</span>`;
  }).join("");
}

function routeView(forceRemount = false) {
  if (!session) {
    unmountView();
    updateTopbar({ name: "login" });
    renderLogin();
    return;
  }
  const route = parseRoute();
  updateTopbar(route);
  const key = route.name + ":" + (route.pid || "");

  if (!forceRemount && activeView && currentRouteKey === key) {
    activeView.refresh?.();
    return;
  }

  unmountView();
  if (!projectsLoaded) {
    document.body.classList.remove("is-wb");
    mainEl.innerHTML = `<p class="muted" style="padding:18px">Lade Projekte …</p>`;
    return;
  }
  currentRouteKey = key;

  const ctx = {
    sid: session.sid,
    pid: route.pid,
    session,
    getProject: () => projectsMap[route.pid] || null,
    getProjects: () => projectsMap,
    getAllCards: () => cardsByProj,
    getMembers: () => membersMap,
    getSettings,
    isAdmin: () => isAdmin,
    isLeitung: () => isLeitungSession(),
    hasPrevSpace: () => !!loadPrevSession(),
    canCreateProject,
    canDeleteProject,
    canClearWb,
    switchToLeitung,
    switchBack,
    adminLogout,
    openProjectModal,
    showToast
  };

  if (route.name === "admin") {
    if (!isAdmin) {
      renderDashboard();
      activeView = { refresh: renderDashboard, destroy() {} };
      if (!document.getElementById("adminLoginModal")) {
        openAdminLoginModal(() => routeView(true));
      }
      return;
    }
    activeView = mountAdmin(mainEl, ctx);
  } else if (route.name === "board") {
    activeView = mountBoard(mainEl, ctx);
  } else if (route.name === "wb") {
    activeView = mountWhiteboard(mainEl, ctx);
  } else if (route.name === "mine") {
    activeView = mountMine(mainEl, ctx);
  } else {
    renderDashboard();
    activeView = { refresh: renderDashboard, destroy() {} };
  }
}

/* ---------- Login ---------- */
function renderLogin() {
  document.body.classList.remove("is-wb");
  mainEl.innerHTML = `
    <div class="login-wrap">
      <div class="login-card">
        <div class="login-logo" aria-hidden="true">🚀</div>
        <h1>SFZ Board</h1>
        <p class="muted small">Scrumboard & Live-Whiteboard fürs Schülerforschungszentrum</p>
        <form id="loginForm" autocomplete="off">
          <label>SFZ-Code
            <input id="lCode" name="sfzb-code-nofill" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" placeholder="z. B. SFZ-2026" maxlength="40" required>
          </label>
          <label>Dein Name
            <input id="lName" name="sfzb-name-nofill" autocomplete="off" autocapitalize="words" spellcheck="false" maxlength="30" placeholder="z. B. Mia S." required>
          </label>
          <div class="error hidden" id="lErr"></div>
          <div class="new-space-box hidden" id="lNewBox">
            <div class="small" style="font-weight:600;margin-bottom:8px">Diesen Code gibt es noch nicht. Neuen Raum anlegen?</div>
            <button type="button" class="btn primary" id="lCreateSpace" style="width:100%">Neuen Raum anlegen</button>
          </div>
          <button type="submit" class="btn primary" id="lSubmit">Weiter</button>
        </form>
        <button type="button" class="btn ghost" id="lAdminBtn" style="width:100%;margin-top:10px">🔒 Admin-Anmeldung</button>
        <div class="admin-login-box hidden" id="lAdminBox">
          <span class="admin-badge" style="align-self:flex-start">Admin-Modus aktiv</span>
          <p class="small muted" style="margin:0">Melde dich jetzt mit SFZ-Code und Namen an – oder gehe direkt in den Leitungsraum.</p>
          <button type="button" class="btn primary" id="lLeitungBtn" style="width:100%">🔒 Direkt in den Leitungsraum</button>
          <button type="button" class="btn small ghost" id="lAdminCancel">Admin-Modus beenden</button>
        </div>
        <p class="muted small" style="margin-top:14px">Kein Passwort nötig – alle mit demselben SFZ-Code arbeiten im selben Raum. Beim Schließen des Tabs wirst du automatisch abgemeldet.</p>
      </div>
    </div>
  `;

  const codeIn = document.getElementById("lCode");
  const nameIn = document.getElementById("lName");
  const errEl = document.getElementById("lErr");
  const newBox = document.getElementById("lNewBox");
  const createBtn = document.getElementById("lCreateSpace");
  const submitBtn = document.getElementById("lSubmit");
  const adminBtn = document.getElementById("lAdminBtn");
  const adminBox = document.getElementById("lAdminBox");
  const leitungBtn = document.getElementById("lLeitungBtn");
  const adminCancelBtn = document.getElementById("lAdminCancel");

  codeIn.value = "";
  nameIn.value = "";

  let pendingCreate = null;

  function syncLoginAdmin() {
    adminBtn.classList.toggle("hidden", isAdmin);
    adminBox.classList.toggle("hidden", !isAdmin);
  }

  function showErr(msg) {
    errEl.textContent = msg;
    errEl.classList.remove("hidden");
  }

  async function enterSpace(sid, code, name, createMeta) {
    const nameKey = normNameKey(name);
    const color = colorForName(nameKey);
    if (createMeta) {
      await set(spaceRef(sid, "meta"), { name: "SFZ", createdAt: serverTimestamp() });
    }
    const s = { sid, code, name, nameKey, color };
    saveSession(s);
    setAdminState(isAdmin);
    await startSpace();
  }

  document.getElementById("loginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    errEl.classList.add("hidden");
    newBox.classList.add("hidden");
    const code = normCode(codeIn.value);
    const name = nameIn.value.trim();

    if (code.length < 4) {
      showErr("Bitte einen SFZ-Code mit mindestens 4 Zeichen eingeben.");
      codeIn.focus();
      return;
    }
    if (name.length < 2 || name.length > 30) {
      showErr("Bitte deinen Namen eingeben (2 bis 30 Zeichen).");
      nameIn.focus();
      return;
    }

    submitBtn.disabled = true;
    try {
      const sid = await hashSpaceId(code);
      const snap = await get(spaceRef(sid, "meta"));
      if (snap.exists()) {
        await enterSpace(sid, code, name, false);
      } else {
        pendingCreate = { sid, code, name };
        newBox.classList.remove("hidden");
      }
    } catch (err) {
      showErr("Verbindung zur Datenbank fehlgeschlagen. Bitte Internet prüfen.");
      console.warn(err);
    } finally {
      submitBtn.disabled = false;
    }
  });

  createBtn.addEventListener("click", async () => {
    if (!pendingCreate) return;
    createBtn.disabled = true;
    try {
      const { sid, code, name } = pendingCreate;
      pendingCreate = null;
      await enterSpace(sid, code, name, true);
    } catch {
      showErr("Raum konnte nicht angelegt werden.");
    } finally {
      createBtn.disabled = false;
    }
  });

  codeIn.addEventListener("input", () => {
    newBox.classList.add("hidden");
    pendingCreate = null;
  });

  adminBtn.addEventListener("click", () => {
    openAdminLoginModal(() => syncLoginAdmin());
  });

  adminCancelBtn.addEventListener("click", () => {
    isAdmin = false;
    syncLoginAdmin();
  });

  leitungBtn.addEventListener("click", async () => {
    errEl.classList.add("hidden");
    const name = nameIn.value.trim();
    if (name.length < 2 || name.length > 30) {
      showErr("Bitte deinen Namen eingeben (2 bis 30 Zeichen).");
      nameIn.focus();
      return;
    }
    leitungBtn.disabled = true;
    try {
      const sid = await hashSpaceId(LEITUNG_CODE);
      const snap = await get(spaceRef(sid, "meta"));
      if (!snap.exists()) {
        await set(spaceRef(sid, "meta"), { name: "Leitungsraum", createdAt: serverTimestamp() });
      }
      location.hash = "#/admin";
      await enterSpace(sid, LEITUNG_CODE, name, false);
    } catch {
      showErr("Leitungsraum konnte nicht geöffnet werden.");
    } finally {
      leitungBtn.disabled = false;
    }
  });

  syncLoginAdmin();
  setTimeout(() => codeIn.focus(), 40);
}

/* ---------- Dashboard ---------- */
function renderDashboard() {
  const sid = session.sid;
  const activeProjs = [];
  const archivedProjs = [];

  for (const [id, p] of Object.entries(projectsMap)) {
    const cols = sortedColumns(p.columns);
    const doneColId = cols.length ? cols[cols.length - 1].id : null;
    const cards = Object.values(cardsByProj[id] || {});
    const total = cards.length;
    const done = doneColId ? cards.filter((c) => c.col === doneColId).length : 0;
    const pct = total ? Math.round((done * 100) / total) : 0;
    const item = { id, ...p, total, done, pct };
    if (p.archived) archivedProjs.push(item);
    else activeProjs.push(item);
  }
  activeProjs.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  archivedProjs.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

  // Zähle eigene offene & überfällige Aufgaben über alle aktiven Projekte
  let myOpen = 0, myOverdue = 0;
  const today = todayLocal();
  for (const p of activeProjs) {
    const cols = sortedColumns(p.columns);
    const doneColId = cols.length ? cols[cols.length - 1].id : null;
    for (const c of Object.values(cardsByProj[p.id] || {})) {
      const mine = (c.assignees && c.assignees[session.nameKey]) || c.createdBy === session.nameKey;
      if (!mine || c.col === doneColId) continue;
      myOpen++;
      if (c.due && c.due < today) myOverdue++;
    }
  }

  let html = `
    <div class="page-head">
      <h1>Projekte</h1>
      ${canCreateProject() ? `<button class="btn primary" id="newProjBtn" type="button">+ Neues Projekt</button>` : ""}
    </div>
    <div class="tiles">
      <a class="tile tile-mine" href="#/meine">
        <div class="tile-top"><h2>✓ Meine Aufgaben</h2></div>
        <p class="tile-desc">Alles, wo du zuständig bist oder was du erstellt hast — aus allen Projekten.</p>
        <div class="tile-foot"><strong>${myOpen}</strong> offen${myOverdue ? ` · <span class="over-txt">${myOverdue} überfällig</span>` : ""}</div>
      </a>
  `;

  for (const p of activeProjs) {
    html += `
      <a class="tile" href="#/p/${esc(p.id)}" style="--pc:${esc(p.color || PALETTE[6])}">
        <div class="tile-top">
          <span class="dot"></span>
          <h2>${esc(p.name)}</h2>
        </div>
        ${p.description ? `<p class="tile-desc">${esc(p.description)}</p>` : ""}
        <div class="progress"><div class="bar" style="width:${p.pct}%"></div></div>
        <div class="tile-foot">${p.done}/${p.total} fertig · ${p.pct} %</div>
      </a>
    `;
  }
  html += `</div>`;

  if (!activeProjs.length) {
    html += `<p class="muted" style="margin-top:20px">${
      canCreateProject()
        ? "Noch keine Projekte angelegt. Klick oben rechts auf „+ Neues Projekt“."
        : "Noch keine Projekte angelegt. Ein Admin kann neue Projekte anlegen."
    }</p>`;
  }

  if (archivedProjs.length) {
    const allowDel = canDeleteProject();
    html += `<details class="archive"><summary>Archiv (${archivedProjs.length})</summary><ul class="archive-list">`;
    for (const p of archivedProjs) {
      html += `
        <li style="--pc:${esc(p.color || PALETTE[0])}">
          <span class="dot"></span>
          <a href="#/p/${esc(p.id)}">${esc(p.name)}</a>
          <span class="muted small">${p.done}/${p.total} fertig</span>
          <span class="spacer"></span>
          <button class="btn small" type="button" data-restore="${esc(p.id)}">Wiederherstellen</button>
          ${allowDel ? `<button class="btn small danger" type="button" data-delproj="${esc(p.id)}" data-name="${esc(p.name)}">Endgültig löschen</button>` : ""}
        </li>
      `;
    }
    html += `</ul></details>`;
  }

  mainEl.innerHTML = html;
  document.getElementById("newProjBtn")?.addEventListener("click", () => openProjectModal({ mode: "create" }));

  mainEl.querySelectorAll("[data-restore]").forEach((b) => {
    b.addEventListener("click", async () => {
      try {
        await update(spaceRef(sid, `projects/${b.dataset.restore}`), { archived: false });
        showToast("Projekt wiederhergestellt.");
      } catch {
        showToast("Fehler beim Wiederherstellen.");
      }
    });
  });

  mainEl.querySelectorAll("[data-delproj]").forEach((b) => {
    b.addEventListener("click", async () => {
      const pid = b.dataset.delproj;
      const pname = b.dataset.name || "";
      if (!confirm(`Projekt „${pname}“ mit allen Karten und dem Whiteboard ENDGÜLTIG löschen?`)) return;
      if (!confirm(`Wirklich endgültig löschen? Das lässt sich nicht rückgängig machen.`)) return;
      try {
        await update(spaceRef(sid), {
          [`projects/${pid}`]: null,
          [`cards/${pid}`]: null,
          [`wb/${pid}`]: null
        });
        showToast("Projekt gelöscht.");
      } catch {
        showToast("Löschen fehlgeschlagen.");
      }
    });
  });
}

/* ---------- Projekt-Dialog (Neu / Bearbeiten + Spalten-Editor) ---------- */
function openProjectModal({ mode, pid = null }) {
  if (mode === "create" && !canCreateProject()) {
    showToast("Nur Admins dürfen neue Projekte anlegen.");
    return;
  }
  const sid = session.sid;
  const proj = mode === "edit" && pid ? projectsMap[pid] : null;
  if (mode === "edit" && !proj) return;

  let chosenColor = proj?.color || PALETTE[6];
  const usedCols = new Set(Object.values(cardsByProj[pid] || {}).map((c) => c.col));
  let cols = proj
    ? sortedColumns(proj.columns)
    : [
        { id: "todo", name: "To do", pos: 0 },
        { id: "doing", name: "läuft", pos: 1 },
        { id: "done", name: "fertig", pos: 2 }
      ];

  modalRoot.innerHTML = `
    <div class="modal" id="projModal">
      <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="pDlgTitle">
        <h3 id="pDlgTitle">${mode === "create" ? "Neues Projekt" : "Projekt bearbeiten"}</h3>
        <label>Name<input id="pName" maxlength="80" value="${esc(proj?.name || "")}" placeholder="z. B. Roboter-Team"></label>
        <label>Beschreibung<input id="pDesc" maxlength="200" value="${esc(proj?.description || "")}" placeholder="optional"></label>
        <div class="field-label">Farbe</div>
        <div class="colors" id="pColors"></div>
        <div class="field-label">Spalten (letzte Spalte = erledigt)</div>
        <div id="pCols"></div>
        <button class="btn small" id="pAddCol" type="button" style="margin-top:8px">+ Spalte hinzufügen</button>
        <div class="error hidden" id="pErr"></div>
        <div class="modal-actions">
          ${mode === "edit" ? `<button class="btn ghost" id="pArchive" type="button">${proj.archived ? "Wiederherstellen" : "Archivieren"}</button>` : ""}
          <span class="spacer"></span>
          <button class="btn" id="pCancel" type="button">Abbrechen</button>
          <button class="btn primary" id="pSave" type="button">${mode === "create" ? "Anlegen" : "Speichern"}</button>
        </div>
      </div>
    </div>
  `;

  const modalEl = document.getElementById("projModal");
  const colorsBox = document.getElementById("pColors");
  const colsBox = document.getElementById("pCols");
  const errEl = document.getElementById("pErr");

  function close() {
    modalRoot.innerHTML = "";
    document.removeEventListener("keydown", onKey);
  }
  function onKey(e) { if (e.key === "Escape") close(); }
  document.addEventListener("keydown", onKey);
  modalEl.addEventListener("click", (e) => { if (e.target === modalEl) close(); });
  document.getElementById("pCancel").addEventListener("click", close);

  function drawColors() {
    colorsBox.innerHTML = "";
    PALETTE.forEach((col, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "swatch" + (col === chosenColor ? " sel" : "");
      b.style.background = col;
      b.title = PALETTE_NAMES[i] || "";
      b.addEventListener("click", () => { chosenColor = col; drawColors(); });
      colorsBox.appendChild(b);
    });
  }

  function drawCols() {
    colsBox.innerHTML = "";
    cols.forEach((col, idx) => {
      const row = document.createElement("div");
      row.className = "col-ed-row";

      const inp = document.createElement("input");
      inp.value = col.name;
      inp.maxLength = 40;
      inp.placeholder = "Spaltenname";
      inp.addEventListener("input", () => { col.name = inp.value; });
      row.appendChild(inp);

      const up = document.createElement("button");
      up.type = "button";
      up.className = "btn icon small";
      up.textContent = "↑";
      up.disabled = idx === 0;
      up.addEventListener("click", () => {
        [cols[idx - 1], cols[idx]] = [cols[idx], cols[idx - 1]];
        drawCols();
      });
      row.appendChild(up);

      const dn = document.createElement("button");
      dn.type = "button";
      dn.className = "btn icon small";
      dn.textContent = "↓";
      dn.disabled = idx === cols.length - 1;
      dn.addEventListener("click", () => {
        [cols[idx], cols[idx + 1]] = [cols[idx + 1], cols[idx]];
        drawCols();
      });
      row.appendChild(dn);

      const del = document.createElement("button");
      del.type = "button";
      del.className = "btn icon small danger";
      del.textContent = "✕";
      const hasCards = usedCols.has(col.id);
      del.disabled = cols.length <= 1 || hasCards;
      del.title = hasCards ? "Nur leere Spalten können gelöscht werden" : "Spalte löschen";
      del.addEventListener("click", () => {
        if (cols.length <= 1 || usedCols.has(col.id)) return;
        cols.splice(idx, 1);
        drawCols();
      });
      row.appendChild(del);

      colsBox.appendChild(row);
    });
  }

  document.getElementById("pAddCol").addEventListener("click", () => {
    cols.push({ id: "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name: "Neue Spalte", pos: cols.length });
    drawCols();
  });

  document.getElementById("pSave").addEventListener("click", async () => {
    const name = document.getElementById("pName").value.trim();
    if (!name) {
      errEl.textContent = "Bitte einen Projektnamen eingeben.";
      errEl.classList.remove("hidden");
      return;
    }
    const colObj = {};
    cols.forEach((c, idx) => {
      colObj[c.id] = { name: c.name.trim() || "Spalte", pos: idx };
    });

    try {
      if (mode === "create") {
        const newRef = push(spaceRef(sid, "projects"));
        await set(newRef, {
          name,
          description: document.getElementById("pDesc").value.trim(),
          color: chosenColor,
          archived: false,
          createdBy: session.nameKey,
          createdAt: serverTimestamp(),
          columns: colObj
        });
        close();
        location.hash = `#/p/${newRef.key}`;
      } else {
        await update(spaceRef(sid, `projects/${pid}`), {
          name,
          description: document.getElementById("pDesc").value.trim(),
          color: chosenColor,
          columns: colObj
        });
        close();
      }
    } catch {
      errEl.textContent = "Speichern fehlgeschlagen.";
      errEl.classList.remove("hidden");
    }
  });

  if (mode === "edit") {
    document.getElementById("pArchive").addEventListener("click", async () => {
      const nextArch = !proj.archived;
      if (nextArch && !confirm(`Projekt „${proj.name}“ archivieren?`)) return;
      try {
        await update(spaceRef(sid, `projects/${pid}`), { archived: nextArch });
        close();
        if (nextArch) location.hash = "#/";
      } catch {
        showToast("Archivieren fehlgeschlagen.");
      }
    });
  }

  drawColors();
  drawCols();
  setTimeout(() => document.getElementById("pName")?.focus(), 40);
}

/* ---------- Admin-Anmeldung & Leitungsraum ---------- */
function openAdminLoginModal(onSuccess) {
  modalRoot.innerHTML = `
    <div class="modal" id="adminLoginModal">
      <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="admLoginTitle">
        <h3 id="admLoginTitle">Verwaltung (Admin)</h3>
        <p class="muted small" style="margin:0 0 10px">Bitte das Admin-Passwort eingeben.</p>
        <form id="admLoginForm">
          <label>Passwort
            <input id="admPwIn" type="password" name="sfzb-admin-nofill" autocomplete="off" data-lpignore="true" placeholder="Admin-Passwort" required>
          </label>
          <div class="error hidden" id="admPwErr"></div>
          <div class="modal-actions">
            <span class="spacer"></span>
            <button class="btn" id="admPwCancel" type="button">Abbrechen</button>
            <button class="btn primary" id="admPwSubmit" type="submit">Entsperren</button>
          </div>
        </form>
      </div>
    </div>
  `;
  const modal = document.getElementById("adminLoginModal");
  const pwIn = document.getElementById("admPwIn");
  const errEl = document.getElementById("admPwErr");
  const submitBtn = document.getElementById("admPwSubmit");

  function close(cancelled = true) {
    document.removeEventListener("keydown", onKey);
    modalRoot.innerHTML = "";
    if (cancelled && parseRoute().name === "admin") {
      location.hash = "#/";
    }
  }
  function onKey(e) {
    if (e.key === "Escape") close(true);
  }
  document.addEventListener("keydown", onKey);
  modal.addEventListener("click", (e) => {
    if (e.target === modal) close(true);
  });
  document.getElementById("admPwCancel").addEventListener("click", () => close(true));

  document.getElementById("admLoginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    errEl.classList.add("hidden");
    submitBtn.disabled = true;
    try {
      const ok = await checkAdminPassword(pwIn.value);
      if (!ok) {
        errEl.textContent = "Falsches Passwort.";
        errEl.classList.remove("hidden");
        pwIn.select();
        return;
      }
      setAdminState(true);
      close(false);
      updateTopbar(parseRoute());
      showToast("Admin-Modus aktiv.");
      onSuccess?.();
    } catch {
      errEl.textContent = "Prüfung fehlgeschlagen.";
      errEl.classList.remove("hidden");
    } finally {
      submitBtn.disabled = false;
    }
  });

  setTimeout(() => pwIn?.focus(), 30);
}

function adminLogout() {
  setAdminState(false);
  updateTopbar(parseRoute());
  showToast("Admin abgemeldet.");
  if (parseRoute().name === "admin") {
    location.hash = "#/";
  } else {
    routeView();
  }
}

async function switchToLeitung() {
  if (!session || !isAdmin) return;
  try {
    savePrevSession(session);
    const sid = await hashSpaceId(LEITUNG_CODE);
    const metaSnap = await get(spaceRef(sid, "meta"));
    if (!metaSnap.exists()) {
      await set(spaceRef(sid, "meta"), { name: "Leitungsraum", createdAt: serverTimestamp() });
    }
    const next = {
      sid,
      code: LEITUNG_CODE,
      name: session.name,
      nameKey: session.nameKey,
      color: session.color
    };
    saveSession(next);
    setAdminState(true);
    location.hash = "#/admin";
    await startSpace();
    showToast("In den Leitungsraum gewechselt.");
  } catch {
    showToast("Wechsel in Leitungsraum fehlgeschlagen.");
  }
}

async function switchBack() {
  const prev = loadPrevSession();
  if (!prev) {
    logoutAll();
    return;
  }
  try {
    const keepAdmin = isAdmin;
    savePrevSession(null);
    saveSession(prev);
    setAdminState(keepAdmin);
    location.hash = keepAdmin ? "#/admin" : "#/";
    await startSpace();
    showToast(`Zurück im Raum ${prev.code || "SFZ"}.`);
  } catch {
    showToast("Zurückwechseln fehlgeschlagen.");
  }
}

/* ---------- Raum starten & Live-Abos ---------- */
async function startSpace() {
  clearSubscriptions();
  projectsMap = {};
  projectsLoaded = false;
  cardsByProj = {};
  membersMap = {};
  spaceSettings = {};

  const sid = session.sid;
  update(spaceRef(sid, `members/${session.nameKey}`), {
    name: session.name,
    color: session.color,
    lastSeen: serverTimestamp()
  }).catch(() => {});

  unsubs.push(onValue(spaceRef(sid, "projects"), (s) => {
    projectsMap = s.val() || {};
    projectsLoaded = true;
    routeView();
  }));
  unsubs.push(onValue(spaceRef(sid, "cards"), (s) => {
    cardsByProj = s.val() || {};
    routeView();
  }));
  unsubs.push(onValue(spaceRef(sid, "members"), (s) => {
    membersMap = s.val() || {};
    renderPresence();
    if (parseRoute().name === "admin") activeView?.refresh?.();
  }));
  unsubs.push(onValue(spaceRef(sid, "settings"), (s) => {
    spaceSettings = s.val() || {};
    routeView();
  }));

  routeView(true);
}

/* ---------- Topbar-Menü ---------- */
tbBack.addEventListener("click", () => {
  const r = parseRoute();
  if (r.name === "wb") location.hash = `#/p/${r.pid}`;
  else location.hash = "#/";
});

tbUserBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  const open = tbMenu.classList.toggle("hidden");
  tbUserBtn.setAttribute("aria-expanded", String(!open));
});
document.addEventListener("click", () => {
  tbMenu.classList.add("hidden");
  tbUserBtn.setAttribute("aria-expanded", "false");
});

document.getElementById("actRename").addEventListener("click", async () => {
  if (!session) return;
  const next = prompt("Wie heißt du?", session.name);
  if (next === null) return;
  const clean = next.trim();
  if (clean.length < 2 || clean.length > 30) {
    showToast("Bitte 2 bis 30 Zeichen eingeben.");
    return;
  }
  const nameKey = normNameKey(clean);
  const color = colorForName(nameKey);
  saveSession({ ...session, name: clean, nameKey, color });
  await update(spaceRef(session.sid, `members/${nameKey}`), {
    name: clean, color, lastSeen: serverTimestamp()
  }).catch(() => {});
  updateTopbar(parseRoute());
  routeView();
});

function openAdminOrRoute() {
  if (!session) return;
  if (isAdmin) {
    location.hash = "#/admin";
  } else {
    openAdminLoginModal(() => {
      location.hash = "#/admin";
      routeView(true);
    });
  }
}

function logoutAll() {
  clearSubscriptions();
  unmountView();
  clearClientState();
  isAdmin = false;
  session = null;
  location.hash = "#/";
  routeView(true);
}

tbAdminBtn.addEventListener("click", openAdminOrRoute);
tbLogoutBtn.addEventListener("click", logoutAll);
document.getElementById("actAdmin").addEventListener("click", openAdminOrRoute);

actAdminLogout.addEventListener("click", () => {
  adminLogout();
});

document.getElementById("actSwitch").addEventListener("click", logoutAll);

/* ---------- Boot ---------- */
watchConnected((online) => {
  offlineBanner.hidden = online;
});

window.addEventListener("hashchange", () => routeView(true));
window.addEventListener("pagehide", markAlive);
setInterval(markAlive, 15000);

if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
  window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
}

purgeLegacyLocalStorage();
const navType = performance.getEntriesByType?.("navigation")?.[0]?.type || "";
let aliveTs = 0;
try { aliveTs = Number(sessionStorage.getItem(ALIVE_KEY)) || 0; } catch {}
const allowRestore = navType === "reload" && aliveTs > 0 && (Date.now() - aliveTs) < 120000;

if (!allowRestore) {
  clearClientState();
} else {
  session = loadSession();
  restoreAdminForSession(session);
  if (session) markAlive();
}
if (session) {
  startSpace().catch(() => {
    showToast("Konnte Raum nicht laden.");
    routeView(true);
  });
} else {
  routeView(true);
}
