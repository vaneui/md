/** @jest-environment node */
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import ts from 'typescript';

// What each entry of package.json `exports` offers is the package's public API: once a version is
// on npm, taking a name away again is a breaking change. So every name an entry exports is listed
// here, and a new one is added on purpose, with its line in the README's Exports and an entry in
// the CHANGELOG. Helpers that only the package itself uses (`specError`, which MdStream asks
// whether a streaming fence renders, and the fence check of the chart entries) live in modules no
// entry re-exports, and the build ships no declaration file for them.

const root = path.resolve(__dirname, '../..');
const dist = path.join(root, 'dist');

interface Conditions {
  types: string;
  default: string;
}
const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as {
  types: string;
  exports: Record<string, { import: Conditions; require: Conditions; default?: string }>;
};

/** The JavaScript entries: every subpath but the stylesheet. */
const jsEntries = Object.entries(packageJson.exports).filter(([, target]) => /\.(?:esm\.js|cjs)$/.test(target.import.default));

/** The names every entry exports, types included: what 1.6.1 shipped, and what 1.7.0 ships. */
const PUBLIC_API: Record<string, string[]> = {
  '.': [
    'ComponentRegistry', 'ComponentSpec', 'FrontmatterParser', 'HeadingAnchorsOptions', 'HighlightFn', 'Md',
    'MdBlockquote', 'MdBuilder', 'MdCode', 'MdComponent', 'MdComponents', 'MdConfig', 'MdDocument', 'MdEm', 'MdError',
    'MdErrorInline', 'MdFence', 'MdHardbreak', 'MdHeading', 'MdHr', 'MdImage', 'MdInline', 'MdItem', 'MdLink', 'MdList',
    'MdNodeConfig', 'MdNodesConfig', 'MdParagraph', 'MdPartial', 'MdPreset', 'MdProps', 'MdRenderContext',
    'MdRendererProps', 'MdRendererTheme', 'MdS', 'MdSoftbreak', 'MdStrong', 'MdTable', 'MdTbody', 'MdTd', 'MdText',
    'MdTh', 'MdThead', 'MdTr', 'MdTransform', 'SanitizePolicy', 'collapseShorthand', 'composeTransforms', 'createMd',
    'defaultComponents', 'defaultNodesConfig', 'defaultRendererTheme', 'defaultTagsConfig', 'expandShorthand',
    'headingAnchors', 'mergePresets', 'mergeRendererTheme', 'renderSpec', 'rewriteLinks', 'splitBlocks',
    'strictSanitizePolicy', 'untrustedPreset', 'visit',
  ],
  './client': [
    'HighlightContext', 'Md', 'MdStream', 'ParserContext', 'RegistryContext', 'RendererThemeContext', 'SanitizeContext',
    'createMd', 'useMdStream',
  ],
  './yaml': ['parseYamlFrontmatter'],
  './registry': ['defaultRegistry'],
  './charts': ['chartFenceProps', 'chartsRegistry'],
  './spec': [
    'ComponentRegistry', 'ComponentSpec', 'RenderSpecOptions', 'collapseShorthand', 'expandShorthand', 'renderSpec',
    'sanitizeSpecProps',
  ],
  './include': [
    'IncludeError', 'IncludeErrorCode', 'ResolveIncludesAsyncOptions', 'ResolveIncludesOptions', 'resolveIncludes',
    'resolveIncludesAsync',
  ],
  './shiki': ['ShikiHighlighterOptions', 'shikiHighlighter', 'shikiPreset'],
  './prism': ['PrismHighlighterOptions', 'prismHighlighter', 'prismPreset'],
};

/** Names of the package's own plumbing, which no entry may export. */
const INTERNAL = ['specError', 'fenceCheckOf', 'FENCE_CHECK', 'FenceCheck'];

/** The source file rollup builds each output from, read from rollup.config.mjs itself. */
function rollupInputs(): Map<string, string> {
  const script = `
    import path from 'node:path';
    import { pathToFileURL } from 'node:url';
    const configs = [(await import(pathToFileURL(process.env.ROLLUP_CONFIG).href)).default].flat();
    const outputs = [];
    for (const config of configs) {
      const inputs = typeof config.input === 'string'
        ? { [path.parse(config.input).name]: config.input }
        : Array.isArray(config.input)
          ? Object.fromEntries(config.input.map((input) => [path.parse(input).name, input]))
          : config.input;
      for (const output of [config.output].flat()) {
        if (output.file) {
          outputs.push([output.file, Object.values(inputs)[0]]);
          continue;
        }
        for (const [name, input] of Object.entries(inputs)) {
          const pattern = typeof output.entryFileNames === 'string' ? output.entryFileNames : '[name].js';
          outputs.push([path.join(output.dir, pattern.replace('[name]', name)), input]);
        }
      }
    }
    console.log(JSON.stringify(outputs));
  `;
  const stdout = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: root,
    env: { ...process.env, ROLLUP_CONFIG: path.join(root, 'rollup.config.mjs') },
    encoding: 'utf8',
  });
  const outputs = JSON.parse(stdout) as Array<[string, string]>;
  return new Map(outputs.map(([file, input]) => [path.resolve(root, file), path.resolve(root, input)]));
}

/** The names a module exports, types included, as TypeScript sees them. */
function exportedNames(files: string[]): Map<string, string[]> {
  const config = ts.readConfigFile(path.join(root, 'tsconfig.json'), ts.sys.readFile);
  const { options } = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
  const program = ts.createProgram(files, { ...options, noEmit: true });
  const checker = program.getTypeChecker();
  return new Map(
    files.map((file) => {
      const source = program.getSourceFile(file);
      const symbol = source && checker.getSymbolAtLocation(source);
      const names = symbol ? checker.getExportsOfModule(symbol).map((s) => s.getName()) : [];
      return [file, names.sort()];
    }),
  );
}

describe('the public entries of package.json', () => {
  let sourceOf: Map<string, string>;
  let namesOf: Map<string, string[]>;
  const entrySource = (subpath: string) => sourceOf.get(path.resolve(root, packageJson.exports[subpath].import.default));
  const entryNames = (subpath: string) => namesOf.get(entrySource(subpath) ?? '') ?? [];

  beforeAll(() => {
    sourceOf = rollupInputs();
    namesOf = exportedNames([...new Set(jsEntries.map(([subpath]) => entrySource(subpath)).filter((f): f is string => !!f))]);
  }, 60_000);

  test('every JavaScript entry is built from one source file, for import and for require alike', () => {
    for (const [subpath, target] of jsEntries) {
      const fromImport = sourceOf.get(path.resolve(root, target.import.default));
      const fromRequire = sourceOf.get(path.resolve(root, target.require.default));
      expect([subpath, fromImport && fs.existsSync(fromImport)]).toEqual([subpath, true]);
      expect([subpath, fromRequire]).toEqual([subpath, fromImport]);
    }
  });

  test('the list below covers every JavaScript entry, and only those', () => {
    expect(jsEntries.map(([subpath]) => subpath).sort()).toEqual(Object.keys(PUBLIC_API).sort());
  });

  test('no entry exports the package\'s own plumbing (specError, the fence check)', () => {
    const leaks = jsEntries.flatMap(([subpath]) => entryNames(subpath).filter((name) => INTERNAL.includes(name)).map((name) => `${subpath}: ${name}`));
    expect(leaks).toEqual([]);
  });

  test.each(Object.keys(PUBLIC_API))('%s exports exactly the names of its public API', (subpath) => {
    expect(entryNames(subpath)).toEqual([...PUBLIC_API[subpath]].sort());
  });
});

// `dist` exists only after `npm run build` (the publish workflows build before they test). A
// build older than the sources would answer for other code, so these checks wait for a new one.
const builtFiles = (dir: string): string[] =>
  fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, String(f))).filter((f) => fs.statSync(f).isFile()) : [];
const sourceFiles = [
  ...builtFiles(path.join(root, 'src')).filter((f) => !f.startsWith(path.join(root, 'src', 'tests') + path.sep)),
  ...builtFiles(path.join(root, 'scripts')),
  ...['rollup.config.mjs', 'package.json', 'tsconfig.json'].map((f) => path.join(root, f)),
];
const distFiles = builtFiles(dist);
const mtime = (file: string) => fs.statSync(file).mtimeMs;
const buildIsCurrent =
  fs.existsSync(path.join(dist, 'index.d.ts')) &&
  Math.max(...sourceFiles.map(mtime)) <= Math.min(...distFiles.map(mtime));
const withBuild = buildIsCurrent ? test : test.skip;

const DECLARATION = /\.d\.(?:ts|mts|cts)$/;
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(\s*)(["'])(\.\.?(?:\/[^"']+)?)\1/g;

/** The declaration files a declaration file loads, in its own flavour (`.d.mts` loads `.d.mts`). */
function declarationImports(file: string): string[] {
  const flavour = DECLARATION.exec(file)![0];
  const found: string[] = [];
  for (const match of fs.readFileSync(file, 'utf8').matchAll(SPECIFIER)) {
    const base = path.resolve(path.dirname(file), match[2]).replace(/\.(?:mjs|cjs|js)$/, '');
    const target = [`${base}${flavour}`, path.join(base, `index${flavour}`)].find((candidate) => fs.existsSync(candidate));
    if (target) found.push(target);
  }
  return found;
}

describe('the built package (after npm run build)', () => {
  withBuild('ships a declaration file only where the declaration of a public entry reaches it', () => {
    // The entries' `.d.mts` and `.d.cts`, and the `.d.ts` each of them is written from (kept for
    // the top-level `types` field and for resolvers that read plain `.d.ts`).
    const roots = [
      packageJson.types,
      ...Object.values(packageJson.exports).flatMap((target) => [target.import.types, target.require.types]),
    ].flatMap((file) => [file, file.replace(DECLARATION, '.d.ts')]).map((file) => path.resolve(root, file));
    const reached = new Set<string>();
    const visit = (file: string) => {
      if (reached.has(file)) return;
      reached.add(file);
      declarationImports(file).forEach(visit);
    };
    roots.filter((file) => fs.existsSync(file)).forEach(visit);
    // `fenceCheck.d.ts` declared the fence check that only the package itself uses, and
    // `tags.d.ts` and `tokenizer.d.ts` the parser's internals: no public declaration imports
    // them, so they only widened what the package seems to offer.
    const unreached = distFiles.filter((file) => DECLARATION.test(file) && !reached.has(file));
    expect(unreached.map((file) => path.relative(dist, file).replace(/\\/g, '/')).sort()).toEqual([]);
  });

  withBuild('the declarations of each entry, for import and for require, export exactly the names of its public API', () => {
    const targets = jsEntries.flatMap(([subpath, target]) =>
      [target.import.types, target.require.types].map((file) => [subpath, path.resolve(root, file)] as const),
    );
    const program = ts.createProgram(
      targets.map(([, file]) => file),
      { noEmit: true, skipLibCheck: true, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, jsx: ts.JsxEmit.ReactJSX },
    );
    const checker = program.getTypeChecker();
    const differences = targets.flatMap(([subpath, file]) => {
      const source = program.getSourceFile(file);
      const symbol = source && checker.getSymbolAtLocation(source);
      const names = symbol ? checker.getExportsOfModule(symbol).map((s) => s.getName()).sort() : [];
      const expected = [...PUBLIC_API[subpath]].sort();
      const name = path.relative(dist, file);
      return [
        ...names.filter((n) => !expected.includes(n)).map((n) => `${name} declares ${n}`),
        ...expected.filter((n) => !names.includes(n)).map((n) => `${name} lacks ${n}`),
      ];
    });
    expect(differences).toEqual([]);
  }, 60_000);

  withBuild('each built entry exports at run time only names of its public API', () => {
    const files = jsEntries.map(([subpath, target]) => [subpath, path.resolve(root, target.require.default)]);
    const script = `
      const files = JSON.parse(process.env.ENTRIES);
      console.log(JSON.stringify(files.map(([subpath, file]) => [subpath, Object.keys(require(file))])));
    `;
    const stdout = execFileSync(process.execPath, ['-e', script], {
      cwd: root,
      env: { ...process.env, ENTRIES: JSON.stringify(files) },
      encoding: 'utf8',
    });
    const extra = (JSON.parse(stdout) as Array<[string, string[]]>).flatMap(([subpath, names]) =>
      names.filter((name) => !(PUBLIC_API[subpath] ?? []).includes(name)).map((name) => `${subpath}: ${name}`),
    );
    expect(extra).toEqual([]);
  }, 60_000);
});
