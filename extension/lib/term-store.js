// This file also runs in Chrome's isolated world on the translator origin only.
(() => {
  const key = "translator.terms.v3";
  const previous = "translator.terms.v2";
  const oldKey = "translator.glossary.v1";
  const fold = value => value.normalize().toLowerCase();
  const valid = value => typeof value === "string" && value.trim() && value.length <= 100 && !/[\r\n]/.test(value);
  function clean(rows) {
    if (!Array.isArray(rows)) throw Error("Glossary data could not be read.");
    return rows.map(({id, rev, language, source, term, preferred}) => {
      if (!valid(id) || !Number.isSafeInteger(rev) || rev < 0 || rev >= Number.MAX_SAFE_INTEGER - 1) throw Error("Invalid glossary revision.");
      if (language === undefined) return {id, rev}; // deletion marker, no term text
      if (!valid(language) || !valid(term) || !valid(preferred)) throw Error("Invalid glossary entry.");
      if (source !== undefined && !valid(source)) throw Error("Invalid source language.");
      return {id, rev, language, ...(source ? {source} : {}), term, preferred};
    });
  }
  function migrate(data, origin) {
    const rows = [];
    for (const [language, entries] of Object.entries(data ?? {})) {
      for (const [term, preferred] of entries) {
        rows.push({id: origin + "-" + rows.length, rev: 0, language, term, preferred});
      }
    }
    return clean(rows);
  }
  function merge(...lists) {
    const byId = new Map();
    for (const item of lists.flat()) {
      const prev = byId.get(item.id);
      // A deleted ID is never reused. A later offline edit must not revive it.
      if (prev && !prev.language && item.language) continue;
      if (!prev || (prev.language && !item.language) || item.rev > prev.rev ||
          (item.rev === prev.rev && JSON.stringify(item) > JSON.stringify(prev))) byId.set(item.id, item);
    }
    // Collapse identical imports. Preserve different translations for manual resolution.
    const seen = new Set();
    return [...byId.values()].sort((a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0).map(row => {
      if (!row.language) return row;
      const signature = JSON.stringify([row.source ?? "*", row.language, fold(row.term), row.preferred]);
      if (seen.has(signature)) return {id:row.id, rev:row.rev + 1};
      seen.add(signature);
      return row;
    });
  }
  function asPairs(rows) {
    const data = Object.create(null);
    const used = new Set();
    for (const row of rows) {
      if (!row.language) continue;
      const signature = JSON.stringify([row.source ?? "*", row.language, fold(row.term)]);
      if (used.has(signature)) continue;
      used.add(signature);
      (data[row.language] ??= []).push(row.source ? [row.term, row.preferred, row.source] : [row.term, row.preferred]);
    }
    return data;
  }
  function change(rows, {original, language, source, term, preferred, remove}) {
    const existing = original && rows.find(row => row.id === original.id);
    if (original && (!existing?.language || ["rev","language","source","term","preferred"].some(key => original[key] !== existing[key]))) throw Error("This entry changed. Reopen it to try again.");
    const rev = Math.max(Date.now(), (existing?.rev ?? 0) + 1);
    if (remove && existing) return rows.map(row => row === existing ? {id: row.id, rev} : row);
    if (!valid(language) || !valid(term) || !valid(preferred)) throw Error("Enter both terms, up to 100 characters each.");
    if (source !== undefined && !valid(source)) throw Error("Select the source language.");
    const others = rows.filter(row => row !== existing && row.language === language && row.source === source);
    if (others.some(row => fold(row.term) === fold(term))) throw Error("This term already exists. Edit the existing entry.");
    if ((!existing || existing.source !== source || existing.language !== language) && others.length >= 100) throw Error("This direction already has 100 entries.");
    const next = {id:existing?.id ?? crypto.randomUUID(), rev, language, ...(source ? {source} : {}), term, preferred};
    return merge(rows.filter(row => row !== existing), [next]);
  }
  function readSite() {
    const raw = localStorage.getItem(key), legacy = localStorage.getItem(previous);
    if (legacy !== null) return merge(raw ? clean(JSON.parse(raw)) : [], clean(JSON.parse(legacy)));
    if (raw !== null) return clean(JSON.parse(raw));
    return migrate(JSON.parse(localStorage.getItem(oldKey) || "{}"), "site");
  }
  function writeSite(rows) {
    const json = JSON.stringify(rows);
    if (json === localStorage.getItem(key)) return;
    localStorage.setItem(key, json);
    localStorage.removeItem(oldKey);
    localStorage.removeItem(previous);
    window.dispatchEvent(new Event("aerra-terms-changed"));
  }
  function updateSite(transform) {
    const apply = () => {
      const rows = transform(readSite());
      writeSite(rows);
      return rows;
    };
    return navigator.locks ? navigator.locks.request(key, apply) : apply();
  }
  async function readChrome() {
    const data = await chrome.storage.local.get([key, previous, "glossary"]);
    if (data[previous]) return merge(clean(data[key] ?? []), clean(data[previous]));
    const rows = data[key];
    return rows ? clean(rows) : migrate(data.glossary, "extension");
  }
  async function writeChrome(rows) {
    await chrome.storage.local.set({[key]:rows});
    await chrome.storage.local.remove(["glossary", previous]);
  }
  globalThis.aerraTerms = {key, previous, fold, clean, merge, asPairs, change, readSite, writeSite, updateSite, readChrome, writeChrome};
})();
