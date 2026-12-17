import {
  PALETTE,
  PALETTE_NAMES,
  esc,
  todayLocal,
  sortedColumns,
  spaceRef,
  onValue,
  push,
  update,
  remove,
  serverTimestamp
} from "./db.js?v=3";
import * as fx from "./fx.js?v=3";

export function mountBoard(root, ctx) {
  const { sid, pid, getProject, getMembers, session, openProjectModal, showToast } = ctx;
  const modalRoot = document.getElementById("modalRoot");

  let cardsMap = {};
  let dragging = false;
  let modalOpen = false;
  let pendingRender = false;
  let sortables = [];
  let lastPct = null;
  let fxCardId = null;
  let fxKind = null;

  root.innerHTML = `
    <div id="boardWrap">
      <div class="page-head" id="boardHead"></div>
      <div id="boardBanner"></div>
      <p class="muted proj-desc" id="boardDesc" hidden></p>
      <div class="board-progress">
        <div class="progress"><div class="bar" id="pbar" style="width:0%"></div></div>
        <span class="ptext" id="ptext"></span>
      </div>
      <div id="boardCols" class="board" aria-live="polite"></div>
    </div>
  `;

  const headEl = document.getElementById("boardHead");
  const bannerEl = document.getElementById("boardBanner");
  const descEl = document.getElementById("boardDesc");
  const pbarEl = document.getElementById("pbar");
  const ptextEl = document.getElementById("ptext");
  const boardEl = document.getElementById("boardCols");

  function destroySortables() {
    sortables.forEach((s) => { try { s.destroy(); } catch {} });
    sortables = [];
  }

  function renderHeader(project) {
    headEl.innerHTML = `
      <div class="ph-left">
        <a class="btn small" href="#/">‹ Projekte</a>
        <h1 style="--pc:${esc(project.color || PALETTE[6])}"><span class="dot"></span>${esc(project.name)}</h1>
      </div>
      <div class="ph-right">
        <div class="segmented" role="tablist" aria-label="Ansicht">
          <button type="button" class="on" role="tab" aria-selected="true">Board</button>
          <a href="#/p/${esc(pid)}/wb" role="tab" aria-selected="false">Whiteboard</a>
        </div>
        <button class="btn icon" id="projEditBtn" type="button" title="Projekt bearbeiten">⚙</button>
      </div>
    `;
    document.getElementById("projEditBtn").addEventListener("click", () => openProjectModal({ mode: "edit", pid }));

    if (project.archived) {
      bannerEl.innerHTML = `<div class="banner">Dieses Projekt ist archiviert und auf dem Dashboard ausgeblendet. <button class="btn small" id="unarchiveBtn" type="button">Wiederherstellen</button></div>`;
      document.getElementById("unarchiveBtn").addEventListener("click", async () => {
        try {
          await update(spaceRef(sid, `projects/${pid}`), { archived: false });
          showToast("Projekt wiederhergestellt.");
        } catch {
          showToast("Konnte nicht wiederhergestellt werden.");
        }
      });
    } else {
      bannerEl.innerHTML = "";
    }

    if (project.description) {
      descEl.textContent = project.description;
      descEl.hidden = false;
    } else {
      descEl.hidden = true;
    }
  }

  function renderBoard() {
    const project = getProject();
    if (!project) {
      root.innerHTML = `<p class="muted">Projekt nicht gefunden. <a href="#/">Zurück zu den Projekten</a></p>`;
      return;
    }
    if (dragging || modalOpen) {
      pendingRender = true;
      return;
    }
    pendingRender = false;
    renderHeader(project);

    const cols = sortedColumns(project.columns);
    const doneCol = cols.length ? cols[cols.length - 1] : null;
    const allCards = Object.entries(cardsMap).map(([id, c]) => ({ id, ...c }));
    const colIds = new Set(cols.map((c) => c.id));
    const fallbackColId = cols[0]?.id;

    let total = 0;
    let doneCount = 0;
    const sx = boardEl.scrollLeft;
    destroySortables();
    boardEl.innerHTML = "";

    cols.forEach((col, idx) => {
      const isDone = doneCol && col.id === doneCol.id;
      const list = allCards.filter((c) => (colIds.has(c.col) ? c.col === col.id : idx === 0));
      list.sort((a, b) => (a.pos ?? 0) - (b.pos ?? 0) || (a.createdAt ?? 0) - (b.createdAt ?? 0));

      total += list.length;
      if (isDone) doneCount = list.length;

      const colEl = document.createElement("div");
      colEl.className = "column" + (isDone ? " col-done" : "");

      const head = document.createElement("div");
      head.className = "col-head";
      head.innerHTML = `<span>${isDone ? "✓ " : ""}${esc(col.name)}</span><span class="col-count">${list.length}</span>`;
      colEl.appendChild(head);

      const cardsWrap = document.createElement("div");
      cardsWrap.className = "col-cards";
      cardsWrap.dataset.colId = col.id;
      cardsWrap.dataset.done = isDone ? "1" : "0";

      list.forEach((card) => {
        const el = createCardNode(card, isDone);
        cardsWrap.appendChild(el);
      });
      colEl.appendChild(cardsWrap);

      const addBtn = document.createElement("button");
      addBtn.type = "button";
      addBtn.className = "add-card";
      addBtn.textContent = "+ Aufgabe";
      addBtn.addEventListener("click", () => openCardModal(null, col.id));
      colEl.appendChild(addBtn);

      boardEl.appendChild(colEl);

      if (window.Sortable) {
        const inst = new window.Sortable(cardsWrap, {
          group: "board",
          animation: 180,
          easing: "cubic-bezier(.2,.8,.2,1)",
          forceFallback: true,
          fallbackOnBody: true,
          fallbackTolerance: 4,
          delay: 200,
          delayOnTouchOnly: true,
          touchStartThreshold: 6,
          emptyInsertThreshold: 80,
          scroll: true,
          bubbleScroll: true,
          scrollSensitivity: 90,
          scrollSpeed: 16,
          ghostClass: "sortable-ghost",
          chosenClass: "card-chosen",
          dragClass: "sortable-drag",
          onChoose: () => { if (navigator.vibrate) navigator.vibrate(12); },
          onStart: () => {
            dragging = true;
            boardEl.classList.add("is-dragging");
          },
          onMove: (evt) => {
            highlightTarget(evt.to);
          },
          onEnd: (evt) => {
            dragging = false;
            boardEl.classList.remove("is-dragging");
            highlightTarget(null);
            handleDrop(evt, fallbackColId);
          }
        });
        sortables.push(inst);
      }
    });

    boardEl.scrollLeft = sx;

    const pct = total ? Math.round((doneCount * 100) / total) : 0;
    pbarEl.style.width = pct + "%";
    ptextEl.textContent = total ? `${doneCount}/${total} fertig · ${pct} %` : "noch keine Aufgaben";

    if (fxCardId && fxKind === "done") {
      const target = boardEl.querySelector(`.card[data-id="${CSS.escape(fxCardId)}"]`);
      if (target) fx.at(target, 22);
    }
    fxCardId = null;
    fxKind = null;

    if (lastPct !== null && total > 0 && pct === 100 && lastPct < 100) {
      fx.launch();
    }
    lastPct = pct;
  }

  function highlightTarget(listEl) {
    boardEl.querySelectorAll(".column.drop-target").forEach((c) => c.classList.remove("drop-target"));
    if (listEl) listEl.closest(".column")?.classList.add("drop-target");
  }

  function createCardNode(card, isDone) {
    const el = document.createElement("div");
    el.className = "card" + (isDone ? " done" : "");
    el.style.setProperty("--card", card.color || PALETTE[0]);
    el.dataset.id = card.id;
    el.dataset.pos = String(card.pos ?? 0);

    const titleEl = document.createElement("div");
    titleEl.className = "card-title";
    titleEl.textContent = card.title || "Aufgabe";
    el.appendChild(titleEl);

    if (card.body) {
      const bodyEl = document.createElement("div");
      bodyEl.className = "card-body";
      bodyEl.textContent = card.body;
      el.appendChild(bodyEl);
    }

    const meta = document.createElement("div");
    meta.className = "card-meta";
    const names = Object.values(card.assignees || {}).filter(Boolean);
    if (names.length) {
      const pill = document.createElement("span");
      pill.className = "pill";
      pill.textContent = "👤 " + names.join(", ");
      meta.appendChild(pill);
    }
    if (card.due) {
      const over = !isDone && card.due < todayLocal();
      const pill = document.createElement("span");
      pill.className = "pill due" + (over ? " over" : "");
      pill.textContent = "📅 " + card.due;
      meta.appendChild(pill);
    }
    if (meta.childNodes.length) el.appendChild(meta);

    el.addEventListener("click", () => openCardModal(card, card.col));
    return el;
  }

  async function handleDrop(evt) {
    const item = evt.item;
    const cardId = item.dataset.id;
    const toList = evt.to;
    const toColId = toList.dataset.colId;
    const fromColId = evt.from.dataset.colId;
    const siblings = Array.from(toList.querySelectorAll(".card"));
    const idx = siblings.indexOf(item);

    const prevEl = idx > 0 ? siblings[idx - 1] : null;
    const nextEl = idx < siblings.length - 1 ? siblings[idx + 1] : null;
    const prevPos = prevEl ? Number(prevEl.dataset.pos || 0) : null;
    const nextPos = nextEl ? Number(nextEl.dataset.pos || 0) : null;

    let pos;
    if (prevPos === null && nextPos === null) pos = 1000;
    else if (prevPos === null) pos = nextPos - 1000;
    else if (nextPos === null) pos = prevPos + 1000;
    else pos = prevPos === nextPos ? prevPos + 0.5 : (prevPos + nextPos) / 2;

    item.dataset.pos = String(pos);
    if (fromColId !== toColId && toList.dataset.done === "1") {
      fx.at(item, 22);
    }

    try {
      await update(spaceRef(sid, `cards/${pid}/${cardId}`), {
        col: toColId,
        pos,
        updatedAt: serverTimestamp()
      });
    } catch {
      showToast("Verschieben fehlgeschlagen.");
    } finally {
      if (pendingRender) renderBoard();
    }
  }

  function maxPosInCol(colId) {
    let max = 0;
    for (const c of Object.values(cardsMap)) {
      if (c.col === colId && typeof c.pos === "number" && c.pos > max) max = c.pos;
    }
    return max;
  }

  function openCardModal(card, initialColId) {
    const project = getProject();
    if (!project) return;
    const cols = sortedColumns(project.columns);
    const doneCol = cols.length ? cols[cols.length - 1] : null;
    const members = getMembers();

    modalOpen = true;
    let chosenCol = cols.some((c) => c.id === initialColId) ? initialColId : cols[0]?.id;
    let chosenColor = card?.color || PALETTE[0];
    const chosenAssignees = { ...(card?.assignees || {}) };

    modalRoot.innerHTML = `
      <div class="modal" id="cardModal">
        <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="cDlgTitle">
          <h3 id="cDlgTitle">${card ? "Aufgabe bearbeiten" : "Neue Aufgabe"}</h3>
          <label>Titel<input id="cTitle" maxlength="200" value="${esc(card?.title || "")}" placeholder="Was ist zu tun?"></label>
          <label>Notiz<textarea id="cBody" rows="3" placeholder="Details, Links, Hinweise …">${esc(card?.body || "")}</textarea></label>
          <div class="field-label">Status</div>
          <div class="segmented" id="cStatus" style="display:flex;width:100%"></div>
          <div class="field-label">Zuständig (mehrere möglich)</div>
          <div class="chips" id="cAssignees"></div>
          <label>Fällig<input id="cDue" type="date" value="${esc(card?.due || "")}"></label>
          <div class="field-label">Farbe</div>
          <div class="colors" id="cColors"></div>
          <div class="modal-actions">
            ${card ? `<button class="btn danger" id="cDelete" type="button">Löschen</button>` : ""}
            <span class="spacer"></span>
            <button class="btn" id="cCancel" type="button">Abbrechen</button>
            <button class="btn primary" id="cSave" type="button">Speichern</button>
          </div>
        </div>
      </div>
    `;

    const modalEl = document.getElementById("cardModal");
    const statusBox = document.getElementById("cStatus");
    const assigneesBox = document.getElementById("cAssignees");
    const colorsBox = document.getElementById("cColors");

    function close() {
      modalOpen = false;
      modalRoot.innerHTML = "";
      document.removeEventListener("keydown", onKey);
      if (pendingRender) renderBoard();
    }
    function onKey(e) {
      if (e.key === "Escape") close();
    }
    document.addEventListener("keydown", onKey);
    modalEl.addEventListener("click", (e) => { if (e.target === modalEl) close(); });
    document.getElementById("cCancel").addEventListener("click", close);

    function drawStatus() {
      statusBox.innerHTML = "";
      cols.forEach((col) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = col.id === chosenCol ? "on" : "";
        b.textContent = (doneCol && col.id === doneCol.id ? "✓ " : "") + col.name;
        b.addEventListener("click", () => { chosenCol = col.id; drawStatus(); });
        statusBox.appendChild(b);
      });
    }

    function drawAssignees() {
      assigneesBox.innerHTML = "";
      const combined = { ...members };
      for (const [k, v] of Object.entries(chosenAssignees)) {
        if (!combined[k]) combined[k] = { name: v };
      }
      const list = Object.entries(combined).sort((a, b) => (a[1].name || a[0]).localeCompare(b[1].name || b[0], "de"));
      if (!list.length) {
        assigneesBox.innerHTML = `<span class="small muted">Noch keine weiteren Mitglieder im Raum.</span>`;
        return;
      }
      list.forEach(([key, m]) => {
        const b = document.createElement("button");
        b.type = "button";
        const active = !!chosenAssignees[key];
        b.className = "chip" + (active ? " on" : "");
        b.textContent = m.name || key;
        b.addEventListener("click", () => {
          if (chosenAssignees[key]) delete chosenAssignees[key];
          else chosenAssignees[key] = m.name || key;
          drawAssignees();
        });
        assigneesBox.appendChild(b);
      });
    }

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

    drawStatus();
    drawAssignees();
    drawColors();

    document.getElementById("cSave").addEventListener("click", async () => {
      const title = document.getElementById("cTitle").value.trim() || "Neue Aufgabe";
      const body = document.getElementById("cBody").value.trim();
      const due = document.getElementById("cDue").value || null;
      const moved = !card || chosenCol !== card.col;
      const toDone = doneCol && chosenCol === doneCol.id && moved;

      try {
        if (card) {
          const patch = {
            title, body, due, color: chosenColor, col: chosenCol,
            assignees: chosenAssignees, updatedAt: serverTimestamp()
          };
          if (moved) patch.pos = maxPosInCol(chosenCol) + 1000;
          if (toDone) { fxCardId = card.id; fxKind = "done"; }
          await update(spaceRef(sid, `cards/${pid}/${card.id}`), patch);
        } else {
          const newRef = push(spaceRef(sid, `cards/${pid}`));
          if (toDone) { fxCardId = newRef.key; fxKind = "done"; }
          await update(newRef, {
            title, body, due, color: chosenColor, col: chosenCol,
            pos: maxPosInCol(chosenCol) + 1000,
            assignees: chosenAssignees,
            createdBy: session.nameKey,
            createdByName: session.name,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          });
        }
        close();
      } catch {
        showToast("Speichern fehlgeschlagen.");
      }
    });

    if (card) {
      document.getElementById("cDelete").addEventListener("click", async () => {
        if (!confirm("Aufgabe löschen?")) return;
        try {
          await remove(spaceRef(sid, `cards/${pid}/${card.id}`));
          close();
        } catch {
          showToast("Löschen fehlgeschlagen.");
        }
      });
    }

    setTimeout(() => document.getElementById("cTitle")?.focus(), 40);
  }

  const unsubCards = onValue(spaceRef(sid, `cards/${pid}`), (snap) => {
    cardsMap = snap.val() || {};
    renderBoard();
  });

  return {
    refresh: renderBoard,
    destroy() {
      unsubCards();
      destroySortables();
      if (modalOpen) { modalRoot.innerHTML = ""; modalOpen = false; }
    }
  };
}
