import {GET as usage} from "../src/app/api/quota/route";
import {test,expect,afterEach} from "bun:test";
import {POST as chat} from "../src/app/api/chat/route";
import {POST as speak} from "../src/app/api/speak/route";
import {POST as stt} from "../src/app/api/stt/route";
import {POST as translate} from "../src/app/api/translate/route";
import {modules} from "../src/lib/course";
import {cachedNotes} from "../src/lib/translation-cache";
const realFetch = globalThis.fetch;
const original = {...process.env};
const commands:string[][]=[];
afterEach(()=>{
  globalThis.fetch=realFetch;
  commands.length=0;
  for(const key of ["KV_REST_API_URL","KV_REST_API_TOKEN","LYCEUM_PAUSE_AI","SARVAM_API_KEY"]){
    if(original[key]===undefined) delete process.env[key]; else process.env[key]=original[key];
  }
});
function mockQuota(result:unknown){
  process.env.KV_REST_API_URL="https://quota.invalid";
  process.env.KV_REST_API_TOKEN="mock";
  globalThis.fetch=(async (url,options)=>{
    commands.push([String(url), ...JSON.parse(String(options?.body))]);
    return Response.json({result: typeof result === "function" ? result(commands.at(-1)) : result});
  }) as typeof fetch;
}
function request(say:unknown=true){
  return new Request("https://demo.invalid",{method:"POST",body:JSON.stringify({moduleId:modules[0].id,text:"hello",say})});
}
test("spoken chat reserves both quotas and replay uses the same speech bucket",async()=>{
  mockQuota(0);
  expect((await chat(request())).status).toBe(429);
  expect((await speak(request())).status).toBe(429);
  expect((await stt(request())).status).toBe(429);
  expect(commands.length).toBe(3);
  expect(commands[0]).toContain("chat");
  expect(commands[0]).toContain("speak");
  expect(commands[1]).toContain("speak");
  expect(commands[2]).toContain("stt");
  expect(commands[0][4]).toBe(commands[1][4]);
});
test("invalid store response and emergency pause fail closed",async()=>{
  mockQuota(null);
  expect((await chat(request("true"))).status).toBe(503);
  expect(commands[0]).not.toContain("speak");
  process.env.LYCEUM_PAUSE_AI="1";
  expect((await speak(request())).status).toBe(503);
  expect(commands.length).toBe(1);
});


test("usage reads the reservation bucket without spending quota or revealing network details",async()=>{
  mockQuota(["148","1",null,null,"15","12",null,null]);
  const response=await usage(request());
  const data=await response.json();
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(data.items.map((entry:{remaining:number})=>entry.remaining)).toEqual([2,8,0,4]);
  expect(data.items[0].shared).toBe(true);
  expect(new Date(data.resetAt).getUTCHours()).toBe(0);
  expect(commands[0][1]).toBe("HMGET");
  mockQuota(0);
  await chat(request());
  expect(commands[0][2]).toBe(commands[1][4]);
  expect(commands[0][4]).toBe(commands[1][7]);
});

test("unavailable quota never reports a fresh allowance",async()=>{
  mockQuota([]);
  expect((await usage(request())).status).toBe(503);
});

test("oversized code is rejected before quota reservation", async () => {
  mockQuota(1);
  const req = new Request("https://demo.invalid", {method:"POST", body:JSON.stringify({
    moduleId: modules[0].id, text:"hint", sharedCode:"x".repeat(8001),
  })});
  expect((await chat(req)).status).toBe(400);
  expect(commands).toHaveLength(0);
});

test("notes translation validates before spending quota and uses its own bucket",async()=>{
  mockQuota((cmd:string[])=>cmd[2].includes("HINCRBY") ? 0 : 1);
  const bad = new Request("https://demo.invalid",{method:"POST",body:JSON.stringify({moduleId:modules[0].id,language:"Klingon"})});
  expect((await translate(bad)).status).toBe(400);
  expect(commands).toHaveLength(0);
  const ok = new Request("https://demo.invalid",{method:"POST",body:JSON.stringify({moduleId:modules[0].id,language:"Hindi"})});
  expect((await translate(ok)).status).toBe(429);
  expect(commands).toHaveLength(3);
  expect(commands[1]).toContain("translate");
});


test("shared translation hits skip billing and depend on content and language", async () => {
  const saved = new Map<string,string>();
  mockQuota((cmd:string[]) => {
    if (cmd[2].includes("HINCRBY")) return 1;
    if (cmd[2].includes("DEL")) {
      saved.set(cmd[4],cmd[7]);
      return 1;
    }
    return saved.get(cmd[4]) ?? 1;
  });
  let generated = 0;
  const load = (text:string, lang:"Hindi"|"Tamil") => cachedNotes(request(),"lesson",text,lang,async()=>{
    generated++;
    return {markdown:"translated",partial:false};
  });
  expect((await (await load("first","Hindi")).json()).cached).toBe(false);
  expect(commands[2].at(-1)).toBe("604800");
  expect((await (await load("first","Hindi")).json()).cached).toBe(true);
  expect(commands.length).toBe(4);
  await load("changed","Hindi");
  await load("first","Tamil");
  expect(generated).toBe(3);
});

test("busy locks and bad store responses spend no quota", async () => {
  for (const [value, status] of [[0,409],[null,503],["invalid",503]] as const) {
    mockQuota(value);
    const response = await cachedNotes(request(),"lesson","notes","Hindi",async()=>{throw Error()});
    expect(response.status).toBe(status);
  }
  expect(commands).toHaveLength(3);
});

test("provider errors release the lock without caching or leaking details", async () => {
  mockQuota(1);
  const response = await cachedNotes(request(),"lesson","notes","Hindi",async()=>{throw Error("private")});
  expect(response.status).toBe(502);
  expect(await response.text()).not.toContain("private");
  expect(commands[2].slice(5)).toEqual([commands[1][7]]);
  expect(commands[3].slice(4)).toEqual(commands[0].slice(4));
});

function mockChatProvider(content: string) {
  process.env.SARVAM_API_KEY = "mock";
  mockQuota(1);
  const redis = globalThis.fetch;
  globalThis.fetch = (async (url, init) => {
    if (String(url).startsWith("https://quota.invalid")) return redis(url, init);
    if (String(url).endsWith("/chat/completions")) {
      const data = {choices: [{delta: {content}}]};
      return new Response("data: " + JSON.stringify(data) + "\n\ndata: [DONE]\n\n");
    }
    return new Response("Unavailable", {status: 503});
  }) as typeof fetch;
}

test("empty spoken chat refunds both personal fields in the original bucket", async () => {
  mockChatProvider("");
  expect(await (await chat(request())).text()).toContain("empty reply");
  expect(commands).toHaveLength(2);
  expect(commands[1].slice(4)).toEqual([commands[0][4],commands[0][7],commands[0][11]]);
});

test("failed speech refunds only speech after a successful chat", async () => {
  mockChatProvider("What did you try?");
  const body = await (await chat(request())).text();
  expect(body).toContain("voice-error");
  expect(body).toContain("What did you try?");
  expect(commands[1].slice(5)).toEqual([commands[0][11]]);
});

test("successful text chat needs no refund", async () => {
  mockChatProvider("What did you try?");
  expect(await (await chat(request(false))).text()).toContain("done");
  expect(commands).toHaveLength(1);
});

test("failed transcription and replay release their personal reservations", async () => {
  mockChatProvider("");
  expect((await stt(request())).status).toBe(502);
  expect(await (await speak(request())).text()).toContain("voice-error");
  expect(commands[1].slice(5)).toEqual([commands[0][7]]);
  expect(commands[3].slice(5)).toEqual([commands[2][7]]);
});
