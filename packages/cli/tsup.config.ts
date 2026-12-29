import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  target: "node22",
  platform: "node",
  clean: true,
  sourcemap: true,
  dts: false,
  splitting: false,
  // Bundle internal workspace packages into the single published CLI package.
  noExternal: [/^@reroute\//],
  // Native addon & runtime deps stay external.
  external: [
    "better-sqlite3",
    "@huggingface/transformers",
    "@modelcontextprotocol/sdk",
    "@hono/node-server",
    "hono",
    "commander",
    "zod",
  ],
  banner: {
    js: "#!/usr/bin/env node",
  },
});
