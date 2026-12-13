import { describe, expect, it, vi, afterEach } from "vitest";
import "../public/term-store.js";
import { withTerms } from "../public/glossary.js";
import { parseRequest, buildMessages } from "../src/prompt";
import { createApi } from "../extension/lib/api.js";
import { postTranslate } from "../public/requests.js";
const store = (globalThis as any).aerraTerms;
const base = { source:"auto", target:"Russian", text:"Gift", model:"@preset/gpt-sol-latest", effort:"minimal" };
const german = ["Gift","токсин","German"];
const english = ["Gift","сувенир","English (US)"];
const fallback = ["Gift","резерв"];
const glossary = {Russian:[german, english, fallback]};
const make = (source?:string, preferred="токсин") => ({language:"Russian", source, term:"Gift", preferred});
afterEach(() => vi.unstubAllGlobals());

describe("glossary directions", () => {
  it("preserves source and translation across the sync boundary", () => {
    const a=store.change([],make("German"));
    const b=store.change([],make("English (US)"));
    const rows=store.clean(store.merge(a,b));
    expect(rows.filter((r:any)=>r.language)).toHaveLength(2);
    expect(store.asPairs(rows).Russian).toHaveLength(2);
    expect(() => store.change(rows,make("German"))).toThrow(/exists/);
  });
  it("moves an entry to a specific pair without modifying its ID", () => {
    const [original]=store.change([],make());
    const [moved]=store.change([original],{...make("German"), original});
    expect(moved.id).toBe(original.id);
    expect(moved.source).toBe("German");
    expect(store.merge([moved],[original])).toEqual([moved]);
  });
  it("reads legacy v2 as any language on the site and in Chrome", async () => {
    const rows=store.change([],make());
    const key="translator.terms.v2";
    vi.stubGlobal("localStorage",{getItem:(k:string)=>k===key ? JSON.stringify(rows) : null});
    vi.stubGlobal("chrome",{storage:{local:{get:async()=>({[key]:rows})}}});
    for (const data of [store.readSite(),await store.readChrome()]) expect(store.asPairs(data)).toEqual({Russian:[german.slice(0,2)]});
  });
  it("matches the exact direction before a generic fallback, without reversing it", () => {
    for(const [source,preferred] of [["German","токсин"],["English (US)","сувенир"],["French","резерв"]]){
      expect(withTerms({...base, source},glossary).glossary).toEqual([["Gift",preferred]]);
    }
    expect(withTerms({...base,source:"Russian", target:"German"},glossary)).not.toHaveProperty("glossary");
    expect(withTerms({...base,source:"French"},{Russian:[german,english]})).not.toHaveProperty("glossary");
  });
  it("keeps labels for auto-detection and excludes unrelated terms", () => {
    const body=withTerms(base,{Russian:[german,english,fallback,["other","другое","English (US)"]]});
    const result=parseRequest(body);
    if (!result.ok) throw Error(result.error);
    expect(result.req.glossary).toEqual([german,english,fallback]);
    const [system,user]=buildMessages(result.req);
    expect(system.content).toContain("matching source language only");
    expect(user.content).toContain(JSON.stringify(english));
    expect(user.content).toContain(JSON.stringify(german));
  });
  it("validates source labels and filters manually submitted API triples", () => {
    const result=parseRequest({...base,source:"German",glossary:[fallback,english,german]});
    if (!result.ok) throw Error(result.error);
    expect(result.req.glossary).toEqual([german.slice(0,2)]);
    for (const from of ["auto","Unknown",3,null]) expect(parseRequest({...base,glossary:[["a","b",from]]}).ok).toBe(false);
  });
  it("selects extension settings for selections and permits a popup override",async()=>{
    const fetch=vi.fn(async (_url, init)=>new Response("{}"));
    const api=createApi({fetch,getSettings:async()=>({source:"German",target:"Russian",glossary,apiKey:"test"})});
    await api.translate("Gift");
    await api.translate("Gift",{source:"auto"});
    const [explicit,auto]=fetch.mock.calls.map(call=>JSON.parse(call[1].body));
    expect(explicit.source).toBe("German");
    expect(explicit.glossary).toEqual([german.slice(0,2)]);
    expect(auto.source).toBeUndefined();
    expect(auto.glossary).toEqual(glossary.Russian);
  });
  it("keeps matches for later chunks but caps the actual request",async()=>{
    const pairs=Array.from({length:105},(_,i)=>["term"+i,"word","German"]);
    const data=withTerms({...base,text:pairs.map(p=>p[0]).join(" ")},{Russian:pairs},Infinity);
    expect(data.glossary.length).toBe(105);
    const piece=withTerms({...base,text:"term0"},{Russian:data.glossary});
    expect(piece.glossary).toEqual([pairs[0]]);
    const fetch=vi.fn(async (_url, init)=>new Response(""));
    await postTranslate(fetch,data,undefined,()=>{});
    expect(JSON.parse(fetch.mock.calls[0][1].body).glossary).toHaveLength(100);
  });
});
