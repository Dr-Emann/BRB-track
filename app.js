(function () {
  "use strict";

  const STORAGE_KEY = "brbTrack.v1";
  const CUSTOM = "custom";

  const DEFAULTS = {
    items: ["Necklace", "Earrings", "Plant pot"],
    prices: [5, 10, 20],
    methods: ["Cash", "Venmo", "Cash App", "PayPal", "Zelle"],
    startingCash: 0,
    sales: [],
    lastExportAt: null, // ISO time of the last CSV export or backup download
  };

  // Remind to export when sales have gone unexported this long (Safari can
  // wipe site data after ~7 days without a visit).
  const REMIND_AFTER_MS = 6 * 60 * 60 * 1000;
  const REMIND_AFTER_COUNT = 15;

  // ---------- state ----------

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return Object.assign(structuredClone(DEFAULTS), JSON.parse(raw));
    } catch (e) {
      console.error("Could not read saved data", e);
    }
    return structuredClone(DEFAULTS);
  }

  let saveFailed = false;
  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      saveFailed = false;
    } catch (e) {
      console.error("Could not save", e);
      if (!saveFailed) {
        alert("Could not save to this browser (storage full or blocked, e.g. private browsing). " +
          "Export your CSV now so nothing is lost.");
      }
      saveFailed = true;
    }
  }

  const state = load();
  const sel = { item: null, price: null, method: null };

  // ---------- helpers ----------

  const $ = (s) => document.querySelector(s);
  const money = (n) => "$" + (Math.round(n * 100) / 100).toFixed(2);
  const round2 = (n) => Math.round(n * 100) / 100;
  const isCash = (m) => m.trim().toLowerCase() === "cash";

  function el(tag, props, children) {
    const e = document.createElement(tag);
    if (props) Object.assign(e, props);
    (children || []).forEach((c) => e.append(c));
    return e;
  }

  function fmtTime(ts) {
    const d = new Date(ts);
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric" }) +
      " " + d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  }

  // ---------- tabs ----------

  document.querySelectorAll(".tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b === btn));
      document.querySelectorAll(".panel").forEach((p) => p.classList.toggle("active", p.id === btn.dataset.tab));
    });
  });

  // ---------- entry ----------

  function choiceButtons(container, values, current, label, onPick) {
    container.replaceChildren(...values.map((v) => {
      const b = el("button", { type: "button", textContent: label(v) });
      if (v === current) b.classList.add("selected");
      b.addEventListener("click", () => onPick(v));
      return b;
    }));
  }

  function currentPrice() {
    if (sel.price === CUSTOM) {
      const v = parseFloat($("#custom-price").value);
      return isFinite(v) && v >= 0 ? v : null;
    }
    return sel.price;
  }

  function currentQty() {
    const q = parseInt($("#qty").value, 10);
    return q > 0 ? q : 1;
  }

  function renderSell() {
    if (!state.items.includes(sel.item)) sel.item = null;
    if (sel.price !== CUSTOM && !state.prices.includes(sel.price)) sel.price = null;
    if (!state.methods.includes(sel.method)) sel.method = null;

    choiceButtons($("#item-buttons"), state.items, sel.item, String, (v) => { sel.item = v; renderSell(); });
    choiceButtons($("#price-buttons"), [...state.prices, CUSTOM], sel.price,
      (v) => (v === CUSTOM ? "Custom" : money(v)),
      (v) => {
        sel.price = v;
        renderSell();
        if (v === CUSTOM) $("#custom-price").focus();
      });
    choiceButtons($("#method-buttons"), state.methods, sel.method, String, (v) => { sel.method = v; renderSell(); });

    $("#custom-price-wrap").classList.toggle("hidden", sel.price !== CUSTOM);
    updateSummary();
  }

  function updateSummary() {
    const price = currentPrice();
    const qty = currentQty();
    const ready = sel.item && price !== null && sel.method;
    $("#record").disabled = !ready;
    $("#sale-summary").textContent = ready
      ? `${qty} × ${sel.item} @ ${money(price)} = ${money(qty * price)} via ${sel.method}`
      : "Pick an item, price, and payment method.";
  }

  $("#custom-price").addEventListener("input", updateSummary);
  $("#qty").addEventListener("input", updateSummary);

  let flashTimer;
  $("#record").addEventListener("click", () => {
    const price = currentPrice();
    if (!sel.item || price === null || !sel.method) return;
    const sale = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      ts: new Date().toISOString(),
      item: sel.item,
      price: round2(price),
      qty: currentQty(),
      method: sel.method,
      note: $("#note").value.trim(),
    };
    state.sales.push(sale);
    save();
    requestPersist();

    sel.item = null;
    sel.price = null;
    sel.method = null;
    $("#qty").value = 1;
    $("#note").value = "";
    $("#custom-price").value = "";
    renderAll();

    $("#flash").textContent = `Recorded ${money(sale.price * sale.qty)} — ${sale.item}`;
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => ($("#flash").textContent = ""), 2500);
  });

  // ---------- grid + totals ----------

  function computeTotals() {
    const byMethod = new Map(state.methods.map((m) => [m, 0]));
    let total = 0;
    for (const s of state.sales) {
      const line = s.price * s.qty;
      total += line;
      byMethod.set(s.method, (byMethod.get(s.method) || 0) + line);
    }
    let cashSales = 0;
    byMethod.forEach((v, m) => { if (isCash(m)) cashSales += v; });
    return { total, byMethod, cashSales, cashOnHand: state.startingCash + cashSales };
  }

  function stat(label, value, cls) {
    return el("div", { className: "stat " + (cls || "") }, [
      el("div", { className: "label", textContent: label }),
      el("div", { className: "value", textContent: value }),
    ]);
  }

  function renderSales() {
    const t = computeTotals();
    const stats = [
      stat(`Total sales (${state.sales.length})`, money(t.total), "main"),
      stat("Cash on hand", money(t.cashOnHand)),
    ];
    t.byMethod.forEach((v, m) => stats.push(stat(m, money(v))));
    stats.push(stat("Starting cash", money(state.startingCash)));
    $("#totals").replaceChildren(...stats);

    let running = 0;
    const rows = state.sales.map((s, i) => {
      const line = s.price * s.qty;
      running += line;
      const del = el("button", { className: "del", title: "Delete sale", textContent: "✕" });
      del.addEventListener("click", () => {
        if (confirm(`Delete sale #${i + 1}: ${s.qty} × ${s.item} (${money(line)})?`)) {
          state.sales = state.sales.filter((x) => x.id !== s.id);
          save();
          renderAll();
        }
      });
      return el("tr", null, [
        el("td", { textContent: i + 1 }),
        el("td", { textContent: fmtTime(s.ts) }),
        el("td", { textContent: s.item }),
        el("td", { className: "num", textContent: s.qty }),
        el("td", { className: "num", textContent: money(s.price) }),
        el("td", { className: "num", textContent: money(line) }),
        el("td", { textContent: s.method }),
        el("td", { textContent: s.note || "" }),
        el("td", { className: "num", textContent: money(running) }),
        el("td", null, [del]),
      ]);
    });
    // newest first, so the latest sale is visible without scrolling
    $("#sales-table tbody").replaceChildren(...rows.reverse());
    $("#no-sales").classList.toggle("hidden", state.sales.length > 0);
  }

  // ---------- CSV ----------

  function csvCell(v) {
    const s = String(v ?? "");
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function buildCsv() {
    const lines = [["timestamp", "item", "qty", "price", "total", "method", "note", "running_total"]];
    let running = 0;
    for (const s of state.sales) {
      const line = round2(s.price * s.qty);
      running = round2(running + line);
      lines.push([s.ts, s.item, s.qty, s.price.toFixed(2), line.toFixed(2), s.method, s.note, running.toFixed(2)]);
    }
    const t = computeTotals();
    lines.push([]);
    lines.push(["summary"]);
    lines.push(["total sales", round2(t.total).toFixed(2)]);
    t.byMethod.forEach((v, m) => lines.push([m, round2(v).toFixed(2)]));
    lines.push(["starting cash", round2(state.startingCash).toFixed(2)]);
    lines.push(["cash on hand", round2(t.cashOnHand).toFixed(2)]);
    return lines.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  }

  function download(text, filename, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = el("a", { href: url, download: filename });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function dateStamp() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function markExported() {
    state.lastExportAt = new Date().toISOString();
    save();
    renderAll();
  }

  $("#export").addEventListener("click", () => {
    download(buildCsv(), `brb-sales-${dateStamp()}.csv`, "text/csv;charset=utf-8");
    markExported();
  });

  // ---------- setup ----------

  function parseEntry(listName, raw) {
    if (listName === "prices") {
      const n = parseFloat(raw);
      return isFinite(n) && n >= 0 ? round2(n) : null;
    }
    const s = String(raw).trim();
    return s ? s : null;
  }

  function renderEditList(listName) {
    const ul = $(`#${listName}-list`);
    const values = state[listName];
    ul.replaceChildren(...values.map((v, i) => {
      const input = el("input", {
        type: listName === "prices" ? "number" : "text",
        value: v,
      });
      if (listName === "prices") { input.step = "0.01"; input.min = "0"; }
      const commit = () => {
        const nv = parseEntry(listName, input.value);
        if (nv === null || nv === v) { input.value = v; return; }
        if (values.includes(nv)) { alert("That already exists."); input.value = v; return; }
        values[i] = nv;
        if (listName === "prices") values.sort((a, b) => a - b);
        save();
        renderAll();
      };
      input.addEventListener("change", commit);
      input.addEventListener("keydown", (e) => { if (e.key === "Enter") input.blur(); });

      const up = el("button", { type: "button", title: "Move up", textContent: "↑", disabled: i === 0 });
      up.addEventListener("click", () => {
        [values[i - 1], values[i]] = [values[i], values[i - 1]];
        save();
        renderAll();
      });
      const rm = el("button", { type: "button", className: "remove", title: "Remove", textContent: "✕" });
      rm.addEventListener("click", () => {
        if (!confirm(`Remove "${listName === "prices" ? money(v) : v}"? (Past sales are kept.)`)) return;
        values.splice(i, 1);
        save();
        renderAll();
      });
      const li = el("li", null, [input]);
      if (listName !== "prices") li.append(up);
      li.append(rm);
      return li;
    }));
  }

  document.querySelectorAll(".add-form").forEach((form) => {
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const listName = form.dataset.list;
      const input = form.querySelector("input");
      const v = parseEntry(listName, input.value);
      if (v === null) return;
      if (state[listName].includes(v)) { alert("That already exists."); return; }
      state[listName].push(v);
      if (listName === "prices") state[listName].sort((a, b) => a - b);
      input.value = "";
      save();
      renderAll();
    });
  });

  $("#set-starting-cash").addEventListener("click", () => {
    const v = parseFloat($("#starting-cash").value);
    if (!isFinite(v) || v < 0) { alert("Enter a valid amount."); return; }
    state.startingCash = round2(v);
    $("#starting-cash").value = "";
    save();
    renderAll();
  });

  $("#clear-sales").addEventListener("click", () => {
    if (!state.sales.length) return;
    const un = unexported().length;
    const warn = un ? `\n\n${un} of them have NOT been exported yet.` : "";
    if (!confirm(`Delete all ${state.sales.length} sales? This cannot be undone.${warn}`)) return;
    state.sales = [];
    save();
    renderAll();
  });

  // ---------- data safety ----------

  function unexported() {
    const since = state.lastExportAt || "";
    return state.sales.filter((s) => s.ts > since);
  }

  function ago(iso) {
    const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if (mins < 1) return "just now";
    if (mins < 60) return `${mins} min ago`;
    const hrs = Math.round(mins / 60);
    if (hrs < 48) return `${hrs} hr ago`;
    return `${Math.round(hrs / 24)} days ago`;
  }

  let persistState = "unknown"; // "yes" | "no" | "unsupported" | "unknown"
  async function requestPersist() {
    if (!navigator.storage || !navigator.storage.persist) { persistState = "unsupported"; return renderSafety(); }
    try {
      let ok = await navigator.storage.persisted();
      if (!ok) ok = await navigator.storage.persist();
      persistState = ok ? "yes" : "no";
    } catch (e) {
      persistState = "unsupported";
    }
    renderSafety();
  }

  function isInstalled() {
    return window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  }

  function renderSafety() {
    const un = unexported();
    const last = state.lastExportAt ? `Last export ${ago(state.lastExportAt)}.` : "Never exported.";

    $("#export-status").textContent = un.length
      ? `${un.length} sale${un.length === 1 ? "" : "s"} not exported yet`
      : (state.sales.length ? "All sales exported ✓" : "");

    const oldest = un.length ? new Date(un[0].ts).getTime() : Date.now();
    const remind = un.length >= REMIND_AFTER_COUNT || (un.length && Date.now() - oldest > REMIND_AFTER_MS);
    const banner = $("#backup-banner");
    banner.classList.toggle("hidden", !remind);
    if (remind) {
      banner.replaceChildren(
        el("span", { textContent: `${un.length} sale${un.length === 1 ? "" : "s"} not backed up. ${last} ` }),
        Object.assign(el("button", { type: "button", textContent: "Export CSV now" }), {
          onclick: () => $("#export").click(),
        })
      );
    }

    $("#persist-status").textContent = {
      yes: "✓ Browser will keep this data (persistent storage granted).",
      no: "⚠ Browser may clear this data when space runs low. Installing the app helps.",
      unsupported: "⚠ This browser can't guarantee it keeps the data. Export regularly.",
      unknown: "Checking storage…",
    }[persistState];
    $("#install-status").textContent = isInstalled()
      ? "✓ Running as an installed app."
      : /iPhone|iPad|iPod/.test(navigator.userAgent)
        ? "⚠ Not installed. In Safari tap Share → Add to Home Screen. Otherwise Safari may delete the data after 7 days without a visit."
        : "⚠ Not installed. Use your browser menu → Install app / Add to Home screen so the data is kept and it works offline.";
    $("#last-export-status").textContent = (un.length ? "⚠ " : "✓ ") + last +
      (un.length ? ` ${un.length} sale${un.length === 1 ? "" : "s"} since then.` : "");
  }

  $("#backup").addEventListener("click", () => {
    const data = Object.assign({}, state, { lastExportAt: new Date().toISOString() });
    const backup = { app: "brb-track", version: 1, exportedAt: data.lastExportAt, data };
    download(JSON.stringify(backup, null, 2), `brb-backup-${dateStamp()}.json`, "application/json");
    markExported();
  });

  $("#restore").addEventListener("click", () => $("#restore-file").click());
  $("#restore-file").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    let data;
    try {
      const parsed = JSON.parse(await file.text());
      data = parsed && parsed.app === "brb-track" ? parsed.data : null;
      if (!data || !Array.isArray(data.sales) || !Array.isArray(data.items) ||
          !Array.isArray(data.prices) || !Array.isArray(data.methods)) throw new Error("bad file");
    } catch (err) {
      alert("That file isn't a BRB backup.");
      return;
    }
    const msg = `Restore backup from ${data.lastExportAt ? new Date(data.lastExportAt).toLocaleString() : "unknown date"}?\n\n` +
      `It has ${data.sales.length} sales. This REPLACES everything here (currently ${state.sales.length} sales).`;
    if (!confirm(msg)) return;
    Object.assign(state, structuredClone(DEFAULTS), data);
    save();
    renderAll();
    alert("Backup restored.");
  });

  function renderSetup() {
    renderSafety();
    $("#starting-cash-display").textContent = money(state.startingCash);
    ["items", "prices", "methods"].forEach(renderEditList);
  }

  // ---------- go ----------

  function renderAll() {
    renderSell();
    renderSales();
    renderSetup();
  }

  // keep multiple open tabs in sync
  window.addEventListener("storage", (e) => {
    if (e.key !== STORAGE_KEY) return;
    Object.assign(state, load());
    renderAll();
  });

  renderAll();
  requestPersist();
  // refresh "x min ago" text and reminder banner
  setInterval(renderSafety, 60 * 1000);

  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    navigator.serviceWorker.register("sw.js").catch((e) => console.warn("Service worker failed", e));
  }
})();
