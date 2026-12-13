import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import "../public/term-store.js";
import { withTerms } from "../public/glossary.js";

const { change, merge, asPairs, readSite, readChrome, clean } = (globalThis as any).aerraTerms;
const term = (name:string, preferred:string) => ({ language:"German", term:name, preferred });
const first = change([], term("workspace","Arbeitsbereich"))[0];
afterEach(() => vi.unstubAllGlobals());

describe("profile glossary sync", () => {
  it("uses the same UI and merge code on both sides", () => {
    const read = (file:string) => readFileSync(new URL(file,import.meta.url),"utf8").replaceAll("\r\n","\n");
    for (const file of ["term-store.js","terms.js","terms.css"]) {
      expect(read("../public/"+file)).toEqual(read("../extension/lib/"+file));
    }
  });
  it("imports old lists, deduplicates identical pairs and keeps translations that disagree", async () => {
    vi.stubGlobal("localStorage",{getItem:(key:string) => key.endsWith("v1") ? JSON.stringify({German:[["cat","Katze"],["web","Netz"]]}) : null});
    vi.stubGlobal("chrome",{storage:{local:{get:async()=>({glossary:{German:[["cat","Katze"],["web","Web"]]}})}}});
    const site=readSite(), ext=await readChrome();
    const rows=merge(site,ext);
    expect(rows.filter((r:any)=>r.language)).toHaveLength(3);
    expect(merge(rows,site,ext)).toEqual(rows);
    expect(merge(ext,site)).toEqual(rows);
    expect(asPairs(rows).German).toHaveLength(2);
  });
  it("merges independent changes without losing terms", () => {
    const a=change([first],term("order","Bestellung"));
    const b=change([first],term("invoice","Rechnung"));
    expect(asPairs(merge(a,b)).German).toHaveLength(3);
  });
  it("keeps a deletion even when an offline copy saves a later edit", () => {
    const gone=change([first],{original:first,remove:true});
    const other={...first,preferred:"Bereich",rev:gone[0].rev+1};
    for (const rows of [merge(gone,[other]),merge([other],gone)]) {
      expect(asPairs(rows)).toEqual({});
      expect(rows[0]).not.toHaveProperty("term");
    }
  });
  it("rejects stale drafts even for same-millisecond writes", () => {
    expect(()=>change([{...first,preferred:"Bereich"}],{original:first,remove:true})).toThrow(/changed/);
  });
  it("rejects malformed entries and drops unrelated keys", () => {
    expect(()=>clean([{...first,term:null}])).toThrow();
    expect(clean([{...first,apiKey:"unrelated"}])).toEqual([first]);
  });
  it("keeps merged terms beyond 100 and only sends 100 matching pairs", () => {
    const rows = Array.from({length:110},(_,i)=>({...first,id:String(i),term:"word"+i}));
    const data=asPairs(rows);
    expect(data.German).toHaveLength(110);
    const payload={text: rows.map(r=>r.term).join(" "),target:"German"};
    expect(withTerms(payload,data).glossary).toHaveLength(100);
  });
});
