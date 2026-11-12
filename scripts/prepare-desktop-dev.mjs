import { cp, mkdir, open } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { restoreInterruptedExports } from "./parked-build-directories.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const runtimeRoot = join(root, "desktop-dist");
const frontendRoot = join(root, "src-tauri", "frontend");

// 上一次 `build:desktop-frontend` 被中断时，`app/api` / `app/m` / `proxy.ts` 还停在停车目录里。
// 不挪回来，dev server 照样能起来，但所有 `/api/*` 都是 404。
await restoreInterruptedExports(root);

await mkdir(join(runtimeRoot, "server"), { recursive: true });
const placeholder = await open(join(runtimeRoot, process.platform === "win32" ? "node.exe" : "node"), "a");
await placeholder.close();
await mkdir(join(frontendRoot, "icons"), { recursive: true });
await cp(join(root, "public", "icons", "icon-192.png"), join(frontendRoot, "icons", "icon-192.png"));

