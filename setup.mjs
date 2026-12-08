// One-time setup + deploy to Cloudflare (free plan is enough).
// Usage: npm run setup      (safe to re-run; later deploys can use `npm run deploy`)
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";

const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  console.error(`✖ Node.js ${process.versions.node} is too old. Install Node.js 22.13+ (or 24 LTS) from https://nodejs.org, then delete the node_modules folder and run npm install again.`);
  process.exit(1);
}

const PLACEHOLDER = "00000000-0000-4000-8000-000000000000";
// Forking? Replace the database_id in wrangler.jsonc with this placeholder so setup creates your own database.
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

function run(cmd, { capture = false, input } = {}) {
  const r = spawnSync(cmd, {
    shell: true,
    encoding: "utf8",
    input,
    stdio: capture || input !== undefined ? ["pipe", "pipe", "pipe"] : "inherit",
  });
  return { ok: r.status === 0, out: (r.stdout || "") + (r.stderr || "") };
}
const step = (s) => console.log(`\n\x1b[1m▶ ${s}\x1b[0m`);
const fail = (s) => { console.error(`\n✖ ${s}`); process.exit(1); };

step("Checking your Cloudflare login");
if (/not authenticated|You are not logged in/i.test(run("npx wrangler whoami", { capture: true }).out)) {
  console.log("A browser window will open. Sign in to Cloudflare (or create a free account) and click Allow.");
  if (!run("npx wrangler login").ok) fail("Cloudflare login failed.");
}

step("Creating the database (grounded-db)");
let config = readFileSync("wrangler.jsonc", "utf8");
if (config.includes(PLACEHOLDER)) {
  // Find the real database ID in wrangler's output (never the placeholder, which wrangler may echo back).
  const findId = (out) => (out.match(new RegExp(UUID.source, "gi")) || []).find((u) => u !== PLACEHOLDER);
  const created = run("npx wrangler d1 create grounded-db --update-config=false", { capture: true });
  let id = findId(created.out);
  if (!id) {
    // Already exists (e.g. a previous run) — look it up.
    const list = run("npx wrangler d1 list --json", { capture: true }).out;
    try {
      id = JSON.parse(list.slice(list.indexOf("["))).find((d) => d.name === "grounded-db")?.uuid;
    } catch {
      id = undefined;
    }
  }
  if (!id) {
    console.error(created.out);
    fail("Could not create or find the D1 database (wrangler output above).");
  }
  config = config.replace(PLACEHOLDER, id);
  writeFileSync("wrangler.jsonc", config);
  console.log(`Database ready: ${id} (saved to wrangler.jsonc — commit this change).`);
} else console.log("Already configured.");

step("Building and deploying");
// Fully interactive, so wrangler can ask you to pick a workers.dev subdomain on first deploy.
const deploy = spawnSync("npm run deploy", { shell: true, stdio: "inherit" });
if (deploy.status !== 0) fail("Deploy failed (see above).");
const url = null; // printed by wrangler above

step("Setting the admin token");
const secrets = run("npx wrangler secret list", { capture: true }).out;
if (secrets.includes("ADMIN_TOKEN")) console.log("ADMIN_TOKEN already set (keep using your existing one).");
else {
  const token = randomBytes(24).toString("base64url");
  if (!run("npx wrangler secret put ADMIN_TOKEN", { input: token + "\n" }).ok) fail("Could not set ADMIN_TOKEN.");
  console.log(`\nYour admin token (shown once — save it in a password manager):\n\n    ${token}\n`);
}

console.log(`\n✔ Live${url ? ` at ${url}` : ""}`);
console.log(`  Public chat:  ${url ?? "<your-worker-url>"}/`);
console.log(`  Admin:        ${url ?? "<your-worker-url>"}/admin  → add your knowledge here first.\n`);
