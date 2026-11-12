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
  const text = await new Promise<string>((resolve, reject) => {
    const req = https.request({ hostname: url.hostname, path: url.pathname + url.search, method: "GET",
      headers: { ...headers, "content-length": Buffer.byteLength(body) } }, (res) => {
      let d = ""; res.setEncoding("utf8"); res.on("data", (c) => (d += c)); res.on("end", () => resolve(d));
    });
    req.on("error", reject); req.write(body); req.end();
  });
  const payload = JSON.parse(text);
  console.log("key".padEnd(16), "display".padEnd(22), "当前max_input".padStart(12), " 可选档位");
  for (const r of payload.chat) {
    const cfg = r.context_config ?? {};
    const opts = Object.entries(cfg).map(([k, v]: any) =>
      `${k}=${v.token_count}${v.is_default ? "*" : ""}`).join(" ");
    console.log(String(r.key).padEnd(16), String(r.display_name).padEnd(22),
      String(r.max_input_tokens).padStart(12), " ", opts || "(无)");
  }
  console.log("\n=== 带 context_config 的模型数 / 总数 ===");
  console.log(payload.chat.filter((r: any) => r.context_config).length, "/", payload.chat.length);
})();
