import { access, mkdir, readdir, rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";

/**
 * `build-desktop-frontend.mjs` 在静态导出期间把 `app/api`、`app/m` 和 `proxy.ts` 挪到
 * `.desktop-api-<pid>` / `.desktop-m-<pid>` / `.desktop-proxy-<pid>.ts`，结束后再挪回来
 * （`output: "export"` 不能包含依赖请求的路由）。进程被 Ctrl+C 两次、`kill -9`、
 * 或 CI 取消时 `finally` 不跑，工作区就停在「整个后端被删掉」的样子：
 * `git status` 一片 `D`，dev server 能起来但所有 `/api/*` 都是 404。
 *
 * 这里在导出 / 开发启动之前，把这些 pid 已经不在的停车目录挪回原位。目标路径上已经
 * 有东西时不覆盖（那份才是当前源码），只丢掉过期副本。
 */
const PARKED_SOURCES = [
  { name: /^\.desktop-api-(\d+)$/, target: "app/api" },
  { name: /^\.desktop-m-(\d+)$/, target: "app/m" },
  { name: /^\.desktop-proxy-(\d+)\.ts$/, target: "proxy.ts" },
];
/** 导出期间整个 `.next` 也被停车，但它是构建产物：现行目录还在就直接丢掉副本。 */
const PARKED_NEXT_OUTPUT = /^\.desktop-next-(\d+)(?:\.orphan)?$/;

function processIsAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM：进程存在，只是没有发信号的权限。
    return error?.code === "EPERM";
  }
}

async function exists(target) {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

export async function restoreInterruptedExports(root, { isAlive = processIsAlive, warn = console.warn } = {}) {
  const restored = [];
  const discarded = [];
  for (const entry of await readdir(root)) {
    const nextOutput = PARKED_NEXT_OUTPUT.exec(entry);
    const parked = nextOutput ? null : PARKED_SOURCES.find((source) => source.name.test(entry));
    if (!nextOutput && !parked) continue;
    const parkedPid = Number((nextOutput ?? parked.name.exec(entry))[1]);
    // 另一个导出还在跑，别动它的停车目录。
    if (isAlive(parkedPid)) continue;
    const source = join(root, entry);
    const target = join(root, nextOutput ? ".next" : parked.target);
    if (await exists(target)) {
      await rm(source, { recursive: true, force: true });
      discarded.push(entry);
    } else {
      // `app/` 本身也可能被别的操作带走，先保证父目录在。
      await mkdir(dirname(target), { recursive: true });
      await rename(source, target);
      restored.push(`${entry} → ${nextOutput ? ".next" : parked.target}`);
    }
  }
  for (const item of restored) warn(`[desktop-build] 恢复上次被中断的导出：${item}`);
  for (const item of discarded) warn(`[desktop-build] 清理上次被中断导出的残留：${item}`);
  return { restored, discarded };
}
