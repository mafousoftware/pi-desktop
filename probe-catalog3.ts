import { readFileSync } from "node:fs";
import https from "node:https";
import { createCosySession } from "./lib/qoder-cn/cosy.ts";
import { encodeQoderBase64 } from "./lib/qoder-cn/qoder-base64.ts";
import { QODER_CN, QODER_CN_MODELS_PATH } from "./lib/qoder-cn/constants.ts";

async function get(urlStr: string, path: string) {
  const auth = JSON.parse(readFileSync(process.env.HOME + "/.pi/agent/auth.json", "utf8"))["qoder-cn"];
  const session = createCosySession({
    uid: auth.uid, nickname: auth.nickname, accessToken: auth.access,
    refreshToken: auth.refresh, userType: auth.userType,
    organizationId: auth.organizationId, organizationName: auth.organizationName,
  });
  const url = new URL(urlStr + path);
  const body = encodeQoderBase64("{}");
  const headers = session.headers(body, url.toString(), { sse: false, accept: "application/json" });
  return await new Promise<{ status: number; text: string }>((resolve, reject) => {
    const req = https.request({
      hostname: url.hostname, path: url.pathname + url.search, method: "GET",
      headers: { ...headers, "content-length": Buffer.byteLength(body) },
    }, (res) => {
      let data = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (data += c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, text: data }));
    });
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

(async () => {
  const { text } = await get(QODER_CN.gateway, QODER_CN_MODELS_PATH);
  const payload = JSON.parse(text);
  console.log("=== chat[0] 完整字段 ===");
  console.log(JSON.stringify(payload.chat[0], null, 2).slice(0, 3000));
  console.log("\n=== 全响应里出现 128 的数字 ===");
  const seen = new Set<string>();
  (function walk(v: any, path: string) {
    if (v && typeof v === "object") {
      for (const [k, x] of Object.entries(v)) walk(x, path + "." + k);
    } else if (typeof v === "number" && String(v).includes("128") && !seen.has(path)) {
      seen.add(path); console.log(path, "=", v);
    }
  })(payload, "$");
  console.log("\n=== 所有含 token/context/window/limit 的字段名 ===");
  const keys = new Set<string>();
  (function walk(v: any) {
    if (v && typeof v === "object") {
      for (const [k, x] of Object.entries(v)) {
        if (/token|context|window|limit/i.test(k)) keys.add(k);
        walk(x);
      }
    }
  })(payload, "$");
  console.log([...keys].join(", "));
})();
