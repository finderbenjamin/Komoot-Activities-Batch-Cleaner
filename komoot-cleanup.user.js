// ==UserScript==
// @name         Komoot Filtered Activity Cleaner
// @namespace    https://github.com/
// @version      1.1.0
// @description  Preview and delete only the activities currently filtered in the signed-in Komoot web interface.
// @match        https://www.komoot.com/*/user/*/activities*
// @match        https://www.komoot.de/*/user/*/activities*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(() => {
  "use strict";

  const APP = "komoot-filtered-activity-cleaner";
  const VERSION = "1.1.0";
  const CFG = Object.freeze({
    maxSelection: 500,
    attempts: 3,
    selectorTimeout: 6000,
    confirmEnableTimeout: 10000,
    removalTimeout: 12000,
    retryDelay: 900,
    afterDeleteDelay: 850,
    pauseEvery: 20,
    pauseMs: 2500,
    scrollDelay: 900,
    stableScrollRounds: 4,
    maxScrollRounds: 150
  });

  if (window.__KOMOOT_CLEANER__) {
    window.__KOMOOT_CLEANER__.open();
    return;
  }

  const state = {
    selection: [],
    results: [],
    running: false,
    cancelled: false,
    ui: {}
  };

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const norm = (value) => String(value || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim().toLowerCase();

  function visible(el) {
    if (!(el instanceof Element)) return false;
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return style.display !== "none" && style.visibility !== "hidden" && Number(style.opacity) !== 0 && rect.width > 0 && rect.height > 0;
  }

  function tourId(href) {
    try {
      return new URL(href, location.href).pathname.match(/\/(?:tour|t)\/(\d+)(?:\/|$)/)?.[1] || null;
    } catch {
      return null;
    }
  }

  function tourLinks(root = document) {
    return [...root.querySelectorAll('a[href*="/tour/"]')]
      .map((link) => ({ link, id: tourId(link.href) }))
      .filter((item) => item.id);
  }

  function idsInside(el) {
    return new Set(tourLinks(el).map((item) => item.id));
  }

  function controlsInside(el) {
    return [...el.querySelectorAll('button,[role="button"],a[role="button"]')].filter(visible);
  }

  function displayedTours() {
    const root = document.querySelector("main") || document.body;
    const map = new Map();
    for (const { link, id } of tourLinks(root)) {
      if (!map.has(id)) map.set(id, { id, url: link.href, title: "" });
    }
    return [...map.values()];
  }

  function findCard(id) {
    const links = tourLinks().filter((item) => item.id === id).map((item) => item.link);
    const candidates = [];

    for (const link of links) {
      let el = link;
      let depth = 0;
      while (el && el !== document.body && el !== document.documentElement && depth < 20) {
        const ids = idsInside(el);
        const rect = el.getBoundingClientRect();
        const controls = controlsInside(el);
        if (ids.size === 1 && ids.has(id) && controls.length >= 1 && rect.width >= 220 && rect.height >= 70) {
          candidates.push({ el, controls: controls.length, area: rect.width * rect.height });
        }
        if (ids.size > 1) break;
        el = el.parentElement;
        depth += 1;
      }
    }

    candidates.sort((a, b) => b.controls - a.controls || a.area - b.area);
    return candidates[0]?.el || null;
  }

  function titleOf(card, fallback = "Activity") {
    const heading = card?.querySelector("h1,h2,h3,h4,h5,h6");
    if (heading?.textContent?.trim()) return heading.textContent.replace(/\s+/g, " ").trim();
    const link = card && tourLinks(card).map((item) => item.link).find((item) => item.textContent?.trim());
    return link?.textContent?.replace(/\s+/g, " ").trim() || fallback;
  }

  function stillExists(id) {
    return tourLinks().some((item) => item.id === id);
  }

  function setStatus(text) {
    if (state.ui.status) state.ui.status.textContent = text;
  }

  function setProgress(done, total) {
    if (!state.ui.progress) return;
    state.ui.progress.value = total ? Math.round((done / total) * 100) : 0;
  }

  function log(text, level = "info") {
    const method = level === "error" ? "error" : level === "warn" ? "warn" : "log";
    console[method](`[Komoot Cleaner] ${text}`);
    if (!state.ui.log) return;
    const row = document.createElement("div");
    row.className = `${APP}__log-${level}`;
    row.textContent = `[${new Date().toLocaleTimeString()}] ${text}`;
    state.ui.log.append(row);
    state.ui.log.scrollTop = state.ui.log.scrollHeight;
  }

  function disableUi(disabled) {
    state.ui.buttons?.forEach((button) => { button.disabled = disabled; });
  }

  async function waitFor(fn, timeout = CFG.selectorTimeout, interval = 100) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      const result = fn();
      if (result) return result;
      await sleep(interval);
    }
    return null;
  }

  function escape() {
    const opts = { key: "Escape", code: "Escape", keyCode: 27, which: 27, bubbles: true, cancelable: true, composed: true };
    document.dispatchEvent(new KeyboardEvent("keydown", opts));
    document.dispatchEvent(new KeyboardEvent("keyup", opts));
  }

  async function closeTransientUi() {
    escape();
    await sleep(130);
    escape();
    await sleep(180);
  }

  function click(el) {
    if (!(el instanceof HTMLElement)) throw new Error("The target element is not clickable.");
    el.scrollIntoView({ block: "center", inline: "center" });
    el.focus({ preventScroll: true });
    el.click();
  }

  function dialogs() {
    return [...document.querySelectorAll('dialog,[role="dialog"],[aria-modal="true"]')].filter(visible);
  }

  // Komoot may render controls in either English or German.
  // Localized strings below are selectors only; the tool UI remains English.
  function visibilityDialogOpen() {
    return dialogs().some((dialog) => {
      const text = norm(dialog.textContent);
      return text.includes("für wen ist die tour sichtbar") || text.includes("who can see this tour");
    });
  }

  function actionCandidates(card) {
    const cardRect = card.getBoundingClientRect();
    return controlsInside(card)
      .filter((el) => !el.matches('a[href*="/tour/"]'))
      .filter((el) => {
        const rect = el.getBoundingClientRect();
        const meta = norm([el.getAttribute("aria-label"), el.getAttribute("title"), el.getAttribute("data-test-id"), el.getAttribute("data-testid")].join(" "));
        const text = norm(el.innerText || el.textContent);
        if (/(sichtbar|visibility|privacy)/.test(meta)) return false;
        const small = rect.width >= 12 && rect.height >= 12 && rect.width <= 110 && rect.height <= 110;
        const nearTop = rect.top <= cardRect.top + Math.min(170, cardRect.height * 0.65);
        const iconLike = !text || ["...", "⋯", "•••"].includes(text) || Boolean(el.querySelector("svg,img,[class*='icon']"));
        return small && nearTop && iconLike;
      })
      .map((el) => {
        const rect = el.getBoundingClientRect();
        const meta = norm([el.getAttribute("aria-label"), el.getAttribute("title"), el.getAttribute("data-test-id"), el.getAttribute("data-testid")].join(" "));
        let score = rect.right;
        if (el.getAttribute("aria-haspopup") === "menu") score += 300;
        if (/(mehr|more|option|aktion|action|menu|menü)/.test(meta)) score += 220;
        if (meta.includes("t_actions")) score += 180;
        return { el, score };
      })
      .sort((a, b) => b.score - a.score);
  }

  function deleteMenuItem() {
    const exact = [
      '[data-test-id="t_actions_delete"]',
      '[data-testid="t_actions_delete"]',
      '[role="menuitem"][aria-label="Löschen"]',
      '[role="menuitem"][aria-label="Delete"]'
    ];
    for (const selector of exact) {
      const match = [...document.querySelectorAll(selector)].find(visible);
      if (match) return match;
    }

    const openDialogs = dialogs();
    return [...document.querySelectorAll('button,[role="button"],[role="menuitem"],a')]
      .filter(visible)
      .filter((el) => !openDialogs.some((dialog) => dialog.contains(el)))
      .find((el) => ["löschen", "delete", "tour löschen", "aktivität löschen", "delete tour", "delete activity"].includes(norm(el.innerText || el.textContent || el.getAttribute("aria-label") || el.getAttribute("title")))) || null;
  }

  function confirmButton() {
    for (const selector of ['[data-test-id="t_actions_delete_confirm"]', '[data-testid="t_actions_delete_confirm"]']) {
      const match = [...document.querySelectorAll(selector)].find(visible);
      if (match) return match;
    }
    const root = dialogs().at(-1);
    if (!root) return null;
    return [...root.querySelectorAll('button,[role="button"]')]
      .filter(visible)
      .find((el) => ["löschen", "delete", "endgültig löschen", "delete permanently"].includes(norm(el.innerText || el.textContent || el.getAttribute("aria-label")))) || null;
  }

  function enabled(el) {
    if (!(el instanceof HTMLElement)) return false;
    return !("disabled" in el && el.disabled) && el.getAttribute("disabled") === null && el.getAttribute("aria-disabled") !== "true";
  }

  async function openDeleteMenu(card, title) {
    const candidates = actionCandidates(card);
    if (!candidates.length) throw new Error(`Could not find the action menu for "${title}".`);

    for (const candidate of candidates.slice(0, 4)) {
      await closeTransientUi();
      click(candidate.el);
      await sleep(250);
      if (visibilityDialogOpen()) {
        await closeTransientUi();
        continue;
      }
      const item = await waitFor(deleteMenuItem, 1900, 80);
      if (item) return item;
    }
    throw new Error(`Could not find the Delete menu item for "${title}".`);
  }

  async function confirmDelete(title) {
    const initial = await waitFor(confirmButton, CFG.selectorTimeout, 80);
    if (!initial) throw new Error(`Could not find the deletion confirmation for "${title}".`);

    const active = await waitFor(() => {
      const current = confirmButton();
      return current && enabled(current) ? current : null;
    }, CFG.confirmEnableTimeout, 100);

    if (!active) throw new Error(`The confirmation button for "${title}" stayed disabled.`);
    click(active);

    const closed = await waitFor(() => !confirmButton(), CFG.selectorTimeout, 100);
    if (!closed) throw new Error(`Komoot did not process the confirmation for "${title}".`);
  }

  async function deleteOnce(tour) {
    const card = findCard(tour.id);
    if (!card) {
      if (!stillExists(tour.id)) return { alreadyGone: true };
      throw new Error(`Could not find activity card ${tour.id}.`);
    }

    const title = titleOf(card, tour.title || "Activity");
    card.scrollIntoView({ behavior: "auto", block: "center" });
    await sleep(250);
    await closeTransientUi();

    const item = await openDeleteMenu(card, title);
    click(item);
    await confirmDelete(title);

    const removed = await waitFor(() => !stillExists(tour.id), CFG.removalTimeout, 180);
    if (!removed) throw new Error(`"${title}" is still visible after confirmation.`);

    await sleep(CFG.afterDeleteDelay);
    return { alreadyGone: false };
  }

  async function deleteWithRetries(tour, index, total) {
    let lastError;
    for (let attempt = 1; attempt <= CFG.attempts; attempt += 1) {
      if (state.cancelled) throw new Error("Cancelled by the user.");
      if (!stillExists(tour.id)) return { status: "already-gone", attempts: attempt - 1 };

      try {
        log(`${index}/${total}: "${tour.title || tour.id}" - attempt ${attempt}/${CFG.attempts}`);
        const result = await deleteOnce(tour);
        return { status: result.alreadyGone ? "already-gone" : "deleted", attempts: attempt };
      } catch (error) {
        lastError = error;
        log(`${index}/${total}: ${error.message}`, attempt < CFG.attempts ? "warn" : "error");
        await closeTransientUi();
        if (attempt < CFG.attempts) await sleep(CFG.retryDelay * attempt);
      }
    }
    throw lastError || new Error("Unknown deletion error.");
  }

  function removeHighlights() {
    document.querySelectorAll(`[data-${APP}-selected]`).forEach((card) => {
      card.style.removeProperty("outline");
      card.style.removeProperty("outline-offset");
      card.removeAttribute(`data-${APP}-selected`);
    });
  }

  function highlight() {
    removeHighlights();
    for (const tour of state.selection) {
      const card = findCard(tour.id);
      if (!card) continue;
      card.style.setProperty("outline", "4px solid #dc2626", "important");
      card.style.setProperty("outline-offset", "3px", "important");
      card.setAttribute(`data-${APP}-selected`, tour.id);
    }
  }

  function capture() {
    if (state.running) return;
    const tours = displayedTours();
    if (tours.length > CFG.maxSelection) throw new Error(`${tours.length} activities exceed the safety limit of ${CFG.maxSelection}.`);
    state.selection = tours.map((tour) => ({ ...tour, title: titleOf(findCard(tour.id), "Activity") }));
    highlight();
    state.ui.count.textContent = String(state.selection.length);
    setStatus(`${state.selection.length} activities captured as a fixed selection.`);
    log(`${state.selection.length} currently filtered activities selected.`);
  }

  async function loadAll() {
    if (state.running) return;
    state.running = true;
    state.cancelled = false;
    disableUi(true);
    setStatus("Loading filtered activities...");

    try {
      let stable = 0;
      let oldCount = 0;
      let oldHeight = 0;
      for (let round = 0; round < CFG.maxScrollRounds && stable < CFG.stableScrollRounds; round += 1) {
        window.scrollTo({ top: document.body.scrollHeight, behavior: "auto" });
        await sleep(CFG.scrollDelay);
        const count = displayedTours().length;
        const height = document.body.scrollHeight;
        setStatus(`Loaded: ${count} activities`);
        stable = count === oldCount && height === oldHeight ? stable + 1 : 0;
        oldCount = count;
        oldHeight = height;
      }
      window.scrollTo({ top: 0, behavior: "auto" });
      await sleep(250);
      capture();
    } finally {
      state.running = false;
      disableUi(false);
    }
  }

  function exportCsv() {
    const rows = [["ID", "Title", "URL", "Status", "Attempts", "Error"], ...state.results.map((r) => [r.id, r.title, r.url, r.status, r.attempts, r.error || ""])];
    const q = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;
    const csv = rows.map((row) => row.map(q).join(";")).join("\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `komoot-cleanup-${new Date().toISOString().slice(0, 19).replaceAll(":", "-")}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function run(mode) {
    if (state.running) return;
    if (!state.selection.length) return alert("Capture the current selection first.");

    const selected = mode === "test" ? state.selection.slice(0, 1) : [...state.selection];
    const phrase = mode === "test" ? "DELETE 1" : `DELETE ${selected.length}`;
    if (prompt(`${selected.length} highlighted activity/activity(s) will be permanently deleted.\n\nType exactly:\n${phrase}`) !== phrase) return;
    if (!confirm(`Permanently delete ${selected.length} highlighted activity/activity(s)?`)) return;

    state.running = true;
    state.cancelled = false;
    state.results = [];
    disableUi(true);
    setProgress(0, selected.length);

    let deleted = 0;
    let skipped = 0;
    let failed = 0;

    try {
      for (let i = 0; i < selected.length; i += 1) {
        if (state.cancelled) break;
        const tour = selected[i];
        try {
          const outcome = await deleteWithRetries(tour, i + 1, selected.length);
          outcome.status === "deleted" ? deleted += 1 : skipped += 1;
          state.results.push({ ...tour, ...outcome, error: "" });
        } catch (error) {
          failed += 1;
          state.results.push({ ...tour, status: "failed", attempts: CFG.attempts, error: error.message });
          log(`Skipped: ${tour.title || tour.id}`, "error");
        }

        setProgress(i + 1, selected.length);
        setStatus(`Processed ${i + 1}/${selected.length} · deleted ${deleted} · skipped ${skipped} · failed ${failed}`);
        if ((i + 1) % CFG.pauseEvery === 0 && i + 1 < selected.length) await sleep(CFG.pauseMs);
      }
    } finally {
      state.running = false;
      disableUi(false);
      removeHighlights();
      state.selection = state.selection.filter((tour) => stillExists(tour.id));
      state.ui.count.textContent = String(state.selection.length);
      setStatus(state.cancelled ? `Cancelled · deleted ${deleted} · failed ${failed}` : `Finished · deleted ${deleted} · failed ${failed}`);
      if (state.results.length) exportCsv();
    }
  }

  function cancel() {
    if (!state.running) return;
    state.cancelled = true;
    setStatus("Cancellation requested. The current step will finish first...");
  }

  function styles() {
    const style = document.createElement("style");
    style.id = `${APP}-styles`;
    style.textContent = `
      #${APP}-launcher{position:fixed;right:20px;bottom:20px;z-index:2147483646;border:0;border-radius:999px;padding:12px 18px;background:#111827;color:#fff;font:700 14px system-ui;box-shadow:0 8px 30px #0005;cursor:pointer}
      #${APP}-panel{position:fixed;right:20px;bottom:76px;z-index:2147483647;width:min(430px,calc(100vw - 32px));max-height:calc(100vh - 110px);overflow:auto;box-sizing:border-box;border:1px solid #1113;border-radius:16px;padding:18px;background:#fff;color:#111827;font:14px/1.45 system-ui;box-shadow:0 18px 60px #0005}
      #${APP}-panel[hidden]{display:none!important}.kfc-head{display:flex;justify-content:space-between;align-items:center}.kfc-head h2{margin:0}.kfc-close{border:0;background:transparent;font-size:22px;cursor:pointer}.kfc-note{padding:10px 12px;border-radius:10px;background:#fff7ed;color:#9a3412}.kfc-summary{display:flex;gap:8px;align-items:baseline}.kfc-count{font-size:30px;font-weight:800}.kfc-buttons{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:12px 0}.kfc-btn{border:1px solid #d1d5db;border-radius:9px;padding:10px;background:#f9fafb;font-weight:700;cursor:pointer}.kfc-btn:disabled{opacity:.5}.kfc-danger{background:#dc2626;color:#fff;border-color:#dc2626}.kfc-test{background:#f59e0b;border-color:#f59e0b}.kfc-status{min-height:42px;margin:10px 0}.kfc-progress{width:100%}.kfc-log{height:170px;overflow:auto;margin-top:12px;padding:9px;border-radius:8px;background:#111827;color:#e5e7eb;font:12px/1.45 ui-monospace,monospace}.kfc-log-warn{color:#fbbf24}.kfc-log-error{color:#fca5a5}.kfc-foot{margin-top:10px;color:#6b7280;font-size:12px}
    `;
    document.head.append(style);
  }

  function button(label, className, handler) {
    const el = document.createElement("button");
    el.type = "button";
    el.className = `kfc-btn ${className || ""}`;
    el.textContent = label;
    el.addEventListener("click", async () => {
      try { await handler(); } catch (error) { log(error.message, "error"); setStatus(`Error: ${error.message}`); }
    });
    state.ui.buttons.push(el);
    return el;
  }

  function ui() {
    styles();
    const launcher = document.createElement("button");
    launcher.id = `${APP}-launcher`;
    launcher.textContent = "Komoot Cleanup";

    const panel = document.createElement("section");
    panel.id = `${APP}-panel`;
    panel.hidden = true;
    panel.innerHTML = `
      <div class="kfc-head"><h2>Komoot Cleanup</h2><button class="kfc-close" aria-label="Close">×</button></div>
      <p class="kfc-note">Only the captured and highlighted activities will be processed. Deleted activities cannot be restored.</p>
      <div class="kfc-summary"><span class="kfc-count">0</span><span>activities selected</span></div>
      <div class="kfc-buttons"></div>
      <div class="kfc-status">No selection captured yet.</div>
      <progress class="kfc-progress" max="100" value="0"></progress>
      <div class="kfc-log"></div>
      <div class="kfc-foot">Version ${VERSION} · unofficial · no login credentials required</div>`;

    state.ui = {
      ...state.ui,
      panel,
      buttons: [],
      count: panel.querySelector(".kfc-count"),
      status: panel.querySelector(".kfc-status"),
      progress: panel.querySelector(".kfc-progress"),
      log: panel.querySelector(".kfc-log")
    };

    panel.querySelector(".kfc-buttons").append(
      button("Load all results", "", loadAll),
      button("Capture selection", "", async () => capture()),
      button("Highlight preview", "", async () => { if (!state.selection.length) capture(); highlight(); }),
      button("Test one", "kfc-test", async () => run("test")),
      button("Delete all", "kfc-danger", async () => run("all")),
      button("Cancel run", "", async () => cancel())
    );

    launcher.addEventListener("click", () => {
      panel.hidden = !panel.hidden;
      if (!panel.hidden && !state.selection.length) {
        try { capture(); } catch (error) { log(error.message, "error"); }
      }
    });
    panel.querySelector(".kfc-close").addEventListener("click", () => { panel.hidden = true; });
    document.body.append(launcher, panel);
    log(`Version ${VERSION} loaded.`);
  }

  function open() { state.ui.panel.hidden = false; }
  function destroy() {
    removeHighlights();
    document.getElementById(`${APP}-launcher`)?.remove();
    document.getElementById(`${APP}-panel`)?.remove();
    document.getElementById(`${APP}-styles`)?.remove();
    delete window.__KOMOOT_CLEANER__;
  }

  window.__KOMOOT_CLEANER__ = { version: VERSION, open, destroy, capture, loadAll };
  ui();
})();
