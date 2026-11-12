import { readFileSync } from "node:fs";
import { fetchQoderCnCatalog } from "./lib/qoder-cn/catalog.ts";

(async () => {
  const auth = JSON.parse(readFileSync(process.env.HOME + "/.pi/agent/auth.json", "utf8"))["qoder-cn"];
  const rows = await fetchQoderCnCatalog({
    uid: auth.uid,
    nickname: auth.nickname,
    accessToken: auth.access,
    refreshToken: auth.refresh,
    userType: auth.userType,
    organizationId: auth.organizationId,
    organizationName: auth.organizationName,
  }, new AbortController().signal);

  console.log("上游返回条目数:", rows.length);
  for (const r of rows) {
    console.log(`${r.key.padEnd(16)} ${r.displayName.padEnd(22)} ctx=${r.maxInputTokens} efforts=${r.efforts.join(",") || "-"}`);
  }
})();
