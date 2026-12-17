import {
  PALETTE,
  esc,
  todayLocal,
  sortedColumns,
  spaceRef,
  update,
  serverTimestamp
} from "./db.js?v=4";
import * as fx from "./fx.js?v=4";

export function mountMine(root, ctx) {
  const { sid, session, getProjects, getAllCards, showToast } = ctx;
  let filter = "all";

  root.innerHTML = `
    <div class="page-head">
      <div class="ph-left">
        <a class="btn small" href="#/">‹ Projekte</a>
        <h1>Meine Aufgaben <span class="muted small" id="mineCount"></span></h1>
      </div>
    </div>
    <div class="filters" id="mineFilters">
      <button type="button" class="fchip on" data-f="all">Alle</button>
      <button type="button" class="fchip" data-f="assigned">👤 zuständig</button>
      <button type="button" class="fchip" data-f="created">✏️ erstellt</button>
    </div>
    <p class="muted small" id="mineEmpty" hidden>Hier gibt es aktuell keine offenen Aufgaben für dich.</p>
    <ul class="mylist" id="mineOpen"></ul>
    <details class="done-box" id="mineDoneBox" hidden>
      <summary>Erledigt (<span id="mineDoneCount">0</span>)</summary>
      <ul class="mylist" id="mineDone" style="margin-top:10px"></ul>
    </details>
  `;

  const openEl = document.getElementById("mineOpen");
  const doneEl = document.getElementById("mineDone");
  const doneBox = document.getElementById("mineDoneBox");
  const countEl = document.getElementById("mineCount");
  const doneCountEl = document.getElementById("mineDoneCount");
  const emptyEl = document.getElementById("mineEmpty");

  document.getElementById("mineFilters").addEventListener("click", (e) => {
    const b = e.target.closest(".fchip");
    if (!b) return;
    filter = b.dataset.f;
    document.querySelectorAll("#mineFilters .fchip").forEach((x) => x.classList.toggle("on", x === b));
    render();
  });

  function maxPos(allInProj, colId) {
    let max = 0;
    for (const c of Object.values(allInProj || {})) {
      if (c.col === colId && typeof c.pos === "number" && c.pos > max) max = c.pos;
    }
    return max;
  }

  function renderRow(item) {
    const li = document.createElement("li");
    li.className = "myrow" + (item.done ? " done" : "");
    li.style.setProperty("--card", item.color || PALETTE[0]);

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "mybtn";
    btn.textContent = item.done ? "↺" : "✓";
    btn.title = item.done ? "Wieder öffnen" : "Als fertig markieren";
    btn.addEventListener("click", async () => {
      const targetCol = item.done ? item.firstColId : item.doneColId;
      if (!targetCol) return;
      if (!item.done) fx.at(li, 22);
      try {
        await update(spaceRef(sid, `cards/${item.pid}/${item.id}`), {
          col: targetCol,
          pos: maxPos(getAllCards()[item.pid], targetCol) + 1000,
          updatedAt: serverTimestamp()
        });
      } catch {
        showToast("Aktualisieren fehlgeschlagen.");
      }
    });
    li.appendChild(btn);

    const main = document.createElement("div");
    main.className = "mymain";
    const t = document.createElement("div");
    t.className = "mytitle";
    t.textContent = item.title || "Aufgabe";
    main.appendChild(t);

    if (item.body) {
      const b = document.createElement("div");
      b.className = "mybody";
      b.textContent = item.body;
      main.appendChild(b);
    }

    const meta = document.createElement("div");
    meta.className = "mymeta";
    const projPill = document.createElement("span");
    projPill.className = "pill";
    projPill.innerHTML = `<span class="dot" style="--pc:${esc(item.projectColor)};width:8px;height:8px;margin-right:5px"></span>${esc(item.projectName)} · ${esc(item.colName)}`;
    meta.appendChild(projPill);

    if (item.due) {
      const over = !item.done && item.due < todayLocal();
      const d = document.createElement("span");
      d.className = "pill due" + (over ? " over" : "");
      d.textContent = "📅 " + item.due;
      meta.appendChild(d);
    }

    const others = Object.entries(item.assignees || {})
      .filter(([k]) => k !== session.nameKey)
      .map(([, v]) => v);
    if (others.length) {
      const p = document.createElement("span");
      p.className = "pill";
      p.textContent = "👤 " + (item.reasons.includes("assigned") ? "du + " : "") + others.join(", ");
      meta.appendChild(p);
    }

    item.reasons.forEach((r) => {
      const p = document.createElement("span");
      p.className = "pill reason";
      p.textContent = r === "assigned" ? "👤 zuständig" : "✏️ erstellt";
      meta.appendChild(p);
    });

    main.appendChild(meta);
    li.appendChild(main);

    const go = document.createElement("a");
    go.className = "mygo";
    go.href = `#/p/${item.pid}`;
    go.title = "Zum Projekt";
    go.textContent = "›";
    li.appendChild(go);
    return li;
  }

  function render() {
    const projects = getProjects();
    const cardsByProj = getAllCards();
    const items = [];

    for (const [pid, proj] of Object.entries(projects)) {
      if (proj.archived) continue;
      const cols = sortedColumns(proj.columns);
      if (!cols.length) continue;
      const firstCol = cols[0];
      const doneCol = cols[cols.length - 1];
      const colNameById = Object.fromEntries(cols.map((c) => [c.id, c.name]));

      for (const [id, c] of Object.entries(cardsByProj[pid] || {})) {
        const isAssigned = !!(c.assignees && c.assignees[session.nameKey]);
        const isCreated = c.createdBy === session.nameKey;
        if (!isAssigned && !isCreated) continue;

        const reasons = [];
        if (isAssigned) reasons.push("assigned");
        if (isCreated) reasons.push("created");
        const isDone = c.col === doneCol.id;

        items.push({
          id, pid,
          title: c.title,
          body: c.body,
          color: c.color,
          due: c.due || null,
          updatedAt: c.updatedAt || 0,
          assignees: c.assignees || {},
          reasons,
          done: isDone,
          projectName: proj.name,
          projectColor: proj.color || PALETTE[6],
          colName: colNameById[c.col] || firstCol.name,
          firstColId: firstCol.id,
          doneColId: doneCol.id
        });
      }
    }

    const visible = items.filter((i) => filter === "all" || i.reasons.includes(filter));
    const open = visible.filter((i) => !i.done).sort((a, b) => {
      if (a.due && b.due) return a.due.localeCompare(b.due) || (b.updatedAt - a.updatedAt);
      if (a.due) return -1;
      if (b.due) return 1;
      return b.updatedAt - a.updatedAt;
    });
    const done = visible.filter((i) => i.done).sort((a, b) => b.updatedAt - a.updatedAt);

    countEl.textContent = open.length ? `· ${open.length} offen` : "";
    emptyEl.hidden = open.length > 0;
    openEl.innerHTML = "";
    open.forEach((it) => openEl.appendChild(renderRow(it)));

    doneEl.innerHTML = "";
    done.forEach((it) => doneEl.appendChild(renderRow(it)));
    doneCountEl.textContent = String(done.length);
    doneBox.hidden = done.length === 0;
  }

  render();
  return { refresh: render, destroy() {} };
}
