"use strict";

const LS_KEY = "jobshunting:lastSeen:v1";
const MARKS_KEY = "jobshunting:marks:v1";
const NOTE_MAX = 2000;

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

// "companyId/slug" -> { star?: true, hidden?: true, note?: string }.
// Stored only in this browser: the data files are rewritten by the collectors.
const marks = (() => {
  try {
    const raw = JSON.parse(localStorage.getItem(MARKS_KEY));
    return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  } catch { return {}; }
})();
function saveMarks() {
  try { localStorage.setItem(MARKS_KEY, JSON.stringify(marks)); } catch { /* private mode */ }
}
const markKey = (companyId, slug) => `${companyId}/${slug}`;
function markOf(companyId, slug) {
  const found = Object.hasOwn(marks, markKey(companyId, slug)) ? marks[markKey(companyId, slug)] : null;
  return found && typeof found === "object" ? found : {};
}
function setMark(companyId, slug, patch) {
  const next = { ...markOf(companyId, slug), ...patch };
  for (const field of Object.keys(next)) if (!next[field]) delete next[field];
  if (Object.keys(next).length) marks[markKey(companyId, slug)] = next;
  else delete marks[markKey(companyId, slug)];
  saveMarks();
}
const isHidden = (companyId, slug) => Boolean(markOf(companyId, slug).hidden);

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
  return new Set(
    entry.jobs.filter((job) => !isHidden(entry.id, job.slug) && isNew(job, entry.id)).map((job) => job.slug),
  );
}

async function loadJson(path) {
  const response = await fetch(path, { cache: "no-cache" });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.json();
}

let entries = [];
let open = null; // { id, fresh: Set<slug>, showHidden: boolean } while a panel is expanded
let editing = null; // "companyId/slug" of the job whose note editor is open

function iconButton(label, text, onClick, cls) {
  const button = el("button", `act ${cls || ""}`.trim(), text);
  button.type = "button";
  button.title = label;
  button.setAttribute("aria-label", label);
  button.addEventListener("click", onClick);
  return button;
}

function renderNote(companyId, job, mark) {
  const key = markKey(companyId, job.slug);
  if (editing === key) {
    const form = el("div", "note-edit");
    const area = el("textarea");
    area.maxLength = NOTE_MAX;
    area.rows = 3;
    area.value = mark.note || "";
    area.setAttribute("aria-label", "Коментар");
    const save = el("button", "act-text", "Зберегти");
    save.type = "button";
    save.addEventListener("click", () => {
      setMark(companyId, job.slug, { note: area.value.trim() });
      editing = null;
      render();
    });
    const cancel = el("button", "act-text", "Скасувати");
    cancel.type = "button";
    cancel.addEventListener("click", () => { editing = null; render(); });
    form.append(area, save, cancel);
    queueMicrotask(() => area.focus());
    return form;
  }
  return mark.note ? el("p", "note", mark.note) : null;
}

function renderJob(companyId, job, fresh) {
  const mark = markOf(companyId, job.slug);
  const item = el("li", "job");
  if (mark.star) item.classList.add("starred");
  if (mark.hidden) item.classList.add("dismissed");

  const head = el("div", "job-head");
  const text = el("div", "job-text");
  if (fresh) text.append(el("span", "new-mark", "NEW"));
  const href = safeUrl(job.url);
  if (href) {
    const link = el("a", "title", job.title);
    link.href = href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    text.append(link);
  } else {
    text.append(el("span", "title", job.title));
  }
  head.append(text);

  const actions = el("div", "actions");
  if (mark.hidden) {
    actions.append(iconButton("Повернути вакансію", "↺", () => {
      setMark(companyId, job.slug, { hidden: false });
      render();
    }));
  } else {
    actions.append(iconButton(mark.star ? "Зняти позначку" : "Позначити", mark.star ? "★" : "+", () => {
      setMark(companyId, job.slug, { star: !mark.star });
      render();
    }, mark.star ? "on" : ""));
    actions.append(iconButton(mark.note ? "Змінити коментар" : "Додати коментар", "✎", () => {
      editing = markKey(companyId, job.slug);
      render();
    }, mark.note ? "on" : ""));
    actions.append(iconButton("Приховати вакансію", "×", () => {
      setMark(companyId, job.slug, { hidden: true });
      if (editing === markKey(companyId, job.slug)) editing = null;
      render();
    }));
  }
  head.append(actions);
  item.append(head);

  const when = job.firstSeen ? ` · знайдено ${ago(job.firstSeen)}` : "";
  item.append(el("div", "sub", (job.location || "—") + when));
  if (Array.isArray(job.tags) && job.tags.length) {
    const tags = el("div", "tags");
    for (const tag of job.tags) tags.append(el("span", "tag", tag));
    item.append(tags);
  }
  const note = renderNote(companyId, job, mark);
  if (note) item.append(note);
  return item;
}

function renderPanel(entry, fresh) {
  const panel = el("div", "panel");
  panel.id = `panel-${entry.id}`;
  if (!entry.jobs.length) {
    panel.append(el("p", "empty", "Поки немає відповідних вакансій."));
  } else {
    const visible = entry.jobs.filter((job) => !isHidden(entry.id, job.slug));
    const hidden = entry.jobs.filter((job) => isHidden(entry.id, job.slug));
    // Marked jobs first; the sort is stable, so the file order is kept inside each group.
    visible.sort((a, b) => Number(Boolean(markOf(entry.id, b.slug).star)) - Number(Boolean(markOf(entry.id, a.slug).star)));
    const jobs = el("ul", "jobs");
    for (const job of visible) jobs.append(renderJob(entry.id, job, fresh.has(job.slug)));
    panel.append(jobs);
    if (!visible.length) panel.append(el("p", "empty", "Усі вакансії приховано."));
    if (hidden.length) {
      const toggle = el("button", "act-text", open.showHidden ? "Сховати приховані" : `Показати приховані (${hidden.length})`);
      toggle.type = "button";
      toggle.addEventListener("click", () => { open.showHidden = !open.showHidden; render(); });
      panel.append(toggle);
      if (open.showHidden) {
        const list = el("ul", "jobs");
        for (const job of hidden) list.append(renderJob(entry.id, job, false));
        panel.append(list);
      }
    }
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
    const shown = entry.jobs.filter((job) => !isHidden(entry.id, job.slug));
    const starred = shown.filter((job) => markOf(entry.id, job.slug).star).length;
    const meta = entry.error ? "помилка завантаження" : `${shown.length} відкритих`;
    card.append(el("span", "meta", starred ? `★ ${starred} · ${meta}` : meta));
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
    open = { id: entry.id, fresh: newSlugs(entry), showHidden: false };
    editing = null;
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
