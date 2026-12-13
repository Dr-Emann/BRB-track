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
    // values switched off for now: hidden from Sell / Pay out but kept for later
    disabled: { items: [], prices: [], methods: [] },
    defaultPrices: {}, // item name -> price picked automatically when the item is tapped
    payouts: [], // money paid out: { id, ts, amount, method, description }
    lastExportAt: null, // ISO time of the last CSV export or backup download
  };

  // Remind to export when sales have gone unexported this long (Safari can
  // wipe site data after ~7 days without a visit).
  const REMIND_AFTER_MS = 6 * 60 * 60 * 1000;
  const REMIND_AFTER_COUNT = 15;

  // ---------- state ----------

  // A sale is { id, ts, method, note, lines: [{ item, price, qty }] }.
  // Older single-item sales stored item/price/qty on the sale itself.
  function normalizeSale(s) {
    if (Array.isArray(s.lines)) return s;
    const { item, price, qty, ...rest } = s;
    return Object.assign(rest, { lines: [{ item, price, qty: qty || 1 }] });
  }

  function normalize(data) {
    const d = Object.assign(structuredClone(DEFAULTS), data);
    d.sales = d.sales.map(normalizeSale);
    if (!Array.isArray(d.payouts)) d.payouts = [];
    d.disabled = Object.assign({ items: [], prices: [], methods: [] }, d.disabled);
    if (!d.defaultPrices || typeof d.defaultPrices !== "object") d.defaultPrices = {};
    return d;
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return normalize(JSON.parse(raw));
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
  let payoutMethod = null;
  let editingSaleId = null;   // set while an existing sale is loaded into Sell
  let editingPayoutId = null; // set while an existing payment is loaded into Pay out
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  // a value that's switched off or removed must still be selectable when editing an old record
  const withExtra = (list, extra) => (extra && !list.includes(extra) ? [...list, extra] : list);
  let cart = []; // lines added to the sale being entered

  // ---------- helpers ----------

  const $ = (s) => document.querySelector(s);
  const money = (n) => {
    const r = Math.round(n * 100) / 100;
    return (r < 0 ? "−$" : "$") + Math.abs(r).toFixed(2);
  };
  const round2 = (n) => Math.round(n * 100) / 100;
  const isCash = (m) => m.trim().toLowerCase() === "cash";
  const isOn = (list, v) => !state.disabled[list].includes(v);
  const active = (list) => state[list].filter((v) => isOn(list, v));
  const lineTotal = (l) => l.price * l.qty;
  const saleTotal = (s) => s.lines.reduce((t, l) => t + lineTotal(l), 0);
  const describeLine = (l) => `${l.qty} × ${l.item} @ ${money(l.price)}`;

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

  // The open tab is kept in the URL (#tab=sales) so a refresh stays on it.
  function activateTab(name) {
    const btn = document.querySelector(`.tab[data-tab="${name}"]`);
    if (!btn) return;
    document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b === btn));
    document.querySelectorAll(".panel").forEach((p) => p.classList.toggle("active", p.id === name));
    history.replaceState(null, "", name === "sell" ? location.pathname + location.search : `#tab=${name}`);
  }

  document.querySelectorAll(".tab").forEach((btn) => {
    btn.addEventListener("click", () => activateTab(btn.dataset.tab));
  });

  const tabFromUrl = () => (location.hash.match(/^#tab=(\w+)$/) || [])[1];
  if (tabFromUrl()) activateTab(tabFromUrl());
  window.addEventListener("hashchange", () => tabFromUrl() && activateTab(tabFromUrl()));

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
    if (!active("items").includes(sel.item)) sel.item = null;
    if (sel.price !== CUSTOM && !active("prices").includes(sel.price)) sel.price = null;
    const editing = editingSaleId && state.sales.find((s) => s.id === editingSaleId);
    if (editingSaleId && !editing) resetSell(); // it was deleted meanwhile
    const methods = withExtra(active("methods"), editing && editing.method);
    if (!methods.includes(sel.method)) sel.method = null;
    $("#edit-banner").classList.toggle("hidden", !editing);
    if (editing) {
      const no = state.sales.indexOf(editing) + 1;
      $("#edit-banner-text").textContent = `Editing sale #${no} from ${fmtTime(editing.ts)}`;
    }

    choiceButtons($("#item-buttons"), active("items"), sel.item,
      (v) => (v in state.defaultPrices ? `${v} · ${money(state.defaultPrices[v])}` : v),
      (v) => { sel.item = v; applyDefaultPrice(v); renderSell(); });
    const hidden = state.items.filter((v) => !isOn("items", v));
    $("#hidden-items").textContent = hidden.length ? `Off today: ${hidden.join(", ")} (turn back on in Setup)` : "";
    choiceButtons($("#price-buttons"), [...active("prices"), CUSTOM], sel.price,
      (v) => (v === CUSTOM ? "Custom" : money(v)),
      (v) => {
        sel.price = v;
        priceWasAuto = false;
        renderSell();
        if (v === CUSTOM) $("#custom-price").focus();
      });
    choiceButtons($("#method-buttons"), methods, sel.method, String, (v) => { sel.method = v; renderSell(); });

    $("#custom-price-wrap").classList.toggle("hidden", sel.price !== CUSTOM);
    updateSummary();
  }

  // pre-select the item's default price; any other price can still be tapped
  let priceWasAuto = false; // the current price came from an item default, not a tap
  function applyDefaultPrice(item) {
    if (!(item in state.defaultPrices)) {
      if (priceWasAuto) { sel.price = null; $("#custom-price").value = ""; }
      priceWasAuto = false;
      return;
    }
    priceWasAuto = true;
    const dp = state.defaultPrices[item];
    if (active("prices").includes(dp)) {
      sel.price = dp;
    } else {
      sel.price = CUSTOM;
      $("#custom-price").value = dp.toFixed(2);
    }
  }

  // the item currently picked but not yet added to the cart
  function pendingLine() {
    const price = currentPrice();
    return sel.item && price !== null ? { item: sel.item, price: round2(price), qty: currentQty() } : null;
  }

  function mergeLine(lines, line) {
    const same = lines.find((l) => l.item === line.item && l.price === line.price);
    if (same) same.qty += line.qty;
    else lines.push(Object.assign({}, line));
    return lines;
  }

  function saleLines() {
    const lines = cart.map((l) => Object.assign({}, l));
    const p = pendingLine();
    return p ? mergeLine(lines, p) : lines;
  }

  function clearPick() {
    sel.item = null;
    sel.price = null;
    priceWasAuto = false;
    $("#qty").value = 1;
    $("#custom-price").value = "";
  }

  function renderCart() {
    const p = pendingLine();
    const rows = cart.map((l, i) => {
      const rm = el("button", { type: "button", className: "del", title: "Remove", textContent: "✕" });
      rm.addEventListener("click", () => { cart.splice(i, 1); renderSell(); });
      const minus = el("button", { type: "button", className: "qty-btn", title: "One fewer", textContent: "−", disabled: l.qty <= 1 });
      minus.addEventListener("click", () => { l.qty -= 1; renderSell(); });
      const plus = el("button", { type: "button", className: "qty-btn", title: "One more", textContent: "+" });
      plus.addEventListener("click", () => { l.qty += 1; renderSell(); });
      return el("li", null, [
        el("span", { textContent: describeLine(l) }),
        el("span", { className: "line-actions" }, [minus, plus, " " + money(lineTotal(l)) + " ", rm]),
      ]);
    });
    if (p && cart.length) {
      rows.push(el("li", { className: "pending" }, [
        el("span", { textContent: describeLine(p) + " (not added yet — included when you record)" }),
        el("span", { textContent: money(lineTotal(p)) }),
      ]));
    }
    if (cart.length) {
      const total = saleLines().reduce((t, l) => t + lineTotal(l), 0);
      rows.push(el("li", { className: "subtotal" }, [el("span", { textContent: "Total" }), el("span", { textContent: money(total) })]));
    }
    $("#cart-lines").replaceChildren(...rows);
    $("#cart").classList.toggle("hidden", cart.length === 0);
  }

  function updateSummary() {
    const lines = saleLines();
    const ready = lines.length > 0 && sel.method;
    $("#record").disabled = !ready;
    $("#add-line").disabled = !pendingLine();
    const total = lines.reduce((t, l) => t + lineTotal(l), 0);
    const verb = editingSaleId ? "Save changes" : "Record sale";
    $("#record").textContent = lines.length > 1 ? `${verb} (${lines.length} items, ${money(total)})` : verb;
    if (!lines.length) {
      $("#sale-summary").textContent = "Pick an item and price.";
    } else if (!sel.method) {
      $("#sale-summary").textContent = `${money(total)} — pick a payment method.`;
    } else {
      $("#sale-summary").textContent = lines.length === 1
        ? `${describeLine(lines[0])} = ${money(total)} via ${sel.method}`
        : `${lines.length} items = ${money(total)} via ${sel.method}`;
    }
    renderCart();
  }

  $("#add-line").addEventListener("click", () => {
    const p = pendingLine();
    if (!p) return;
    mergeLine(cart, p);
    clearPick();
    renderSell();
  });

  $("#custom-price").addEventListener("input", updateSummary);
  $("#qty").addEventListener("input", updateSummary);

  let flashTimer;
  $("#record").addEventListener("click", () => {
    const lines = saleLines();
    if (!lines.length || !sel.method) return;
    const fields = { method: sel.method, note: $("#note").value.trim(), lines };
    let sale = editingSaleId && state.sales.find((s) => s.id === editingSaleId);
    const wasEdit = !!sale;
    if (sale) {
      Object.assign(sale, fields, { updatedAt: new Date().toISOString() });
    } else {
      sale = Object.assign({ id: newId(), ts: new Date().toISOString() }, fields);
      state.sales.push(sale);
    }
    save();
    requestPersist();

    resetSell();
    renderAll();

    $("#flash").textContent = `${wasEdit ? "Saved" : "Recorded"} ${money(saleTotal(sale))} — ` +
      (lines.length === 1 ? lines[0].item : `${lines.length} items`);
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => ($("#flash").textContent = ""), 2500);
  });

  function resetSell() {
    editingSaleId = null;
    clearPick();
    cart = [];
    sel.method = null;
    $("#note").value = "";
  }

  function showTab(name) {
    document.querySelector(`.tab[data-tab="${name}"]`).click();
    window.scrollTo(0, 0);
  }

  function sellInProgress() {
    return !editingSaleId && (cart.length > 0 || pendingLine() !== null);
  }

  function startEditSale(s) {
    if (sellInProgress() && !confirm("Discard the sale you're entering on the Sell tab and edit this one?")) return;
    resetSell();
    editingSaleId = s.id;
    cart = s.lines.map((l) => Object.assign({}, l));
    sel.method = s.method;
    $("#note").value = s.note || "";
    renderSell();
    showTab("sell");
  }

  $("#cancel-edit").addEventListener("click", () => {
    resetSell();
    renderSell();
    showTab("sales");
  });

  // ---------- grid + totals ----------

  function computeTotals() {
    const byMethod = new Map(state.methods.map((m) => [m, 0]));
    let total = 0;
    for (const s of state.sales) {
      const st = saleTotal(s);
      total += st;
      byMethod.set(s.method, (byMethod.get(s.method) || 0) + st);
    }
    const outByMethod = new Map();
    let paidOut = 0;
    for (const p of state.payouts) {
      paidOut += p.amount;
      outByMethod.set(p.method, (outByMethod.get(p.method) || 0) + p.amount);
      if (!byMethod.has(p.method)) byMethod.set(p.method, 0);
    }
    let cashSales = 0, cashOut = 0;
    byMethod.forEach((v, m) => { if (isCash(m)) cashSales += v; });
    outByMethod.forEach((v, m) => { if (isCash(m)) cashOut += v; });
    return {
      total, byMethod, outByMethod, paidOut, net: total - paidOut,
      cashSales, cashOut, cashOnHand: state.startingCash + cashSales - cashOut,
    };
  }

  function stat(label, value, cls, sub) {
    return el("div", { className: "stat " + (cls || "") }, [
      el("div", { className: "label", textContent: label }),
      el("div", { className: "value", textContent: value }),
      ...(sub ? [el("div", { className: "sub", textContent: sub })] : []),
    ]);
  }

  // sales and payouts in time order, each with the running net total after it
  function ledger() {
    const entries = [
      ...state.sales.map((s, i) => ({ kind: "sale", ts: s.ts, rec: s, no: i + 1, amount: saleTotal(s) })),
      ...state.payouts.map((p) => ({ kind: "payout", ts: p.ts, rec: p, amount: -p.amount })),
    ].sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
    let running = 0;
    for (const e of entries) e.running = running = round2(running + e.amount);
    return entries;
  }

  function renderSales() {
    const t = computeTotals();
    const stats = [
      stat(`Total sales (${state.sales.length})`, money(t.total), "main"),
      stat("Cash on hand", money(t.cashOnHand), "",
        t.cashOut ? `start ${money(state.startingCash)} + ${money(t.cashSales)} − ${money(t.cashOut)} paid` : ""),
    ];
    if (state.payouts.length) {
      stats.push(stat(`Paid out (${state.payouts.length})`, money(t.paidOut), "out"));
      stats.push(stat("Net (sales − paid out)", money(t.net)));
    }
    t.byMethod.forEach((v, m) => {
      const out = t.outByMethod.get(m) || 0;
      stats.push(stat(m, money(v), "", out ? `${money(out)} paid out` : ""));
    });
    stats.push(stat("Starting cash", money(state.startingCash)));
    $("#totals").replaceChildren(...stats);

    const rows = ledger().map((e) => {
      const del = el("button", { className: "del", title: "Delete", textContent: "✕" });
      if (e.kind === "sale") {
        const s = e.rec;
        del.addEventListener("click", () => {
          const what = s.lines.map(describeLine).join(", ");
          if (confirm(`Delete sale #${e.no}: ${what} (${money(e.amount)})?`)) {
            state.sales = state.sales.filter((x) => x.id !== s.id);
            save();
            renderAll();
          }
        });
        const ed = el("button", { className: "edit", title: "Edit sale", textContent: "✎" });
        ed.addEventListener("click", () => startEditSale(s));
        return el("tr", { className: s.id === editingSaleId ? "is-editing" : "" }, [
          el("td", { textContent: e.no }),
          el("td", { textContent: fmtTime(s.ts) }),
          el("td", { className: "items" }, s.lines.map((l) => el("div", { textContent: describeLine(l) }))),
          el("td", { className: "num", textContent: money(e.amount) }),
          el("td", { textContent: s.method }),
          el("td", { textContent: s.note || "" }),
          el("td", { className: "num", textContent: money(e.running) }),
          el("td", null, [el("span", { className: "row-actions" }, [ed, del])]),
        ]);
      }
      const p = e.rec;
      del.addEventListener("click", () => {
        if (confirm(`Delete payment of ${money(p.amount)} (${p.description || "no description"})?`)) {
          state.payouts = state.payouts.filter((x) => x.id !== p.id);
          save();
          renderAll();
        }
      });
      const ed = el("button", { className: "edit", title: "Edit payment", textContent: "✎" });
      ed.addEventListener("click", () => startEditPayout(p));
      return el("tr", { className: "payout" + (p.id === editingPayoutId ? " is-editing" : "") }, [
        el("td", { textContent: "Out" }),
        el("td", { textContent: fmtTime(p.ts) }),
        el("td", { className: "items", textContent: "Paid: " + (p.description || "—") }),
        el("td", { className: "num", textContent: "−" + money(p.amount) }),
        el("td", { textContent: p.method }),
        el("td", { textContent: "" }),
        el("td", { className: "num", textContent: money(e.running) }),
        el("td", null, [el("span", { className: "row-actions" }, [ed, del])]),
      ]);
    });
    // newest first, so the latest entry is visible without scrolling
    $("#sales-table tbody").replaceChildren(...rows.reverse());
    $("#no-sales").classList.toggle("hidden", rows.length > 0);
  }

  // ---------- CSV ----------

  function csvCell(v) {
    const s = String(v ?? "");
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function buildCsv() {
    // one row per item; rows of the same sale share sale_no
    // payouts are rows with type "payout" and a negative line_total
    const lines = [["type", "sale_no", "timestamp", "item", "qty", "price", "line_total", "sale_total", "method", "note", "running_total"]];
    let running = 0;
    for (const e of ledger()) {
      if (e.kind === "sale") {
        const s = e.rec;
        const st = round2(e.amount);
        for (const l of s.lines) {
          const lt = round2(lineTotal(l));
          running = round2(running + lt);
          lines.push(["sale", e.no, s.ts, l.item, l.qty, l.price.toFixed(2), lt.toFixed(2), st.toFixed(2), s.method, s.note, running.toFixed(2)]);
        }
      } else {
        const p = e.rec;
        running = round2(running - p.amount);
        const amt = (-p.amount).toFixed(2);
        lines.push(["payout", "", p.ts, p.description, "", "", amt, amt, p.method, "", running.toFixed(2)]);
      }
    }
    const t = computeTotals();
    lines.push([]);
    lines.push(["summary"]);
    lines.push(["total sales", round2(t.total).toFixed(2)]);
    lines.push(["paid out", round2(t.paidOut).toFixed(2)]);
    lines.push(["net", round2(t.net).toFixed(2)]);
    t.byMethod.forEach((v, m) => lines.push([`${m} received`, round2(v).toFixed(2)]));
    t.outByMethod.forEach((v, m) => lines.push([`${m} paid out`, round2(v).toFixed(2)]));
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
        const off = state.disabled[listName];
        if (off.includes(v)) off.splice(off.indexOf(v), 1, nv);
        if (listName === "items" && v in state.defaultPrices) {
          state.defaultPrices[nv] = state.defaultPrices[v];
          delete state.defaultPrices[v];
        }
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
        state.disabled[listName] = state.disabled[listName].filter((x) => x !== v);
        if (listName === "items") delete state.defaultPrices[v];
        save();
        renderAll();
      });
      const on = isOn(listName, v);
      const toggle = el("button", {
        type: "button",
        className: "toggle " + (on ? "on" : "off"),
        textContent: on ? "On" : "Off",
        title: on ? "Showing — tap to hide for now" : "Hidden — tap to show again",
      });
      toggle.addEventListener("click", () => {
        const off = state.disabled[listName];
        if (on) off.push(v);
        else off.splice(off.indexOf(v), 1);
        save();
        renderAll();
      });
      const li = el("li", { className: on ? "" : "is-off" }, [toggle, input]);
      if (listName === "items") {
        const dp = el("input", {
          type: "number", min: "0", step: "0.01", inputMode: "decimal",
          className: "default-price", placeholder: "Price", title: "Default price (optional)",
          value: v in state.defaultPrices ? state.defaultPrices[v] : "",
        });
        dp.addEventListener("change", () => {
          const n = parseFloat(dp.value);
          if (dp.value.trim() === "") delete state.defaultPrices[v];
          else if (isFinite(n) && n >= 0) state.defaultPrices[v] = round2(n);
          else { dp.value = state.defaultPrices[v] ?? ""; return; }
          save();
          renderAll();
        });
        dp.addEventListener("keydown", (e) => { if (e.key === "Enter") dp.blur(); });
        li.append(dp);
      }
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
    if (!state.sales.length && !state.payouts.length) return;
    const un = unexported().length;
    const warn = un ? `\n\n${un} of them have NOT been exported yet.` : "";
    if (!confirm(`Delete all ${state.sales.length} sales and ${state.payouts.length} payments? This cannot be undone.${warn}`)) return;
    state.sales = [];
    state.payouts = [];
    save();
    renderAll();
  });

  // ---------- data safety ----------

  function unexported() {
    const since = state.lastExportAt || "";
    return [...state.sales, ...state.payouts].filter((s) => (s.updatedAt || s.ts) > since).sort((a, b) => (a.ts < b.ts ? -1 : 1));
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
      ? `${un.length} entr${un.length === 1 ? "y" : "ies"} not exported yet`
      : (state.sales.length || state.payouts.length ? "All exported ✓" : "");

    const oldest = un.length ? new Date(un[0].ts).getTime() : Date.now();
    const remind = un.length >= REMIND_AFTER_COUNT || (un.length && Date.now() - oldest > REMIND_AFTER_MS);
    const banner = $("#backup-banner");
    banner.classList.toggle("hidden", !remind);
    if (remind) {
      banner.replaceChildren(
        el("span", { textContent: `${un.length} entr${un.length === 1 ? "y" : "ies"} not backed up. ${last} ` }),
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
      (un.length ? ` ${un.length} entr${un.length === 1 ? "y" : "ies"} since then.` : "");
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
      `It has ${data.sales.length} sales and ${(data.payouts || []).length} payments. ` +
      `This REPLACES everything here (currently ${state.sales.length} sales, ${state.payouts.length} payments).`;
    if (!confirm(msg)) return;
    Object.assign(state, normalize(data));
    save();
    renderAll();
    alert("Backup restored.");
  });

  function renderSetup() {
    renderSafety();
    $("#starting-cash-display").textContent = money(state.startingCash);
    ["items", "prices", "methods"].forEach(renderEditList);
  }

  // ---------- pay out ----------

  function payoutAmount() {
    const v = parseFloat($("#payout-amount").value);
    return isFinite(v) && v > 0 ? round2(v) : null;
  }

  function renderPayout() {
    // default to Cash, since most payouts come out of the cash box
    const editing = editingPayoutId && state.payouts.find((p) => p.id === editingPayoutId);
    if (editingPayoutId && !editing) resetPayout();
    const methods = withExtra(active("methods"), editing && editing.method);
    if (!methods.includes(payoutMethod)) payoutMethod = methods.find(isCash) || null;
    $("#payout-edit-banner").classList.toggle("hidden", !editing);
    if (editing) $("#payout-edit-text").textContent = `Editing payment from ${fmtTime(editing.ts)}`;
    $("#record-payout").textContent = editing ? "Save changes" : "Record payment";
    choiceButtons($("#payout-methods"), methods, payoutMethod, String, (v) => { payoutMethod = v; renderPayout(); });
    const t = computeTotals();
    $("#payout-cash").textContent = money(t.cashOnHand);
    updatePayoutSummary();
  }

  function updatePayoutSummary() {
    const amt = payoutAmount();
    const ready = amt !== null && payoutMethod;
    $("#record-payout").disabled = !ready;
    let msg = "Enter an amount and how you paid.";
    if (ready) {
      msg = `Pay ${money(amt)} via ${payoutMethod}`;
      if (isCash(payoutMethod)) {
        // when editing, the old amount is already counted in cash on hand
        const old = editingPayoutId && state.payouts.find((p) => p.id === editingPayoutId);
        const back = old && isCash(old.method) ? old.amount : 0;
        const left = computeTotals().cashOnHand + back - amt;
        msg += ` → cash on hand ${money(left)}` + (left < 0 ? " (more than you have!)" : "");
      }
    }
    $("#payout-summary").textContent = msg;
  }

  $("#payout-amount").addEventListener("input", updatePayoutSummary);

  let payoutFlashTimer;
  $("#record-payout").addEventListener("click", () => {
    const amount = payoutAmount();
    if (amount === null || !payoutMethod) return;
    const fields = { amount, method: payoutMethod, description: $("#payout-desc").value.trim() };
    let p = editingPayoutId && state.payouts.find((x) => x.id === editingPayoutId);
    const wasEdit = !!p;
    if (p) {
      Object.assign(p, fields, { updatedAt: new Date().toISOString() });
    } else {
      p = Object.assign({ id: newId(), ts: new Date().toISOString() }, fields);
      state.payouts.push(p);
    }
    save();
    requestPersist();
    resetPayout();
    renderAll();
    $("#payout-flash").textContent = `${wasEdit ? "Saved" : "Recorded"} payment of ${money(amount)}` + (p.description ? ` — ${p.description}` : "");
    clearTimeout(payoutFlashTimer);
    payoutFlashTimer = setTimeout(() => ($("#payout-flash").textContent = ""), 2500);
  });

  function resetPayout() {
    editingPayoutId = null;
    $("#payout-amount").value = "";
    $("#payout-desc").value = "";
    payoutMethod = null;
  }

  function startEditPayout(p) {
    const busy = !editingPayoutId && ($("#payout-amount").value || $("#payout-desc").value);
    if (busy && !confirm("Discard the payment you're entering on the Pay out tab and edit this one?")) return;
    editingPayoutId = p.id;
    $("#payout-amount").value = p.amount;
    $("#payout-desc").value = p.description || "";
    payoutMethod = p.method;
    renderPayout();
    showTab("payout");
  }

  $("#cancel-payout-edit").addEventListener("click", () => {
    resetPayout();
    renderPayout();
    showTab("sales");
  });

  // ---------- go ----------

  function renderAll() {
    renderSell();
    renderPayout();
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
