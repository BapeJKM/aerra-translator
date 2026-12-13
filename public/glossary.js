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

export function withTerms(payload, glossary, limit = 100) {
  // Imported lists can exceed the API limit. Keep the longest matches first.
  const matches = matchingTerms(payload.text, glossary?.[payload.target]);
  const source = payload.source ?? "auto";
  let pairs;
  if (source === "auto") {
    // Preserve the source labels until the model identifies the language in context.
    pairs = matches.slice(0, limit);
  } else {
    const key = term => term.normalize().toLowerCase();
    const exact = new Set(matches.filter(p => p[2] === source).map(p => key(p[0])));
    pairs = matches.filter(([term, , from]) => from ? from === source : !exact.has(key(term)))
      .slice(0, limit).map(([term, preferred]) => [term, preferred]);
  }
  return pairs.length ? { ...payload, glossary: pairs } : payload;
}
