// A friendlier dropdown on top of a native <select>: a button that opens a panel with an optional
// search box, groups, keyboard navigation and a check on the current choice. The <select> stays the
// source of truth (hidden), so existing code keeps reading and setting select.value and listening
// to "change"; setting select.value from code also updates the button.

/** Options of a select as plain data: { value, label, hint, group, disabled, title }. hint comes from data-hint. */
export function readOptions(select, aliases = {}) {
  return [...select.options].map((o) => ({
    value: o.value,
    label: o.textContent,
    hint: o.dataset?.hint ?? "",
    group: o.parentElement?.tagName === "OPTGROUP" ? o.parentElement.label : "",
    alias: aliases[o.value] ?? "",
    disabled: Boolean(o.disabled),
    title: o.title ?? "",
  }));
}

/**
 * Options whose label, value or alias (for example the language's Russian name) contains the query,
 * case and accent insensitive. An empty query keeps all.
 */
export function filterOptions(options, query) {
  const fold = (s) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
  const q = fold(query ?? "");
  if (!q) return options;
  return options.filter((o) => [o.label, o.value, o.alias ?? ""].some((t) => fold(t).includes(q)));
}

/** Next index for arrow keys, wrapping around; -1 when the list is empty. */
export function moveIndex(index, delta, length) {
  if (length === 0) return -1;
  if (index < 0) return delta > 0 ? 0 : length - 1;
  return (index + delta + length) % length;
}

const CHEVRON = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5l3 3 3-3"/></svg>';
const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
const PIN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4h6l-1 6 3 3H7l3-3zM12 13v7"/></svg>';
let openPicker = null; // only one panel is open at a time

/**
 * pin (optional): { isPinned(value), toggle(value) } adds a pin button to each option except "auto".
 * toggle must rebuild the select's options; the open list is drawn again with the search and scroll kept.
 * placement (optional): prefer "above" or "below" and keep the open list in the viewport.
 */
export function createPicker(select, { search = false, searchLabel = "Search", className = "", aliases = {}, pin = null, placement } = {}) {
  const root = document.createElement("div");
  root.className = `picker ${className}`.trim();
  const button = document.createElement("button");
  button.type = "button";
  button.className = "picker-btn";
  button.setAttribute("aria-haspopup", "listbox");
  button.setAttribute("aria-expanded", "false");
  const label = select.labels?.[0];
  const name = select.getAttribute("aria-label") || label?.textContent.trim() || "";
  if (label?.htmlFor) {
    button.id = select.id + "-button";
    label.htmlFor = button.id;
  }
  if (select.hasAttribute("aria-describedby")) button.setAttribute("aria-describedby", select.getAttribute("aria-describedby"));
  if (select.title) button.title = select.title;
  const labelEl = document.createElement("span");
  labelEl.className = "picker-label";
  button.append(labelEl);
  button.insertAdjacentHTML("beforeend", CHEVRON);

  const panel = document.createElement("div");
  panel.className = "picker-panel";
  panel.hidden = true;
  let input = null;
  if (search) {
    input = document.createElement("input");
    input.type = "search";
    input.className = "picker-search";
    input.placeholder = searchLabel;
    input.setAttribute("aria-label", searchLabel);
    input.autocomplete = "off";
    input.spellcheck = false;
    panel.append(input);
  }
  const list = document.createElement("ul");
  list.className = "picker-list";
  list.setAttribute("role", "listbox");
  panel.append(list);

  select.hidden = true;
  select.tabIndex = -1;
  select.after(root);
  root.append(button, panel);

  // Keep the button in step when code sets select.value directly.
  const native = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value");
  Object.defineProperty(select, "value", {
    configurable: true,
    get() {
      return native.get.call(this);
    },
    set(v) {
      native.set.call(this, v);
      sync();
    },
  });

  let shown = []; // options currently listed
  let active = -1;

  function sync() {
    const current = select.options[select.selectedIndex];
    labelEl.textContent = current ? current.textContent : "";
    button.disabled = select.disabled;
    button.setAttribute("aria-label", [name, labelEl.textContent].filter(Boolean).join(", "));
  }

  function render() {
    shown = filterOptions(readOptions(select, aliases), input?.value);
    list.replaceChildren();
    let lastGroup = null;
    const grouped = !input?.value;
    shown.forEach((o, i) => {
      if (grouped && o.group && o.group !== lastGroup) {
        const head = document.createElement("li");
        head.className = "picker-group";
        head.setAttribute("role", "presentation");
        head.textContent = o.group;
        list.append(head);
      }
      lastGroup = o.group;
      const li = document.createElement("li");
      li.className = "picker-option";
      li.setAttribute("role", "option");
      li.dataset.index = String(i);
      const selected = o.value === select.value;
      li.setAttribute("aria-selected", String(selected));
      // A locked option stays listed, dimmed, with its reason as the tooltip; it cannot be chosen.
      if (o.disabled) li.setAttribute("aria-disabled", "true");
      if (o.title) li.title = o.title;
      const text = document.createElement("span");
      text.textContent = o.label;
      li.append(text);
      if (o.hint) {
        const hint = document.createElement("span");
        hint.className = "picker-hint";
        hint.textContent = o.hint;
        li.append(hint);
      }
      if (selected) li.insertAdjacentHTML("beforeend", CHECK);
      if (pin && o.value !== "auto") li.append(pinButton(o));
      li.addEventListener("mousedown", (e) => e.preventDefault()); // keep focus in the search box
      li.addEventListener("click", () => choose(i));
      li.addEventListener("mousemove", () => setActive(i, false));
      list.append(li);
    });
    if (!shown.length) {
      const empty = document.createElement("li");
      empty.className = "picker-empty";
      empty.textContent = "Nothing found";
      list.append(empty);
    }
  }

  /** The pin on an option: pins or unpins it without choosing it, and keeps the list where it was. */
  function pinButton(o) {
    const on = pin.isPinned(o.value);
    const b = document.createElement("button");
    b.type = "button";
    b.className = `picker-pin${on ? " on" : ""}`;
    b.title = on ? "Unpin" : "Pin to the top";
    b.setAttribute("aria-label", `${on ? "Unpin" : "Pin"} ${o.label}`);
    b.setAttribute("aria-pressed", String(on));
    b.innerHTML = PIN;
    b.addEventListener("mousedown", (e) => e.preventDefault());
    b.addEventListener("click", (e) => {
      e.stopPropagation(); // pinning is not choosing
      const top = list.scrollTop;
      pin.toggle(o.value);
      render();
      // The rows moved: the highlight follows the language, so Enter still means what is shown.
      setActive(shown.findIndex((x) => x.value === o.value), false);
      list.scrollTop = top;
    });
    return b;
  }

  function setActive(i, scroll = true) {
    active = i;
    for (const li of list.querySelectorAll(".picker-option")) {
      const on = Number(li.dataset.index) === i;
      li.classList.toggle("active", on);
      if (!on || !scroll) continue;
      if (!placement) {
        li.scrollIntoView({ block: "nearest" });
        continue;
      }
      const option = li.getBoundingClientRect();
      const bounds = list.getBoundingClientRect();
      if (option.top < bounds.top) list.scrollTop += option.top - bounds.top;
      else if (option.bottom > bounds.bottom) list.scrollTop += option.bottom - bounds.bottom;
    }
  }

  function fitPanel() {
    if (panel.hidden) return;
    const viewport = window.visualViewport;
    const top = viewport?.offsetTop ?? 0;
    const bottom = top + (viewport?.height ?? window.innerHeight);
    const trigger = button.getBoundingClientRect();
    const above = trigger.top - top - 14;
    const below = bottom - trigger.bottom - 14;
    panel.style.maxHeight = "";
    if (placement === "viewport") {
      const up = above > below && below < Math.min(panel.offsetHeight, 300);
      const left = viewport?.offsetLeft ?? 0;
      const right = left + (viewport?.width ?? window.innerWidth);
      panel.style.width = Math.min(Math.max(trigger.width, 244), right - left - 20) + "px";
      panel.style.left = Math.max(left + 10, Math.min(trigger.left, right - panel.offsetWidth - 10)) + "px";
      panel.style.maxHeight = Math.max(0, Math.min(380, up ? above : below)) + "px";
      panel.style.top = (up ? trigger.top - panel.offsetHeight - 6 : trigger.bottom + 6) + "px";
      return;
    }
    const preferredSpace = placement === "above" ? above : below;
    const openAbove = preferredSpace >= panel.offsetHeight ? placement === "above" : above >= below;
    panel.toggleAttribute("data-open-above", openAbove);
    panel.style.maxHeight = `min(60vh, ${Math.max(0, openAbove ? above : below)}px)`;
  }

  function open() {
    if (openPicker && openPicker !== api) openPicker.close();
    openPicker = api;
    if (input) input.value = "";
    render();
    panel.hidden = false;
    root.classList.add("open");
    button.setAttribute("aria-expanded", "true");
    if (placement) fitPanel();
    setActive(shown.findIndex((o) => o.value === select.value));
    if (input) input.focus({ preventScroll: true });
    else button.focus({ preventScroll: Boolean(placement) });
  }

  function close({ focus = false } = {}) {
    if (panel.hidden) return;
    panel.hidden = true;
    root.classList.remove("open");
    button.setAttribute("aria-expanded", "false");
    if (openPicker === api) openPicker = null;
    if (focus) button.focus();
  }

  function choose(i) {
    const o = shown[i];
    if (!o || o.disabled) return;
    close({ focus: true });
    if (o.value === select.value) return;
    select.value = o.value;
    select.dispatchEvent(new Event("change"));
  }

  function onKey(e) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (panel.hidden) return open();
      setActive(moveIndex(active, e.key === "ArrowDown" ? 1 : -1, shown.length));
    } else if (e.key === "Enter" && !panel.hidden) {
      e.preventDefault();
      choose(active >= 0 ? active : 0);
    } else if (e.key === "Escape" && !panel.hidden) {
      e.preventDefault();
      close({ focus: true });
    } else if (e.key === "Tab") {
      close();
    }
  }

  button.addEventListener("click", () => (panel.hidden ? open() : close()));
  button.addEventListener("keydown", onKey);
  input?.addEventListener("keydown", onKey);
  input?.addEventListener("input", () => {
    render();
    if (placement) fitPanel();
    setActive(shown.length ? 0 : -1);
  });
  document.addEventListener("mousedown", (e) => {
    if (!panel.hidden && !root.contains(e.target)) close();
  });
  if (placement) {
    window.addEventListener("scroll", fitPanel, { passive: true });
    window.addEventListener("resize", fitPanel);
  }

  if (placement === "viewport") {
    panel.classList.add("picker-floating");
    const dialog = select.closest("dialog");
    dialog?.addEventListener("close", () => close());
    dialog?.addEventListener("scroll", fitPanel, { passive: true });
    window.visualViewport?.addEventListener("resize", fitPanel);
    window.visualViewport?.addEventListener("scroll", fitPanel);
    new MutationObserver(sync).observe(select, { attributes: true, attributeFilter: ["disabled"], childList: true });
  }
  const api = { sync, open, close };
  sync();
  return api;
}
