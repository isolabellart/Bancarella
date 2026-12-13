// Run a snapshot of the current commit without reading a working-tree .env or shop.db.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, openSync, closeSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const [major, minor] = process.versions.node.split(".").map(Number);
if (major !== 24 || minor < 15) throw new Error("Usa Node 24.15 o successivo della serie 24.");
const root = fileURLToPath(new URL("../", import.meta.url));
const sha = execFileSync("git", ["rev-parse", "--verify", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
process.umask(0o077);
const work = mkdtempSync(join(tmpdir(), "bancarella-preview-"));
const env = { PATH: process.env.PATH, HOME: process.env.HOME, LANG: "en_US.UTF-8" };
const npmEnv = { ...env, npm_config_userconfig: "/dev/null", npm_config_registry: "https://registry.npmjs.org/" };
for (const key of ["HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "NODE_EXTRA_CA_CERTS"]) {
  if (process.env[key]) npmEnv[key] = process.env[key];
}
const run = (cmd, args, cwd, environment = env) =>
  execFileSync(cmd, args, { cwd, env: environment, stdio: "inherit" });

// Keep the parent alive for cleanup when Ctrl+C reaches the foreground group.
let stopped = false;
process.on("SIGINT", () => { stopped = true; });
try {
  console.log("Bancarella · anteprima del commit", sha);
  const archive = join(work, "snapshot.tar");
  const fd = openSync(archive, "wx");
  try {
    execFileSync("git", ["archive", "--format=tar", sha, "client", "server", "scripts"], {
      cwd: root, stdio: ["ignore", fd, "inherit"]
    });
  } finally { closeSync(fd); }
  run("tar", ["-xf", archive], work);
  for (const project of ["server", "client"]) {
    console.log("Installazione isolata:", project);
    run("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"], join(work, project), npmEnv);
  }
  run("npm", ["run", "build"], join(work, "client"), { ...npmEnv, VITE_PREVIEW_MODE: "true" });
  const result = spawnSync(process.execPath, ["preview-local.mjs"], {
    cwd: join(work, "server"), env: { ...env, BANCARELLA_PREVIEW_DIR: work }, stdio: "inherit"
  });
  if (result.error) throw result.error;
  process.exitCode = result.signal === "SIGINT" ? 0 : (result.status ?? 1);
} catch (error) {
  if (!stopped && error.signal !== "SIGINT") throw error;
} finally {
  rmSync(work, { recursive: true, force: true, maxRetries: 3 });
  console.log("Sessione terminata. Copia temporanea rimossa.");
}
