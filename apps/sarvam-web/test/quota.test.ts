import {GET as usage} from "../src/app/api/quota/route";
import {test,expect,afterEach} from "bun:test";
import {POST as chat} from "../src/app/api/chat/route";
import {POST as speak} from "../src/app/api/speak/route";
import {POST as stt} from "../src/app/api/stt/route";
import {modules} from "../src/lib/course";
const realFetch = globalThis.fetch;
const original = {...process.env};
const commands:string[][]=[];
afterEach(()=>{
  globalThis.fetch=realFetch;
  commands.length=0;
  for(const key of ["KV_REST_API_URL","KV_REST_API_TOKEN","LYCEUM_PAUSE_AI"]){
    if(original[key]===undefined) delete process.env[key]; else process.env[key]=original[key];
  }
});
function mockQuota(result:unknown){
  process.env.KV_REST_API_URL="https://quota.invalid";
  process.env.KV_REST_API_TOKEN="mock";
  globalThis.fetch=(async (url,options)=>{
    commands.push([String(url), ...JSON.parse(String(options?.body))]);
    return Response.json({result});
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
  mockQuota(["148","1",null,null,"15","12"]);
  const response=await usage(request());
  const data=await response.json();
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(data.items.map((entry:{remaining:number})=>entry.remaining)).toEqual([2,8,0]);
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
