import { readFileSync } from "node:fs";
import https from "node:https";

const auth = JSON.parse(readFileSync(process.env.HOME + "/.pi/agent/auth.json", "utf8"))["qoder-cn"];

function plain(urlStr: string): Promise<{status:number; text:string}> {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const req = https.request({ hostname: u.hostname, path: u.pathname + u.search, method: "GET",
      headers: { authorization: `Bearer ${auth.access}`, "user-agent": "QoderWork/1.1.75", accept: "application/json" } },
      (res) => { let d=""; res.setEncoding("utf8"); res.on("data",c=>d+=c); res.on("end",()=>resolve({status:res.statusCode??0,text:d})); });
    req.on("error", reject); req.end();
  });
}

(async () => {
  for (const path of ["/api/v2/user/plan", "/api/v1/userinfo", "/api/v2/user/quota", "/api/v2/model/context"]) {
    try {
      const r = await plain("https://openapi.qoder.com.cn" + path);
      console.log(`\n### ${path} -> HTTP ${r.status}`);
      console.log(r.text.slice(0, 1200));
    } catch (e) { console.log(path, "ERR", (e as Error).message); }
  }
})();
