// Local development without a Cloudflare login: no Workers AI; uses a fake model that quotes the top excerpt.
// Put FAKE_AI=1 and ADMIN_TOKEN=... in .dev.vars (see .dev.vars.example).
process.env.GROUNDED_OFFLINE = "1";
process.argv = [process.execPath, "vinext", "dev", "--port", "5173"];
await import("./node_modules/vinext/dist/cli.js");
