import {
  PALETTE,
  LEITUNG_CODE_PREFIX,
  esc,
  spaceRef,
  get,
  set,
  update
} from "./db.js?v=3";

function fmtTime(ts) {
  if (!ts || typeof ts !== "number") return "unbekannt";
  try {
    return new Intl.DateTimeFormat("de-DE", {
      dateStyle: "short",
      timeStyle: "short"
    }).format(new Date(ts));
  } catch {
    return "aktiv";
  }
}

function showConfirmModal(modalRoot, { title, message, confirmText = "Bestätigen", danger = true }) {
  return new Promise((resolve) => {
    modalRoot.innerHTML = `
      <div class="modal" id="admConfirmModal">
        <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="admConfTitle">
          <h3 id="admConfTitle">${esc(title)}</h3>
          <p class="muted" style="margin:8px 0 0">${esc(message)}</p>
          <div class="modal-actions">
            <span class="spacer"></span>
            <button class="btn" id="admConfNo" type="button">Abbrechen</button>
            <button class="btn ${danger ? "danger" : "primary"}" id="admConfYes" type="button">${esc(confirmText)}</button>
          </div>
        </div>
      </div>
    `;
    const modal = document.getElementById("admConfirmModal");
    function finish(val) {
      document.removeEventListener("keydown", onKey);
      modalRoot.innerHTML = "";
      resolve(val);
    }
    function onKey(e) {
      if (e.key === "Escape") finish(false);
    }
    document.addEventListener("keydown", onKey);
    modal.addEventListener("click", (e) => {
      if (e.target === modal) finish(false);
    });
    document.getElementById("admConfNo").addEventListener("click", () => finish(false));
    document.getElementById("admConfYes").addEventListener("click", () => finish(true));
    setTimeout(() => document.getElementById("admConfNo")?.focus(), 20);
  });
}

async function confirmTwice(modalRoot, title1, msg1, title2, msg2, confirmText = "Endgültig ausführen") {
  const ok1 = await showConfirmModal(modalRoot, { title: title1, message: msg1, confirmText: "Weiter", danger: true });
  if (!ok1) return false;
  return showConfirmModal(modalRoot, { title: title2, message: msg2, confirmText, danger: true });
}

export function mountAdmin(root, ctx) {
  const modalRoot = document.getElementById("modalRoot");

  function render() {
    if (!ctx.isAdmin()) {
      root.innerHTML = `
        <div class="page-head">
          <div class="ph-left">
            <a class="btn small" href="#/">‹ Projekte</a>
            <h1>Verwaltung</h1>
          </div>
        </div>
        <p class="muted">Dieser Bereich ist nur nach Admin-Anmeldung sichtbar. <a href="#/">Zurück zu den Projekten</a></p>
      `;
      return;
    }

    const { sid, session } = ctx;
    const settings = ctx.getSettings();
    const projects = ctx.getProjects();
    const allCards = ctx.getAllCards();
    const members = ctx.getMembers();
    const leitung = ctx.isLeitung();
    const hasPrev = ctx.hasPrevSpace();

    const projEntries = Object.entries(projects);
    const activeCount = projEntries.filter(([, p]) => !p.archived).length;
    const archCount = projEntries.filter(([, p]) => p.archived).length;
    let totalCards = 0;
    for (const map of Object.values(allCards)) {
      totalCards += Object.keys(map || {}).length;
    }

    const sortedMembers = Object.entries(members).sort((a, b) => (b[1]?.lastSeen || 0) - (a[1]?.lastSeen || 0));
    const sortedProjects = projEntries
      .map(([id, p]) => ({ id, ...p, cardCount: Object.keys(allCards[id] || {}).length }))
      .sort((a, b) => (!!a.archived - !!b.archived) || ((a.createdAt || 0) - (b.createdAt || 0)));

    root.innerHTML = `
      <div class="page-head">
        <div class="ph-left">
          <a class="btn small" href="#/">‹ Projekte</a>
          <h1>Verwaltung (Admin)</h1>
        </div>
        <div class="ph-right">
          <button class="btn danger" id="admLogoutBtn" type="button">Admin abmelden</button>
        </div>
      </div>

      <div class="admin-grid">
        <section class="panel" id="admPanelSpace">
          <div class="panel-head">
            <h2>1. Raum & Leitungsraum</h2>
            <span class="badge">${leitung ? "Leitungsraum" : `Code: ${esc(session.code || "")}`}</span>
          </div>
          <p class="muted small" style="margin:0">
            Projekte: <strong>${activeCount}</strong> aktiv · <strong>${archCount}</strong> archiviert ·
            Karten: <strong>${totalCards}</strong> ·
            Mitglieder: <strong>${sortedMembers.length}</strong>
          </p>
          ${
            leitung
              ? `<p class="small" style="margin:0">Du bist aktuell im geschützten <strong>Leitungsraum</strong> (${esc(LEITUNG_CODE_PREFIX)}SFZ2020). Daten hier sind komplett vom Kinder-Raum getrennt.</p>
                 <div style="display:flex;flex-wrap:wrap;gap:8px">
                   <button class="btn primary" id="admBackSpace" type="button">${hasPrev ? "Zurück zum Gruppenraum" : "Anderen Raum öffnen"}</button>
                 </div>`
              : `<p class="small" style="margin:0">Der geheime Leitungsraum ist ein eigener Raum nur für Leitung/Betreuer — Kinder sehen ihn nicht.</p>
                 <div style="display:flex;flex-wrap:wrap;gap:8px">
                   <button class="btn primary" id="admToLeitung" type="button">In geheimen Leitungsraum wechseln</button>
                 </div>`
          }
        </section>

        <section class="panel" id="admPanelRules">
          <div class="panel-head">
            <h2>2. Regeln für Kinder</h2>
          </div>
          <label class="rule-check">
            <input type="checkbox" id="ruleDel" ${settings.adminOnlyDelete ? "checked" : ""}>
            <span>
              <strong>Projekte nur als Admin endgültig löschen</strong>
              <small>Versteckt den „Endgültig löschen“-Button im Archiv für Kinder.</small>
            </span>
          </label>
          <label class="rule-check">
            <input type="checkbox" id="ruleWb" ${settings.adminOnlyClearWb ? "checked" : ""}>
            <span>
              <strong>Whiteboard „Leeren“ nur für Admin</strong>
              <small>Kinder können weiter zeichnen &amp; einzelne Elemente löschen, aber nicht das ganze Board auf einmal leeren.</small>
            </span>
          </label>
          <label class="rule-check">
            <input type="checkbox" id="ruleCreate" ${settings.adminOnlyCreate ? "checked" : ""}>
            <span>
              <strong>Neue Projekte nur als Admin anlegen</strong>
              <small>Versteckt „+ Neues Projekt“ für Kinder, wenn Projekte vorgegeben werden sollen.</small>
            </span>
          </label>
        </section>

        <section class="panel" id="admPanelMembers">
          <div class="panel-head">
            <h2>3. Mitglieder (${sortedMembers.length})</h2>
          </div>
          <div class="users" id="admMembersList">
            ${
              sortedMembers.length
                ? sortedMembers.map(([uid, m]) => `
                  <div class="admin-item">
                    <div class="admin-item-info">
                      <span class="dot" style="--pc:${esc(m?.color || PALETTE[0])};width:11px;height:11px;border-radius:50%;background:var(--pc);flex:none"></span>
                      <div class="admin-item-meta">
                        <strong>${esc(m?.name || uid)}${uid === session.nameKey ? " (du)" : ""}</strong>
                        <small>Zuletzt gesehen: ${esc(fmtTime(m?.lastSeen))}</small>
                      </div>
                    </div>
                    <div class="admin-item-actions">
                      <button class="btn small danger" type="button" data-rm-member="${esc(uid)}" data-mname="${esc(m?.name || uid)}" ${uid === session.nameKey ? "disabled title='Eigenen aktiven Eintrag nicht entfernen'" : ""}>Entfernen</button>
                    </div>
                  </div>
                `).join("")
                : `<p class="muted small" style="margin:0">Noch keine Mitglieder registriert.</p>`
            }
          </div>
        </section>

        <section class="panel" id="admPanelProjects">
          <div class="panel-head">
            <h2>4. Projekte (${sortedProjects.length})</h2>
          </div>
          <div class="admin-list" id="admProjList">
            ${
              sortedProjects.length
                ? sortedProjects.map((p) => `
                  <div class="admin-item">
                    <div class="admin-item-info">
                      <span class="dot" style="--pc:${esc(p.color || PALETTE[6])};width:11px;height:11px;border-radius:50%;background:var(--pc);flex:none"></span>
                      <div class="admin-item-meta">
                        <strong>${esc(p.name || "Projekt")}</strong>
                        <small>${p.cardCount} Karten${p.archived ? " · Archiviert" : ""}</small>
                      </div>
                    </div>
                    <div class="admin-item-actions">
                      <a class="btn small" href="#/p/${esc(p.id)}">Öffnen</a>
                      <button class="btn small" type="button" data-adm-arch="${esc(p.id)}" data-arch="${p.archived ? "1" : "0"}">${p.archived ? "Wiederherstellen" : "Archivieren"}</button>
                      <button class="btn small danger" type="button" data-adm-del="${esc(p.id)}" data-pname="${esc(p.name || "Projekt")}">Endgültig löschen</button>
                    </div>
                  </div>
                `).join("")
                : `<p class="muted small" style="margin:0">Keine Projekte in diesem Raum.</p>`
            }
          </div>
        </section>

        <section class="panel" id="admPanelBackup">
          <div class="panel-head">
            <h2>5. Datensicherung</h2>
          </div>
          <p class="muted small" style="margin:0">
            Exportiert alle Projekte, Aufgabenkarten, Whiteboards, Regeln und Mitglieder dieses Raums als JSON-Datei.
          </p>
          <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center">
            <button class="btn primary" id="admBackupDown" type="button">Backup herunterladen (JSON)</button>
            <label class="btn" for="admBackupFile" style="margin:0;cursor:pointer">Backup einspielen (JSON)</label>
            <input type="file" id="admBackupFile" accept=".json,application/json" hidden>
          </div>
        </section>
      </div>
    `;

    document.getElementById("admLogoutBtn").addEventListener("click", () => {
      ctx.adminLogout();
    });

    document.getElementById("admToLeitung")?.addEventListener("click", async () => {
      await ctx.switchToLeitung();
    });

    document.getElementById("admBackSpace")?.addEventListener("click", async () => {
      await ctx.switchBack();
    });

    async function saveRule(key, val) {
      try {
        await update(spaceRef(sid, "settings"), { [key]: val });
        ctx.showToast("Regel gespeichert.");
      } catch {
        ctx.showToast("Regel konnte nicht gespeichert werden.");
      }
    }
    document.getElementById("ruleDel").addEventListener("change", (e) => saveRule("adminOnlyDelete", e.target.checked));
    document.getElementById("ruleWb").addEventListener("change", (e) => saveRule("adminOnlyClearWb", e.target.checked));
    document.getElementById("ruleCreate").addEventListener("change", (e) => saveRule("adminOnlyCreate", e.target.checked));

    root.querySelectorAll("[data-rm-member]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const uid = btn.dataset.rmMember;
        const mname = btn.dataset.mname || uid;
        const ok = await showConfirmModal(modalRoot, {
          title: "Mitglied entfernen",
          message: `„${mname}“ aus der Mitgliederliste entfernen und von allen Karten austragen?`,
          confirmText: "Entfernen",
          danger: true
        });
        if (!ok) return;
        const patch = { [`members/${uid}`]: null };
        for (const [pid, cards] of Object.entries(ctx.getAllCards())) {
          for (const [cid, c] of Object.entries(cards || {})) {
            if (c?.assignees && c.assignees[uid]) {
              patch[`cards/${pid}/${cid}/assignees/${uid}`] = null;
            }
          }
        }
        try {
          await update(spaceRef(sid), patch);
          ctx.showToast(`„${mname}“ entfernt.`);
        } catch {
          ctx.showToast("Entfernen fehlgeschlagen.");
        }
      });
    });

    root.querySelectorAll("[data-adm-arch]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const pid = btn.dataset.admArch;
        const nextArch = btn.dataset.arch !== "1";
        try {
          await update(spaceRef(sid, `projects/${pid}`), { archived: nextArch });
          ctx.showToast(nextArch ? "Projekt archiviert." : "Projekt wiederhergestellt.");
        } catch {
          ctx.showToast("Aktion fehlgeschlagen.");
        }
      });
    });

    root.querySelectorAll("[data-adm-del]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const pid = btn.dataset.admDel;
        const pname = btn.dataset.pname || "Projekt";
        const ok = await confirmTwice(
          modalRoot,
          "Projekt löschen?",
          `Projekt „${pname}“ mit allen Karten und seinem Whiteboard wirklich löschen?`,
          "Endgültig löschen?",
          `Letzte Sicherheitsabfrage: Alle Daten von „${pname}“ werden unwiderruflich gelöscht.`,
          "Endgültig löschen"
        );
        if (!ok) return;
        try {
          await update(spaceRef(sid), {
            [`projects/${pid}`]: null,
            [`cards/${pid}`]: null,
            [`wb/${pid}`]: null
          });
          ctx.showToast("Projekt endgültig gelöscht.");
        } catch {
          ctx.showToast("Löschen fehlgeschlagen.");
        }
      });
    });

    document.getElementById("admBackupDown").addEventListener("click", async () => {
      try {
        const snap = await get(spaceRef(sid));
        const data = snap.val() || {};
        const payload = JSON.stringify(data, null, 2);
        const blob = new Blob([payload], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        const day = new Date().toISOString().slice(0, 10);
        const codeSlug = (session.code || "raum").toLowerCase().replace(/[^a-z0-9_-]+/g, "-");
        a.href = url;
        a.download = `sfz-board-${codeSlug}-${day}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        ctx.showToast("Backup heruntergeladen.");
      } catch {
        ctx.showToast("Backup-Download fehlgeschlagen.");
      }
    });

    document.getElementById("admBackupFile").addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (!file) return;
      let data;
      try {
        const text = await file.text();
        data = JSON.parse(text);
      } catch {
        ctx.showToast("Ungültige JSON-Datei.");
        return;
      }
      if (!data || typeof data !== "object" || Array.isArray(data) || (!data.meta && !data.projects && !data.cards && !data.wb && !data.settings)) {
        ctx.showToast("Datei ist kein gültiges SFZ-Board-Backup.");
        return;
      }
      const projCount = Object.keys(data.projects || {}).length;
      const ok = await confirmTwice(
        modalRoot,
        "Backup einspielen?",
        `Die Datei enthält ${projCount} Projekt(e). Der aktuelle Raum-Inhalt wird dadurch überschrieben!`,
        "Überschreiben bestätigen?",
        "Alle aktuellen Projekte, Karten und Whiteboards in diesem Raum werden durch das Backup ersetzt.",
        "Backup jetzt einspielen"
      );
      if (!ok) return;
      try {
        if (!data.meta) data.meta = { name: leitung ? "Leitungsraum" : "SFZ", createdAt: Date.now() };
        await set(spaceRef(sid), data);
        ctx.showToast("Backup erfolgreich eingespielt.");
      } catch {
        ctx.showToast("Backup-Import fehlgeschlagen.");
      }
    });
  }

  render();
  return {
    refresh: render,
    destroy() {}
  };
}
