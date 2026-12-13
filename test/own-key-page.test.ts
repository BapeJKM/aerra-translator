import { describe, expect, it } from "vitest";
// @ts-ignore plain JS module served to the browser
import { createKeyStore, LEGACY_KEY_STORAGE, OWN_KEY_HEADER, OWN_KEY_STORAGE, limitLinkText, setupOwnKey, usageText, withKey } from "../public/own-key.js";
import { vi } from "vitest";

const memory = () => {
  const m = new Map<string, string>();
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};
const mapVault = () => {
  const m = new Map<string, unknown>();
  return { get: async (k: string) => m.get(k), put: async (k: string, v: unknown) => void m.set(k, v) };
};
const KEY = "sk-or-v1-" + "b".repeat(64);

describe("own key in the page", () => {
  it("leaves requests alone without a key", () => {
    const init = { method: "POST", headers: { "Content-Type": "application/json" } };
    expect(withKey(init, "")).toBe(init);
  });

  it("adds the key header and keeps the other headers", () => {
    const out = withKey({ method: "POST", headers: { "Content-Type": "audio/wav" } }, "sk-or-v1-x");
    expect(out.headers.get(OWN_KEY_HEADER)).toBe("sk-or-v1-x");
    expect(out.headers.get("Content-Type")).toBe("audio/wav");
    expect(out.method).toBe("POST");
  });
});

describe("encrypted key store", () => {
  it("keeps only ciphertext in localStorage and reads the key back", async () => {
    const storage = memory();
    const vault = mapVault();
    expect(await createKeyStore({ storage, vault, subtle: crypto.subtle }).save(KEY)).toBe(true);
    const raw = storage.getItem(OWN_KEY_STORAGE)!;
    expect(raw).not.toContain("sk-or");
    expect(await createKeyStore({ storage, vault, subtle: crypto.subtle }).load()).toBe(KEY);
  });

  it("moves a plain key from the first version into the encrypted entry", async () => {
    const storage = memory();
    storage.setItem(LEGACY_KEY_STORAGE, ` ${KEY} `);
    const vault = mapVault();
    expect(await createKeyStore({ storage, vault, subtle: crypto.subtle }).load()).toBe(KEY);
    expect(storage.getItem(LEGACY_KEY_STORAGE)).toBeNull();
    expect(await createKeyStore({ storage, vault, subtle: crypto.subtle }).load()).toBe(KEY);
  });

  it("forgets the key when the AES key is gone", async () => {
    const storage = memory();
    await createKeyStore({ storage, vault: mapVault(), subtle: crypto.subtle }).save(KEY);
    expect(await createKeyStore({ storage, vault: mapVault(), subtle: crypto.subtle }).load()).toBe("");
  });

  it("removes the key", async () => {
    const storage = memory();
    const store = createKeyStore({ storage, vault: mapVault(), subtle: crypto.subtle });
    await store.save(KEY);
    await store.save("");
    expect(storage.m.size).toBe(0);
  });

  it("reports when it cannot store the key", async () => {
    const broken = { get: async () => { throw new Error("no idb"); }, put: async () => {} };
    const storage = memory();
    expect(await createKeyStore({ storage, vault: broken, subtle: crypto.subtle }).save(KEY)).toBe(false);
    expect(storage.m.size).toBe(0);
  });
});

describe("usage line", () => {
  it("shows what is left of a monthly limit", () => {
    expect(usageText({ limit: 5, remaining: 3.8, reset: "monthly", monthly: 1.2 })).toBe("Limit: $3.80 left of $5.00 a month.");
  });
  it("shows a limit with no reset as a total", () => {
    expect(usageText({ limit: 6, remaining: 4.05, reset: null, monthly: 1.58 })).toBe("Limit: $4.05 left of $6.00 in total.");
  });
  it("says there is no limit and shows this month's spend", () => {
    expect(usageText({ limit: null, remaining: null, reset: null, monthly: 1.2 })).toBe("No spending limit on this key. Spent this month: $1.20.");
  });
  it("offers to change a limit that exists and to set one that does not", () => {
    expect(limitLinkText({ limit: 5, remaining: 3.8, reset: "monthly", monthly: 1.2 })).toBe("Change limit");
    expect(limitLinkText({ limit: null, remaining: null, reset: null, monthly: 1.2 })).toBe("Set a spending limit");
    expect(limitLinkText(null)).toBe("Set a spending limit");
  });
});

/** A stand-in for a DOM element with just what setupOwnKey touches. */
function fakeEl(extra: Record<string, unknown> = {}) {
  const listeners: Record<string, ((e: any) => void)[]> = {};
  return {
    dataset: {} as Record<string, string>, title: "", hidden: false, disabled: false, checked: false, value: "", textContent: "", open: false,
    classList: { toggle() {} }, parentElement: { querySelector: () => null },
    setAttribute() {}, focus() {},
    showModal() { this.open = true; }, close() { this.open = false; },
    addEventListener(type: string, fn: (e: any) => void) { (listeners[type] ??= []).push(fn); },
    fire(type: string) { for (const fn of listeners[type] ?? []) fn({ preventDefault() {} }); },
    ...extra,
  };
}

function setup({ saved = "", fetchFn = vi.fn(async () => new Response("{}")) } = {}) {
  const els = { button: fakeEl(), dialog: fakeEl(), form: fakeEl(), input: fakeEl(), status: fakeEl(), usage: fakeEl(), remove: fakeEl(), cancel: fakeEl(), liveAll: fakeEl() };
  const store = { load: async () => saved, save: async () => true };
  const onKeyRequired = vi.fn();
  const api = setupOwnKey({ store, storage: memory(), fetchFn, ...els, onChange() {}, onKeyRequired });
  return { api, els, onKeyRequired, fetchFn };
}

describe("key required", () => {
  it("calls onKeyRequired after load when no key is saved", async () => {
    const { api, onKeyRequired } = setup();
    expect(onKeyRequired).not.toHaveBeenCalled();
    await api.ready;
    expect(onKeyRequired).toHaveBeenCalledTimes(1);
  });

  it("calls onKeyRequired on a key_required 401 and passes the response through", async () => {
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ error: "Add your own OpenRouter key in Settings.", code: "key_required" }), { status: 401 }));
    const { api, onKeyRequired } = setup({ saved: KEY, fetchFn });
    await api.ready;
    const res = await api.fetch("/api/translate", { method: "POST" });
    expect(res.status).toBe(401);
    expect((await res.json()).code).toBe("key_required");
    expect(onKeyRequired).toHaveBeenCalledTimes(1);
  });

  it("does not call onKeyRequired when a key is saved and requests succeed", async () => {
    const { api, onKeyRequired } = setup({ saved: KEY });
    await api.ready;
    await api.fetch("/api/translate", { method: "POST" });
    expect(onKeyRequired).not.toHaveBeenCalled();
  });

  it("opens Settings with open()", async () => {
    const { api, els } = setup();
    await api.open();
    expect(els.dialog.open).toBe(true);
  });
});

describe("live for every model", () => {
  it("works without a key: the switch alone decides", async () => {
    const { api, els } = setup();
    await api.ready;
    expect(els.liveAll.disabled).toBe(false);
    expect(api.liveAll()).toBe(false);
    els.liveAll.checked = true;
    els.liveAll.fire("change");
    expect(api.liveAll()).toBe(true);
  });
});

describe("key problems from any route", () => {
  for (const [status, code, error] of [[401, "key_rejected", "OpenRouter rejected your key. Check it in Settings."], [402, "balance_empty", "OpenRouter balance is empty"]] as const) {
    it(`passes the ${code} message to onKeyRequired`, async () => {
      const fetchFn = vi.fn(async () => new Response(JSON.stringify({ error, code }), { status }));
      const { api, onKeyRequired } = setup({ saved: KEY, fetchFn });
      await api.ready;
      await api.fetch("/api/speak", { method: "POST" });
      expect(onKeyRequired).toHaveBeenCalledWith(error);
    });
  }
});
