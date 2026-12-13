// Shared by the site and extension. A glossary belongs to one target language.
const MAX_TERMS = 100;
const MAX_LENGTH = 100;

export function parseTerms(value) {
  const pairs = [];
  const seen = new Set();
  for (const [index, line] of value.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    const pos = line.indexOf("=");
    const term = line.slice(0, pos).trim();
    const preferred = line.slice(pos + 1).trim();
    const key = term.normalize().toLowerCase();
    const error = (reason) => { throw new Error("Line " + (index + 1) + ": " + reason); };
    if (pos < 1 || !term || !preferred) error("Use term = translation.");
    if (term.length > MAX_LENGTH || preferred.length > MAX_LENGTH) error("Use up to 100 characters on each side.");
    if (seen.has(key)) error("This term is already listed.");
    if (pairs.length >= MAX_TERMS) error("Keep up to 100 terms per language.");
    seen.add(key);
    pairs.push([term, preferred]);
  }
  return pairs;
}

// Match whole words in spaced scripts and allow terms within unsegmented CJK text.
const before = (s, i) => i <= 0 ? "" : String.fromCodePoint(s.codePointAt(
  i > 1 && /[\uDC00-\uDFFF]/.test(s[i - 1]) ? i - 2 : i - 1));
const at = (s, i) => i >= s.length ? "" : String.fromCodePoint(s.codePointAt(i));
const word = (ch) => !!ch && /[\p{L}\p{N}\p{M}_]/u.test(ch) &&
  !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u.test(ch);

export function matchingTerms(text, pairs = []) {
  const source = text.normalize().toLowerCase();
  return pairs.filter(([term]) => {
    const key = term.normalize().toLowerCase();
    if (!key) return false;
    for (let i = source.indexOf(key); i !== -1; i = source.indexOf(key, i + 1)) {
      if (word(at(key, 0)) && word(before(source, i))) continue;
      if (word(before(key, key.length)) && word(at(source, i + key.length))) continue;
      return true;
    }
    return false;
  }).sort(([a], [b]) => b.length - a.length);
}

export function withTerms(payload, glossary) {
  const pairs = matchingTerms(payload.text, glossary?.[payload.target]);
  return pairs.length ? { ...payload, glossary: pairs } : payload;
}

export function glossaryEditor(select, field) {
  let draft = {};
  let language;
  const show = () => {
    language = select.value;
    field.value = draft[language] ?? "";
    field.setCustomValidity("");
  };
  field.addEventListener("invalid", () => { field.closest("details").open = true; });
  select.addEventListener("change", show);
  field.addEventListener("input", () => {
    draft[language] = field.value;
    field.setCustomValidity("");
  });
  return {
    load(data, languages, target) {
      draft = Object.fromEntries(Object.entries(data).map(([name, pairs]) =>
        [name, pairs.map(([a, b]) => a + " = " + b).join("\n")]));
      select.replaceChildren(...[...new Set([...languages, ...Object.keys(data)])].map((name) => new Option(name, name)));
      if (languages.includes(target)) select.value = target;
      show();
    },
    read() {
      const result = {};
      for (const [name, value] of Object.entries(draft)) {
        if (!value.trim()) continue;
        try {
          result[name] = parseTerms(value);
        } catch (error) {
          select.value = name;
          show();
          field.closest("details").open = true;
          field.setCustomValidity(error.message);
          field.reportValidity();
          return null;
        }
      }
      return result;
    },
  };
}
