import { readFileSync } from "node:fs";
import https from "node:https";
import { createCosySession } from "./lib/qoder-cn/cosy.ts";
import { encodeQoderBase64 } from "./lib/qoder-cn/qoder-base64.ts";
import { QODER_CN, QODER_CN_MODELS_PATH } from "./lib/qoder-cn/constants.ts";

(async () => {
  const auth = JSON.parse(readFileSync(process.env.HOME + "/.pi/agent/auth.json", "utf8"))["qoder-cn"];
  const session = createCosySession({
    uid: auth.uid, nickname: auth.nickname, accessToken: auth.access,
    refreshToken: auth.refresh, userType: auth.userType,
    organizationId: auth.organizationId, organizationName: auth.organizationName,
  });
  const url = new URL(`${QODER_CN.gateway}${QODER_CN_MODELS_PATH}`);
  const body = encodeQoderBase64("{}");
  const headers = session.headers(body, url.toString(), { sse: false, accept: "application/json" });
  console.log("headers:", Object.keys(headers));

  const text = await new Promise<string>((resolve, reject) => {
    const req = https.request({
      hostname: url.hostname, path: url.pathname + url.search, method: "GET",
      headers: { ...headers, "content-length": Buffer.byteLength(body) },
    }, (res) => {
      let data = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (data += c));
      res.on("end", () => { console.error("HTTP", res.statusCode); resolve(data); });
    });
    req.on("error", reject);
    req.write(body);
    req.end();
  });
  const payload = JSON.parse(text);
  console.log("顶层 keys:", Object.keys(payload));
  for (const scene of ["chat", "app"]) {
    const rows = payload[scene];
    if (!Array.isArray(rows)) continue;
    console.log(`--- ${scene}: ${rows.length} ---`);
    for (const r of rows) {
      console.log(`${String(r.key).padEnd(16)} ${String(r.display_name).padEnd(24)} max_input_tokens=${r.max_input_tokens} enable=${r.enable}`);
    }
  }
})();
