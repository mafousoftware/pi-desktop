import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import test from "node:test";

const source = await readFile(new URL("./git-manager.ts", import.meta.url), "utf8");
const execFileAsync = promisify(execFile);

async function git(cwd, ...args) {
  return execFileAsync("git", ["-C", cwd, ...args]);
}

async function loadSubject() {
  const { createJiti } = await import("jiti");
  return createJiti(import.meta.url).import("./git-manager.ts");
}

test("force-deletes an explicitly confirmed local branch", () => {
  assert.match(source, /action === "delete_branch"[\s\S]*?\["branch", "-D", "--", await assertBranchName/);
});

test("prunes the tracking reference after deleting a remote branch", () => {
  assert.match(source, /action === "delete_remote_branch"[\s\S]*?\["push", remote\.remote, "--delete", remote\.branch\][\s\S]*?\["fetch", "--prune", remote\.remote\]/);
});

test("authenticates branch-level remote operations with that remote's credential", () => {
  // 远端凭据按远端 URL 保存：分支级推送/拉取/删除远端分支也必须走 askpass 代理，
  // 否则带口令的 SSH 私钥只会得到 Permission denied (publickey)。
  assert.match(source, /action === "delete_remote_branch"[\s\S]*?const url = await remoteUrl\(cwd, remote\.remote\);[\s\S]*?gitWithCredential\(cwd, \["push", remote\.remote, "--delete", remote\.branch\], url, null\)/);
  assert.match(source, /gitWithCredential\(cwd, \["fetch", "--prune", remote\.remote\], url, null\)/);
  assert.match(source, /action === "pull_branch"[\s\S]*?gitWithCredential\(cwd, \["fetch", upstream\.remote, [\s\S]*?await remoteUrl\(cwd, upstream\.remote\), null\)/);
  assert.match(source, /action === "push_branch"[\s\S]*?gitWithCredential\(cwd, \["push", upstream\.remote, [\s\S]*?await remoteUrl\(cwd, upstream\.remote\), null\)/);
});

test("looks up a remote URL by name so non-origin remotes can be authenticated", () => {
  assert.match(source, /async function remoteUrl\(cwd: string, name = "origin"\)[\s\S]*?\["remote", "get-url", name\]/);
});

test("merges a local source branch into an explicit local target branch", () => {
  assert.match(source, /action === "merge_branch"[\s\S]*?Source branch[\s\S]*?Target branch[\s\S]*?worktreeForBranch[\s\S]*?\["merge", "--no-edit", source\]/);
});

test("restores the whole working tree to its pre-edit state", async (t) => {
  const cwd = await mkdtemp(path.join(os.tmpdir(), "pi-desktop-git-discard-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await git(cwd, "init", "--initial-branch=main");
  await git(cwd, "config", "user.email", "test@example.com");
  await git(cwd, "config", "user.name", "Test User");
  await writeFile(path.join(cwd, "test.txt"), "original\n");
  await git(cwd, "add", "test.txt");
  await git(cwd, "commit", "-m", "initial");
  await writeFile(path.join(cwd, "test.txt"), "modified\n");
  await git(cwd, "add", "test.txt");

  const { runGitAction } = await loadSubject();
  const summary = await runGitAction(cwd, "discard_all");

  await git(cwd, "cat-file", "blob", "main:test.txt");
  assert.equal((await git(cwd, "show", "main:test.txt")).stdout.trim(), "original");
  assert.deepEqual(summary.changes.files.length, 0);
});

test("discards staged, unstaged, and untracked changes in one action", async (t) => {
  const cwd = await mkdtemp(path.join(os.tmpdir(), "pi-desktop-git-discard-all-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await git(cwd, "init", "--initial-branch=main");
  await git(cwd, "config", "user.email", "test@example.com");
  await git(cwd, "config", "user.name", "Test User");
  await writeFile(path.join(cwd, "tracked.txt"), "original\n");
  await git(cwd, "add", "tracked.txt");
  await git(cwd, "commit", "-m", "initial");

  await writeFile(path.join(cwd, "tracked.txt"), "modified\n");
  await writeFile(path.join(cwd, "staged.txt"), "staged\n");
  await git(cwd, "add", "staged.txt");
  await writeFile(path.join(cwd, "untracked.txt"), "untracked\n");
  await mkdir(path.join(cwd, "nested"), { recursive: true });
  await writeFile(path.join(cwd, "nested", "deep.txt"), "deep\n");
  await writeFile(path.join(cwd, ".gitignore"), "ignored.txt\n");
  await writeFile(path.join(cwd, "ignored.txt"), "ignored\n");

  const { runGitAction, getGitSummary } = await loadSubject();
  const before = await getGitSummary(cwd);
  assert.deepEqual(before.untrackedPaths.map((filePath) => path.basename(filePath)).sort(), [".gitignore", "nested", "untracked.txt"]);

  const summary = await runGitAction(cwd, "discard_all");

  assert.equal((await git(cwd, "show", "main:tracked.txt")).stdout.trim(), "original");
  assert.deepEqual(summary.changes.files.length, 0, "no change may survive discard_all");
  assert.deepEqual((await readdir(cwd)).sort(), [".git", "ignored.txt", "tracked.txt"]);
  assert.equal(await readFile(path.join(cwd, "ignored.txt"), "utf8"), "ignored\n");
});

test("discards a single staged file, including a file newly added to the index", async (t) => {
  const cwd = await mkdtemp(path.join(os.tmpdir(), "pi-desktop-git-discard-file-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await git(cwd, "init", "--initial-branch=main");
  await git(cwd, "config", "user.email", "test@example.com");
  await git(cwd, "config", "user.name", "Test User");
  await writeFile(path.join(cwd, "tracked.txt"), "original\n");
  await git(cwd, "add", "tracked.txt");
  await git(cwd, "commit", "-m", "initial");
  await writeFile(path.join(cwd, "new.txt"), "new\n");
  await git(cwd, "add", "new.txt");

  const { runGitAction, getGitSummary } = await loadSubject();
  await writeFile(path.join(cwd, "tracked.txt"), "changed\n");
  const restoredSummary = await runGitAction(cwd, "discard", { paths: [path.join(cwd, "tracked.txt")] });
  assert.equal(restoredSummary.changes.files.length, 0);
  assert.equal(await readFile(path.join(cwd, "tracked.txt"), "utf8"), "original\n");

  await writeFile(path.join(cwd, "new.txt"), "new\n");
  await git(cwd, "add", "new.txt");

  const summary = await runGitAction(cwd, "discard", { paths: [path.join(cwd, "new.txt")] });

  assert.equal(summary.changes.files.length, 0);
  assert.equal(await readFile(path.join(cwd, "tracked.txt"), "utf8"), "original\n");
  await assert.rejects(() => readFile(path.join(cwd, "new.txt")));
  assert.equal((await getGitSummary(cwd)).changes.files.length, 0);
});

test("merges source commits into the requested target branch", async (t) => {
  const cwd = await mkdtemp(path.join(os.tmpdir(), "pi-desktop-git-merge-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await git(cwd, "init", "--initial-branch=main");
  await git(cwd, "config", "user.email", "test@example.com");
  await git(cwd, "config", "user.name", "Test User");
  await writeFile(path.join(cwd, "base.txt"), "base\n");
  await git(cwd, "add", "base.txt");
  await git(cwd, "commit", "-m", "base");
  await git(cwd, "checkout", "-b", "source");
  await writeFile(path.join(cwd, "source.txt"), "source\n");
  await git(cwd, "add", "source.txt");
  await git(cwd, "commit", "-m", "source");
  await git(cwd, "checkout", "main");

  const { runGitAction } = await loadSubject();
  const summary = await runGitAction(cwd, "merge_branch", { branch: "source", targetBranch: "main" });

  await git(cwd, "rev-parse", "--verify", "main^{tree}:source.txt");
  assert.equal((await git(cwd, "branch", "--show-current")).stdout.trim(), "main");
  assert.deepEqual(summary.branches, ["main", "source"]);
});

test("reports local commits as ahead and upstream commits as behind", async (t) => {
  const cwd = await mkdtemp(path.join(os.tmpdir(), "pi-desktop-git-ahead-behind-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const remote = path.join(cwd, "remote.git");
  await git(cwd, "init", "--bare", remote);
  await git(cwd, "init", "--initial-branch=main");
  await git(cwd, "config", "user.email", "test@example.com");
  await git(cwd, "config", "user.name", "Test User");
  await writeFile(path.join(cwd, "base.txt"), "base\n");
  await git(cwd, "add", "base.txt");
  await git(cwd, "commit", "-m", "base");
  await git(cwd, "remote", "add", "origin", remote);
  await git(cwd, "push", "-u", "origin", "main");

  await writeFile(path.join(cwd, "local.txt"), "local 1\n");
  await git(cwd, "add", "local.txt");
  await git(cwd, "commit", "-m", "local 1");
  await writeFile(path.join(cwd, "local.txt"), "local 2\n");
  await git(cwd, "commit", "-am", "local 2");

  const { getGitSummary } = await loadSubject();
  const summary = await getGitSummary(cwd);
  assert.equal(summary.ahead, 2);
  assert.equal(summary.behind, 0);
});

test("pushes and deletes a remote branch through the credential-aware path", async (t) => {
  // 分支级远端操作现在和 fetch/pull/push 一样先查该远端的凭据再决定 askpass；
  // 没有可用凭据时必须退回普通 git，本地/文件远端仍然照常工作。
  const cwd = await mkdtemp(path.join(os.tmpdir(), "pi-desktop-git-branch-remote-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const remote = path.join(cwd, "remote.git");
  await git(cwd, "init", "--bare", remote);
  await git(cwd, "init", "--initial-branch=main");
  await git(cwd, "config", "user.email", "test@example.com");
  await git(cwd, "config", "user.name", "Test User");
  await writeFile(path.join(cwd, "base.txt"), "base\n");
  await git(cwd, "add", "base.txt");
  await git(cwd, "commit", "-m", "base");
  await git(cwd, "remote", "add", "origin", remote);
  await git(cwd, "push", "-u", "origin", "main");

  await git(cwd, "checkout", "-b", "feature");
  await writeFile(path.join(cwd, "feature.txt"), "one\n");
  await git(cwd, "add", "feature.txt");
  await git(cwd, "commit", "-m", "feature one");
  await git(cwd, "push", "-u", "origin", "feature");
  await writeFile(path.join(cwd, "feature.txt"), "two\n");
  await git(cwd, "commit", "-am", "feature two");

  const { runGitAction } = await loadSubject();
  await runGitAction(cwd, "push_branch", { branch: "feature" });
  const pushed = (await git(remote, "rev-parse", "feature")).stdout.trim();
  const local = (await git(cwd, "rev-parse", "feature")).stdout.trim();
  assert.equal(pushed, local);

  await runGitAction(cwd, "delete_remote_branch", { branch: "origin/feature" });
  const branches = (await git(remote, "branch", "--list", "feature")).stdout.trim();
  assert.equal(branches, "");
  const trackingRefs = (await git(cwd, "for-each-ref", "--format=%(refname:short)", "refs/remotes/origin")).stdout.trim().split("\n");
  assert.ok(!trackingRefs.includes("origin/feature"));
});

test("updates the origin remote URL", async (t) => {
  const cwd = await mkdtemp(path.join(os.tmpdir(), "pi-desktop-git-remote-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await git(cwd, "init", "--initial-branch=main");
  await git(cwd, "remote", "add", "origin", "https://example.com/old.git");

  const { runGitAction } = await loadSubject();
  const summary = await runGitAction(cwd, "set_remote_url", { remoteUrl: "https://example.com/new.git" });

  assert.equal((await git(cwd, "remote", "get-url", "origin")).stdout.trim(), "https://example.com/new.git");
  assert.equal(summary.remote, "https://example.com/new.git");
});

test("surfaces the saved username on an HTTPS remote without leaking secrets", () => {
  assert.match(source, /savedCredentialUsername: string \| null/);
  assert.match(source, /loadGitCredential\(remote\)/);
  assert.match(source, /username \?\? null/);
  // The GitSummary must never carry a secret field back to the browser.
  const summaryShape = source.match(/export interface GitSummary \{[\s\S]*?\n\}/)?.[0] ?? "";
  assert.ok(summaryShape);
  assert.doesNotMatch(summaryShape, /secret/i);
});
