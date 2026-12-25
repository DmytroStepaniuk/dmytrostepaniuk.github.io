"use strict";

const LS_KEY = "jobshunting:lastSeen:v1";

const listEl = document.getElementById("companies");
const summaryEl = document.getElementById("summary");
const statusEl = document.getElementById("status");
const markAllBtn = document.getElementById("mark-all");

// companyId -> ISO time of the last visit to that company's panel.
const seen = (() => {
  try { return JSON.parse(localStorage.getItem(LS_KEY)) || {}; } catch { return {}; }
})();
function saveSeen() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(seen)); } catch { /* private mode */ }
}

// Job data comes from third-party career pages: build DOM with textContent only,
// and allow only https links.
function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}
function safeUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : null;
  } catch { return null; }
}

const rtf = new Intl.RelativeTimeFormat("uk", { numeric: "auto" });
function ago(iso) {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "";
  const minutes = Math.round((ms - Date.now()) / 60000);
  if (Math.abs(minutes) < 60) return rtf.format(minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return rtf.format(hours, "hour");
  return rtf.format(Math.round(hours / 24), "day");
}

function isNew(job, companyId) {
  const last = seen[companyId];
  return !last || Date.parse(job.firstSeen) > Date.parse(last);
}
function newSlugs(entry) {
  return new Set(entry.jobs.filter((job) => isNew(job, entry.id)).map((job) => job.slug));
}

async function loadJson(path) {
  const response = await fetch(path, { cache: "no-cache" });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.json();
}

let entries = [];
let open = null; // { id, fresh: Set<slug> } while a panel is expanded

function renderJob(job, fresh) {
  const item = el("li", "job");
  const head = el("div");
  if (fresh) head.append(el("span", "new-mark", "NEW"));
  const href = safeUrl(job.url);
  if (href) {
    const link = el("a", "title", job.title);
    link.href = href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    head.append(link);
  } else {
    head.append(el("span", "title", job.title));
  }
  item.append(head);
  const when = job.firstSeen ? ` · знайдено ${ago(job.firstSeen)}` : "";
  item.append(el("div", "sub", (job.location || "—") + when));
  if (Array.isArray(job.tags) && job.tags.length) {
    const tags = el("div", "tags");
    for (const tag of job.tags) tags.append(el("span", "tag", tag));
    item.append(tags);
  }
  return item;
}

function renderPanel(entry, fresh) {
  const panel = el("div", "panel");
  panel.id = `panel-${entry.id}`;
  if (!entry.jobs.length) {
    panel.append(el("p", "empty", "Поки немає відповідних вакансій."));
  } else {
    const jobs = el("ul", "jobs");
    for (const job of entry.jobs) jobs.append(renderJob(job, fresh.has(job.slug)));
    panel.append(jobs);
  }
  const careers = safeUrl(entry.careersUrl);
  if (careers) {
    const all = el("a", "all", "Усі вакансії на сайті компанії →");
    all.href = careers;
    all.target = "_blank";
    all.rel = "noopener noreferrer";
    panel.append(all);
  }
  return panel;
}

function render() {
  listEl.replaceChildren();
  let totalNew = 0;
  let companiesWithNew = 0;
  for (const entry of entries) {
    const isOpen = open && open.id === entry.id;
    const count = isOpen ? open.fresh.size : newSlugs(entry).size;
    if (count) { totalNew += count; companiesWithNew += 1; }

    const item = el("li", "company");
    const card = el("button", "card");
    card.type = "button";
    card.setAttribute("aria-expanded", String(Boolean(isOpen)));
    card.setAttribute("aria-controls", `panel-${entry.id}`);
    card.append(el("span", "name", entry.name));
    card.append(el("span", "meta", entry.error ? "помилка завантаження" : `${entry.jobs.length} відкритих`));
    card.append(el("span", count ? "badge" : "badge zero", count ? `${count} нових` : "нових немає"));
    card.addEventListener("click", () => toggle(entry));
    item.append(card);

    if (isOpen) item.append(renderPanel(entry, open.fresh));
    listEl.append(item);
  }
  summaryEl.textContent = totalNew
    ? `Нових з останнього візиту: ${totalNew} у ${companiesWithNew} компаніях.`
    : "Нових вакансій з останнього візиту немає.";
  markAllBtn.hidden = totalNew === 0;

  const checked = entries.map((entry) => entry.checkedAt).filter(Boolean).sort().pop();
  statusEl.textContent = checked ? `Остання перевірка: ${ago(checked)}.` : "Перевірок ще не було.";
}

function toggle(entry) {
  if (open && open.id === entry.id) {
    open = null;
  } else {
    // Highlight what was new at open time, then mark the company as seen.
    open = { id: entry.id, fresh: newSlugs(entry) };
    seen[entry.id] = new Date().toISOString();
    saveSeen();
  }
  render();
}

markAllBtn.addEventListener("click", () => {
  const now = new Date().toISOString();
  for (const entry of entries) seen[entry.id] = now;
  saveSeen();
  open = null;
  render();
});

async function main() {
  let index;
  try {
    index = await loadJson("data/index.json");
  } catch (error) {
    summaryEl.textContent = "Не вдалося завантажити список компаній.";
    statusEl.textContent = String(error.message || error);
    return;
  }
  entries = await Promise.all(index.companies.map(async (meta) => {
    try {
      const doc = await loadJson(`data/${encodeURIComponent(meta.id)}.json`);
      return { ...meta, ...doc, jobs: Array.isArray(doc.jobs) ? doc.jobs : [] };
    } catch {
      return { ...meta, jobs: [], checkedAt: null, error: true };
    }
  }));
  // Order once, by new count at load time, so cards do not jump while clicking.
  const initial = new Map(entries.map((entry) => [entry.id, newSlugs(entry).size]));
  entries.sort((a, b) => initial.get(b.id) - initial.get(a.id) || a.name.localeCompare(b.name, "uk"));
  render();
}

main();
