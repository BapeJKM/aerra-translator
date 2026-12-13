// Form of address (ты/вы) on top of the Normal and Chat styles. Auto sends nothing, so Auto requests
// and their cache stay as before; Raw never carries it (chat with friends is always informal).
export const FORMALITIES = ["auto", "informal", "formal"];

export function withFormality(payload, style, formality) {
  if (style === "raw" || formality === "auto" || !FORMALITIES.includes(formality)) return payload;
  return { ...payload, formality };
}

/** The choice the menu marks: Raw translates informally, so it shows Informal; the saved one returns with Chat. */
export function shownFormality(style, formality) {
  return style === "raw" ? "informal" : formality;
}
