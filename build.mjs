import { build } from "esbuild";

await build({
  entryPoints: ["src/main.js"],
  bundle: true,
  minify: true,
  format: "iife",
  platform: "browser",
  target: ["safari15", "chrome100", "firefox100"],
  outfile: "app.js",
  legalComments: "none",
  logLevel: "info",
});
