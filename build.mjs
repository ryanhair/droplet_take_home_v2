// ---------------------------------------------------------------------------
// build.mjs — bundle the TypeScript module graph into dist/ with esbuild, and
// (optionally) serve it. Replaces the Bun dev server; needs only Node + esbuild.
//
//   node build.mjs           one-off production build (minified) -> dist/
//   node build.mjs --serve   build + serve on http://localhost:3000,
//                            rebuilding as files change
// ---------------------------------------------------------------------------
import esbuild from "esbuild";

const serve = process.argv.includes("--serve");
const PORT = 3000;

/** @type {import("esbuild").BuildOptions} */
const options = {
  entryPoints: ["intersection.ts"],
  bundle: true,
  format: "esm",
  target: "esnext",
  outfile: "dist/intersection.js",
  logLevel: "info",
};

if (serve) {
  const ctx = await esbuild.context({ ...options, sourcemap: true });
  await ctx.watch();
  // `fallback` serves intersection.html for "/" (there is no index.html) and any
  // unmatched route; the bundle is served from its dist/ output path.
  const { port } = await ctx.serve({
    servedir: ".",
    fallback: "intersection.html",
    port: PORT,
  });
  console.log(`\nServing http://localhost:${port}  (Ctrl-C to stop)`);
} else {
  await esbuild.build({ ...options, minify: true });
  console.log("Built dist/intersection.js");
}
