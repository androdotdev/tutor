import {reserveScript} from "../src/lib/limits";
import {randomUUID} from "node:crypto";
const key = "smoke:" + randomUUID();
const url = process.env.KV_REST_API_URL;
const token = process.env.KV_REST_API_TOKEN;
if (!url || !token) throw Error("No database credentials");
async function run(...args:string[]) {
 const res = await fetch(url!,{method:"POST",headers:{authorization:"Bearer "+token,"content-type":"application/json"},body:JSON.stringify(["EVAL",reserveScript,"1",key,...args])});
 const {result} = await res.json();
 if(result!==0 && result!==1) throw Error("Quota check failed");
 return result;
}
const results = await Promise.all(Array.from({length:6},()=>run("chat","3","speak","2")));
if(results.filter(Boolean).length!==2 || await run("chat","3")!==1 || await run("chat","3")!==0) throw Error("Overbooking or partial charge");
console.log("Atomic quota test passed");
