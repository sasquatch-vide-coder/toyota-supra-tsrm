import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL("../", import.meta.url));

// Classic inline scripts and embedded fonts also load from file:// without a web server.
const { outputFiles } = await build({
  absWorkingDir: root,
  entryPoints: ["offline/viewer.tsx"],
  outfile: "viewer.js",
  bundle: true,
  write: false,
  minify: true,
  format: "iife",
  target: ["es2022"],
  define: { "process.env.NODE_ENV": '"production"' },
  loader: { ".woff": "dataurl", ".woff2": "dataurl" },
  alias: {
    "next/link": "./offline/link.tsx",
    "next/navigation": "./offline/navigation.ts",
    "next/image": "./offline/image.tsx",
    tailwindcss: require.resolve("tailwindcss/preflight.css"),
  },
  plugins: [{
    name: "archive-photos",
    setup(api) {
      api.onResolve({ filter: /^\/workshop\// }, ({ path }) => ({
        path: "." + path, external: true,
      }));
    },
  }],
});

const template = readFileSync(new URL("../../scripts/templates/viewer_template.html", import.meta.url), "utf8");
const output = ext => outputFiles.find(file => file.path.endsWith(ext)).text;
process.stdout.write(template.replace("{{CSS}}", () => output(".css")).replace("{{JS}}", () => output(".js")));
