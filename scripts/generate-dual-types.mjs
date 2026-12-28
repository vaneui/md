// Writes a `.d.mts` and a `.d.cts` next to every `.d.ts`, which would type the package as an ES module only.
import fs from "node:fs";
import path from "node:path";

const dist = path.resolve(import.meta.dirname, "..", "dist");

// Relative specifiers in `from "./x"` and `import("./x")`, bare "." and ".." included.
const SPECIFIER = /(\bfrom\s*|\bimport\s*\(\s*)(["'])(\.\.?(?:\/[^"']+)?)\2/g;

function rewriteSpecifiers(code, fileDir, extension) {
  return code.replace(SPECIFIER, (match, prefix, quote, specifier) => {
    if (/\.[cm]?js$/.test(specifier)) return match;
    const target = path.resolve(fileDir, specifier);
    if (fs.existsSync(`${target}.d.ts`)) return `${prefix}${quote}${specifier}${extension}${quote}`;
    if (fs.existsSync(path.join(target, "index.d.ts"))) return `${prefix}${quote}${specifier}/index${extension}${quote}`;
    // A real import always resolves (tsc compiled it), so this is import-like text in a comment.
    return match;
  });
}

const declarations = fs
  .readdirSync(dist, { recursive: true })
  .map((file) => path.join(dist, String(file)))
  .filter((file) => file.endsWith(".d.ts"));

if (declarations.length === 0) {
  console.error("generate-dual-types: no .d.ts files in dist; build the bundles first");
  process.exit(1);
}

for (const file of declarations) {
  const source = fs.readFileSync(file, "utf8");
  const dir = path.dirname(file);
  fs.writeFileSync(file.replace(/\.d\.ts$/, ".d.mts"), rewriteSpecifiers(source, dir, ".mjs"));
  fs.writeFileSync(file.replace(/\.d\.ts$/, ".d.cts"), rewriteSpecifiers(source, dir, ".cjs"));
}

console.log(`generate-dual-types: ${declarations.length} .d.mts and ${declarations.length} .d.cts files`);

// TypeScript 6 rejects an import of a CSS file without types, so `./styles` gets an empty module.
const styles = path.join(dist, "styles");
fs.mkdirSync(styles, { recursive: true });
for (const extension of [".d.mts", ".d.cts"]) {
  fs.writeFileSync(path.join(styles, `index${extension}`), "export {};\n");
}
console.log("generate-dual-types: styles/index.d.mts and styles/index.d.cts");
