import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('check-comments.mjs', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'check-comments-'));
after(() => rmSync(dir, { recursive: true }));

/**
 * @param {string} name
 * @param {string} text
 */
function check(name, text) {
  const file = join(dir, name);
  writeFileSync(file, text);
  const { status, stderr } = spawnSync(process.execPath, [script, file], { encoding: 'utf8' });
  return { status, stderr: stderr.replaceAll(file, name) };
}

const full = 'x'.repeat(120);

/** @type {Array<[name: string, file: string, text: string]>} */
const allowed = [
  ['a line of 120 characters', 'a.ts', `// ${full}\nconst a = 1;`],
  ['a JSDoc of one line', 'a.ts', `/** ${full} */\nconst a = 1;`],
  ['a JSDoc whose one line has its own markers', 'a.ts', '/**\n * One line.\n */\nconst a = 1;'],
  ['one line for the text and one for each tag', 'a.js', `/**\n * One line.\n * @param {string} a\n * @returns {string} ${full.slice(9)}\n */\nfunction f(a) { return a; }`],
  ['a long type in a JSDoc tag', 'a.js', `/**\n * @typedef {{\n *   a: string,\n *   b: { c: '${full}' },\n * }} Name\n */\nconst a = 1;`],
  ['two comments with code or an empty line between them', 'a.ts', '// One.\nconst a = 1; // Two.\n// Three.\n\n// Four.'],
  ['a comment under a directive', 'a.ts', '// @ts-expect-error -- One.\n// eslint-disable-next-line no-console\n// Two.\nf(1);'],
  ['a long directive', 'a.ts', `// eslint-disable-next-line no-console -- ${full}\nf(1);`],
  ['text that only looks like a comment', 'a.tsx', `const a = \`\n// one\n// two\n\`;\nconst b = /\\/\\*/;\nconst c = <p>\n// one\n// two\n</p>;`],
  ['one line in CSS, YAML and HTML', 'a.css', `/* ${full} */\na { color: red; }`],
  ['a shell line under a YAML comment', 'a.yml', 'run: |\n  # One.\n  echo "# two"\n'],
];

for (const [name, file, text] of allowed) {
  test(`allows ${name}`, () => assert.deepEqual(check(file, text), { status: 0, stderr: '' }));
}

/** @type {Array<[name: string, file: string, text: string, line: number]>} */
const refused = [
  ['a line of 121 characters', 'a.ts', `// ${full}x\nconst a = 1;`, 1],
  ['two line comments under each other', 'a.ts', 'const a = 1;\n// One.\n// Two.', 2],
  ['a block of two lines', 'a.ts', '/* One.\n   Two. */\nconst a = 1;', 1],
  ['a JSDoc of two lines', 'a.ts', '\n/**\n * One.\n * Two.\n */\nconst a = 1;', 2],
  ['a JSDoc tag of two lines', 'a.js', '/**\n * @param {string} a One.\n *   Two.\n */\nfunction f(a) {}', 1],
  ['a comment after code on its line', 'a.ts', `const a = 1; // ${full}x`, 1],
  ['a comment in JSX', 'a.tsx', 'const a = (\n  <p>\n    {/* One.\n        Two. */}\n  </p>\n);', 3],
  ['a directive with a text under it', 'a.ts', '/**\n * @jest-environment node\n *\n * One.\n */\nf();', 1],
  ['a comment at the end of a file', 'a.mjs', 'f();\n// One.\n// Two.\n', 2],
  ['two lines in CSS', 'a.css', 'a {\n  /* One.\n     Two. */\n}', 2],
  ['two lines in YAML', 'a.yml', 'a: 1\n# One.\n# Two.\nb: 2\n', 2],
  ['two lines in HTML', 'a.html', '<p>a</p>\n<!-- One.\nTwo. -->\n', 2],
];

for (const [name, file, text, line] of refused) {
  test(`refuses ${name}`, () => {
    const { status, stderr } = check(file, text);
    assert.equal(status, 1);
    assert.ok(stderr.startsWith(`${file}:${line}  `), stderr);
    assert.match(stderr, /1 long comment\(s\)/);
  });
}
