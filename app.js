// Home Pantry — grocery list + home inventory.
// Data lives in this browser (localStorage) and can optionally sync to a private GitHub Gist.

const STORE_KEY = "pantry.items.v1";
const SETTINGS_KEY = "pantry.settings.v1";
const GIST_FILE = "home-pantry.json";

const $ = (id) => document.getElementById(id);
const now = () => Date.now();
const uid = () => Math.random().toString(36).slice(2, 10) + now().toString(36);

// ---------- storage ----------
function load(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
function save(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { toast("Could not save on this device"); }
}

let items = load(STORE_KEY, []);           // includes soft-deleted items (deleted: true) so sync can merge deletes
let settings = load(SETTINGS_KEY, { apiKey: "", ghToken: "", gistId: "", currency: "" });

const live = () => items.filter((i) => !i.deleted);
const needsBuying = (i) => i.onList || i.qty < i.min;
const howManyToBuy = (i) => Math.max(1, i.min - i.qty);

function persist({ sync = true } = {}) {
  save(STORE_KEY, items);
  render();
  if (sync) scheduleSync();
}

function upsert(item) {
  item.updatedAt = now();
  const idx = items.findIndex((i) => i.id === item.id);
  if (idx >= 0) items[idx] = item; else items.push(item);
  persist();
}

// ---------- formatting ----------
function money(n) {
  if (n == null || n === "" || isNaN(n)) return "";
  const s = Number(n).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  return (settings.currency || "") + s;
}
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
// Each shop keeps the same colour for good. New shops get the next colour not yet used.
// The colour list is shared through household sync, so every phone shows the same colours.
// Format: { "lotus": { i: 0, at: 1764400000000 } }  (i = colour number, at = when it was first given)
const SHOP_COLORS = 8;
const COLORS_KEY = "pantry.shopColors.v1";
let shopColors = normalizeColors(load(COLORS_KEY, {}));

function normalizeColors(map) {
  const out = {};
  for (const [k, v] of Object.entries(map || {})) out[k] = typeof v === "number" ? { i: v, at: 0 } : v;
  return out;
}
function nextFreeColor(used) {
  const free = [...Array(SHOP_COLORS).keys()].find((n) => !used.includes(n));
  return free ?? used.length % SHOP_COLORS;
}
// Combine two phones' colour lists. The earliest choice for a shop wins; if two shops ended up
// with the same colour (picked offline on different phones), the newer shop moves to a free colour.
// Every phone applies the same rule, so they all end up with the same result.
function mergeColors(a, b) {
  const all = { ...normalizeColors(a) };
  for (const [k, v] of Object.entries(normalizeColors(b))) {
    const mine = all[k];
    if (!mine || v.at < mine.at || (v.at === mine.at && v.i < mine.i)) all[k] = v;
  }
  const out = {}, used = [];
  const order = Object.entries(all).sort(([ka, a], [kb, b]) => a.at - b.at || ka.localeCompare(kb));
  for (const [k, v] of order) {
    const i = used.includes(v.i) && used.length < SHOP_COLORS ? nextFreeColor(used) : v.i;
    out[k] = { i, at: v.at };
    used.push(i);
  }
  return out;
}

function shopClass(name) {
  if (!name) return "snone";
  const key = name.trim().toLowerCase();
  if (!(key in shopColors)) {
    shopColors[key] = { i: nextFreeColor(Object.values(shopColors).map((v) => v.i)), at: now() };
    save(COLORS_KEY, shopColors);
  }
  return "s" + shopColors[key].i;
}
function shopTag(name) {
  return `<span class="shop ${shopClass(name)}">${esc(name || "Any shop")}</span>`;
}

function toast(msg) {
  const t = $("toast"); t.textContent = msg; t.classList.add("show");
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove("show"), 2200);
}

// ---------- rendering ----------
function render() {
  const all = live();
  const need = all.filter(needsBuying);
  $("needCount").textContent = need.length || "";

  // shop dropdowns + autocomplete
  const shops = [...new Set(all.map((i) => i.shop).filter(Boolean))].sort();
  const filter = $("shopFilter");
  const current = filter.value;
  filter.innerHTML = `<option value="">All shops</option>` +
    shops.map((s) => `<option ${s === current ? "selected" : ""}>${esc(s)}</option>`).join("") +
    `<option value="__none" ${current === "__none" ? "selected" : ""}>No shop set</option>`;
  $("shopList").innerHTML = shops.map((s) => `<option value="${esc(s)}">`).join("");
  $("nameList").innerHTML = all.map((i) => `<option value="${esc(i.name)}">`).join("");

  renderList(need, current);
  renderHome(all);
}

function renderList(need, shop) {
  let rows = need;
  if (shop === "__none") rows = rows.filter((i) => !i.shop);
  else if (shop) rows = rows.filter((i) => i.shop === shop);

  const total = rows.reduce((sum, i) => sum + (Number(i.price) || 0) * howManyToBuy(i), 0);
  $("listTotal").innerHTML = rows.length
    ? `${rows.length} item${rows.length > 1 ? "s" : ""} to buy · about <b>${money(total) || "0"}</b>`
    : "";

  if (!rows.length) {
    $("listItems").innerHTML = `<div class="empty">🎉 Nothing to buy${shop ? " here" : ""}.<br>
      Items show up here when you run low at home.</div>`;
    return;
  }

  // group by shop
  const groups = {};
  for (const i of rows) (groups[i.shop || ""] ||= []).push(i);
  // named shops A–Z, "Any shop" last
  const order = Object.keys(groups).sort((a, b) => (!a) - (!b) || a.localeCompare(b));
  $("listItems").innerHTML = order.map((g) =>
    `<div class="shopgroup">${shopTag(g)}</div>` +
    groups[g].sort((a, b) => a.name.localeCompare(b.name)).map((i) => `
      <div class="card row tinted ${shopClass(g)}">
        <div class="grow" data-edit="${i.id}" style="cursor:pointer">
          <div class="name">${esc(i.name)}</div>
          <div class="meta">Buy ${howManyToBuy(i)}${i.unit ? " " + esc(i.unit) : ""}
            ${i.price ? " · " + money(i.price) + " each" : ""} · have ${i.qty}</div>
        </div>
        <button class="round edit" data-edit="${i.id}" aria-label="Edit ${esc(i.name)}">✎</button>
        <button class="btn small" data-buy="${i.id}">✓ Bought</button>
      </div>`).join("")
  ).join("");
}

function renderHome(all) {
  const q = $("search").value.trim().toLowerCase();
  const rows = all
    .filter((i) => !q || i.name.toLowerCase().includes(q) || (i.shop || "").toLowerCase().includes(q))
    .sort((a, b) => (needsBuying(b) - needsBuying(a)) || a.name.localeCompare(b.name));

  if (!all.length) {
    $("homeItems").innerHTML = `<div class="empty">No items yet.<br>Tap <b>+</b> to add your first one.</div>`;
    return;
  }
  $("homeItems").innerHTML = rows.map((i) => `
    <div class="card ${needsBuying(i) ? "low" : ""}">
      <div class="row">
        <div class="grow" data-edit="${i.id}" style="cursor:pointer">
          <div class="name">${esc(i.name)}</div>
          <div class="meta">
            ${needsBuying(i) ? `<span class="pill warn">${i.onList && i.qty >= i.min ? "on list" : "running low"}</span>` : `<span class="pill">ok</span>`}
            ${i.price ? money(i.price) + " · " : ""}keep ${i.min} ${i.shop ? shopTag(i.shop) : ""}
          </div>
        </div>
        <div class="qty">
          <button class="round" data-dec="${i.id}" aria-label="Used one">−</button>
          <b>${i.qty}</b>
          <button class="round" data-inc="${i.id}" aria-label="Add one">+</button>
        </div>
      </div>
      <div class="actions" style="margin-top:8px">
        <button class="btn ghost small" data-toggle="${i.id}">${i.onList ? "Remove from list" : "Add to list"}</button>
      </div>
    </div>`).join("");
}

// ---------- item dialog ----------
let editingId = null;
function openItem(id) {
  const i = items.find((x) => x.id === id);
  editingId = i ? i.id : null;
  $("itemDlgTitle").textContent = i ? "Edit item" : "New item";
  $("fName").value = i?.name ?? "";
  $("fPrice").value = i?.price ?? "";
  $("fShop").value = i?.shop ?? "";
  $("fQty").value = i?.qty ?? 0;
  $("fMin").value = i?.min ?? 1;
  $("fUnit").value = i?.unit ?? "";
  $("fDelete").classList.toggle("hidden", !i);
  $("itemDlg").showModal();
  if (!i) $("fName").focus();
}

$("itemForm").addEventListener("submit", (e) => {
  const name = $("fName").value.trim();
  if (!name) { e.preventDefault(); return; }
  const prev = items.find((x) => x.id === editingId);
  upsert({
    ...(prev || { id: uid(), createdAt: now(), history: [], onList: false }),
    name,
    price: $("fPrice").value === "" ? null : Number($("fPrice").value),
    shop: $("fShop").value.trim(),
    qty: Math.max(0, parseInt($("fQty").value) || 0),
    min: Math.max(0, parseInt($("fMin").value) || 0),
    unit: $("fUnit").value.trim(),
  });
  toast(prev ? "Saved" : `Added ${name}`);
});
$("fCancel").onclick = () => $("itemDlg").close();
$("fDelete").onclick = () => {
  const i = items.find((x) => x.id === editingId);
  if (i && confirm(`Delete “${i.name}”?`)) {
    upsert({ ...i, deleted: true });
    $("itemDlg").close();
    toast("Deleted");
  }
};

// ---------- bought dialog ----------
let buyingId = null;
function openBuy(id) {
  const i = items.find((x) => x.id === id);
  buyingId = id;
  $("buyTitle").textContent = `Bought ${i.name}`;
  $("bQty").value = howManyToBuy(i);
  $("bPrice").value = i.price ?? "";
  $("bShop").value = i.shop ?? "";
  $("buyDlg").showModal();
}
$("buyForm").addEventListener("submit", () => {
  const i = items.find((x) => x.id === buyingId);
  const n = Math.max(1, parseInt($("bQty").value) || 1);
  const price = $("bPrice").value === "" ? i.price : Number($("bPrice").value);
  const shop = $("bShop").value.trim() || i.shop;
  upsert({
    ...i, qty: i.qty + n, price, shop, onList: false,
    history: [...(i.history || []), { date: new Date().toISOString().slice(0, 10), qty: n, price, shop }].slice(-50),
  });
  toast(`+${n} ${i.name} at home`);
});
$("bCancel").onclick = () => $("buyDlg").close();

// ---------- clicks ----------
document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-buy],[data-inc],[data-dec],[data-edit],[data-toggle],[data-tab],[data-q]");
  if (!t) return;
  const d = t.dataset;
  const find = (id) => items.find((x) => x.id === id);
  if (d.buy) openBuy(d.buy);
  else if (d.edit) openItem(d.edit);
  else if (d.inc) { const i = find(d.inc); upsert({ ...i, qty: i.qty + 1 }); }
  else if (d.dec) { const i = find(d.dec); if (i.qty > 0) upsert({ ...i, qty: i.qty - 1 }); }
  else if (d.toggle) { const i = find(d.toggle); upsert({ ...i, onList: !i.onList }); }
  else if (d.tab) showTab(d.tab);
  else if (d.q) { $("aiInput").value = d.q; askClaude(); }
});

function showTab(name) {
  document.querySelectorAll("nav button").forEach((b) => b.classList.toggle("on", b.dataset.tab === name));
  for (const s of ["list", "home", "ai", "settings"]) $("tab-" + s).classList.toggle("hidden", s !== name);
  $("addBtn").classList.toggle("hidden", name === "ai" || name === "settings");
  if (name === "ai") updateAiHint();
}

$("addBtn").onclick = () => openItem(null);
$("search").oninput = () => renderHome(live());
$("shopFilter").onchange = () => render();

// ---------- settings ----------
for (const [id, key] of [["apiKey", "apiKey"], ["ghToken", "ghToken"], ["gistId", "gistId"], ["currency", "currency"]]) {
  $(id).value = settings[key] || "";
  $(id).addEventListener("change", () => {
    settings[key] = $(id).value.trim();
    save(SETTINGS_KEY, settings);
    render();
    toast("Settings saved");
  });
}

$("exportBtn").onclick = () => {
  const blob = new Blob([JSON.stringify({ items, shopColors }, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `home-pantry-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
};
$("importFile").onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    items = merge(items, data.items || []);
    shopColors = mergeColors(shopColors, data.shopColors);
    save(COLORS_KEY, shopColors);
    persist();
    toast("Imported");
  } catch { toast("That file could not be read"); }
};

// ---------- GitHub Gist sync ----------
// Merge rule: for each item id, the version with the newest updatedAt wins (deletes included).
function merge(a, b) {
  const map = new Map(a.map((i) => [i.id, i]));
  for (const i of b) {
    const mine = map.get(i.id);
    if (!mine || (i.updatedAt || 0) > (mine.updatedAt || 0)) map.set(i.id, i);
  }
  return [...map.values()];
}

async function gh(path, opts = {}) {
  const res = await fetch("https://api.github.com" + path, {
    ...opts,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${settings.ghToken}`,
      "Content-Type": "application/json",
      ...(opts.headers || {}),
    },
  });
  if (!res.ok) throw new Error(`GitHub said ${res.status}`);
  return res.json();
}

let syncing = false, syncTimer = null;
function scheduleSync() {
  if (!settings.ghToken) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(syncNow, 1500);
}
async function syncNow() {
  if (!navigator.onLine) { showOffline(); return; }
  if (!settings.ghToken || syncing) return;
  syncing = true;
  $("syncStatus").textContent = "syncing…";
  try {
    if (settings.gistId) {
      const gist = await gh(`/gists/${settings.gistId}`);
      const file = gist.files?.[GIST_FILE];
      let remote = {};
      if (file) {
        const text = file.truncated ? await (await fetch(file.raw_url)).text() : file.content;
        remote = JSON.parse(text || "{}");
      }
      items = merge(items, remote.items || []);
      shopColors = mergeColors(shopColors, remote.shopColors);
      save(COLORS_KEY, shopColors);
      await gh(`/gists/${settings.gistId}`, {
        method: "PATCH",
        body: JSON.stringify({ files: { [GIST_FILE]: { content: JSON.stringify({ items, shopColors }) } } }),
      });
    } else {
      const gist = await gh("/gists", {
        method: "POST",
        body: JSON.stringify({
          description: "Home Pantry data",
          public: false,
          files: { [GIST_FILE]: { content: JSON.stringify({ items, shopColors }) } },
        }),
      });
      settings.gistId = gist.id;
      $("gistId").value = gist.id;
      save(SETTINGS_KEY, settings);
      toast("Created your shared list. Copy the Gist ID to other phones.");
    }
    save(STORE_KEY, items);
    render();
    $("syncStatus").textContent = "✓ synced " + new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch (err) {
    if (!navigator.onLine) showOffline();
    else $("syncStatus").textContent = "⚠ sync failed";
    console.error(err);
  } finally {
    syncing = false;
  }
}
$("syncNow").onclick = syncNow;
// pull changes from other phones when the app comes back to the screen
document.addEventListener("visibilitychange", () => { if (!document.hidden) syncNow(); });

// Offline: everything except Ask Claude and sync keeps working. Changes are saved on the
// phone and sent to the shared list as soon as the connection comes back.
function showOffline() {
  $("syncStatus").textContent = settings.ghToken ? "📴 offline · will sync later" : "📴 offline";
}
window.addEventListener("offline", showOffline);
window.addEventListener("online", () => { $("syncStatus").textContent = ""; syncNow(); });

// ---------- Claude ----------
function updateAiHint() {
  $("aiKeyHint").textContent = settings.apiKey
    ? "Claude can see your items, stock, prices, shops and buying history."
    : "Add your Anthropic API key in ⚙︎ Settings to use this.";
}

let Anthropic = null;
async function askClaude() {
  const question = $("aiInput").value.trim();
  if (!question) return;
  if (!settings.apiKey) { showTab("settings"); $("apiKey").focus(); toast("Add your API key first"); return; }
  if (!navigator.onLine) { toast("Ask Claude needs internet. Everything else works offline."); return; }

  $("aiOut").classList.remove("hidden");
  $("aiAnswer").textContent = "Thinking…";
  $("aiSend").disabled = true;
  try {
    if (!Anthropic) Anthropic = (await import("https://esm.sh/@anthropic-ai/sdk@1.10.0")).default;
    const client = new Anthropic({ apiKey: settings.apiKey, dangerouslyAllowBrowser: true });

    const pantry = live().map(({ name, qty, min, price, shop, unit, onList, history }) =>
      ({ name, at_home: qty, keep_at_least: min, price, shop, unit, on_list: onList, recent_purchases: (history || []).slice(-10) }));

    const response = await client.beta.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 4000,
      output_config: { effort: "low" },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: "You help a family manage their groceries and home stock. Answer briefly and practically, in plain text " +
        "with short lists (no markdown tables). Reply in the language the user writes in. " +
        `Today is ${new Date().toDateString()}. Currency symbol: ${settings.currency || "not set"}.`,
      messages: [{
        role: "user",
        content: `My household items (JSON):\n${JSON.stringify(pantry)}\n\nQuestion: ${question}`,
      }],
    });

    if (response.stop_reason === "refusal") {
      $("aiAnswer").textContent = "Claude couldn't answer that one. Try asking another way.";
    } else {
      $("aiAnswer").textContent = response.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
    }
  } catch (err) {
    const status = err?.status;
    $("aiAnswer").textContent =
      status === 401 ? "That API key didn't work. Check it in ⚙︎ Settings." :
      status === 429 ? "Too many requests right now. Try again in a minute." :
      "Something went wrong: " + (err?.message || err);
  } finally {
    $("aiSend").disabled = false;
  }
}
$("aiSend").onclick = askClaude;

// ---------- start ----------
render();
syncNow();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
// Ask the browser not to clear this app's saved data when the phone is low on space.
navigator.storage?.persist?.().catch(() => {});
