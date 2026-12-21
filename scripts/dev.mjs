import { spawn } from "node:child_process";

const isWin = process.platform === "win32";
const npmCmd = isWin ? "npm.cmd" : "npm";

function start(name, args, color) {
  const child = spawn(npmCmd, args, {
    stdio: "inherit",
    shell: isWin,
  });
  child.on("exit", (code) => {
    if (code !== 0 && code !== null) {
      console.error(`[${name}] exited with code ${code}`);
    }
  });
  console.log(`${color}Started ${name}\x1b[0m`);
  return child;
}

const api = start("api", ["run", "dev", "--workspace=@panquiz/api"], "\x1b[36m");
const web = start("web", ["run", "dev", "--workspace=@panquiz/web"], "\x1b[35m");

function shutdown() {
  api.kill("SIGINT");
  web.kill("SIGINT");
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
