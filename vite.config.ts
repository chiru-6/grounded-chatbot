import vinext from "vinext";
import { defineConfig } from "vite";
import { cloudflare } from "@cloudflare/vite-plugin";

export default defineConfig({
  plugins: [
    vinext(),
    cloudflare({
      viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
      inspectorPort: false,
      // Workers AI only runs on Cloudflare. Set GROUNDED_OFFLINE=1 to develop without a Cloudflare login.
      remoteBindings: process.env.GROUNDED_OFFLINE !== "1",
    }),
  ],
});
