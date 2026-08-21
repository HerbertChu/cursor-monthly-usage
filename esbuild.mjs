import { build, context } from "esbuild";

const options = {
  entryPoints: ["src/extension.ts"],
  bundle: true,
  outfile: "dist/extension.js",
  external: ["vscode"],
  format: "cjs",
  platform: "node",
  target: "node20",
  sourcemap: process.argv.includes("--watch"),
  minify: true,
  loader: {
    ".wasm": "binary"
  },
  logLevel: "info"
};

if (process.argv.includes("--watch")) {
  const ctx = await context(options);
  await ctx.watch();
  console.log("Watching extension sources...");
} else {
  await build(options);
}
