/** @jest-environment node */
import fs from 'node:fs';
import path from 'node:path';

const read = (file: string): string => fs.readFileSync(path.resolve(__dirname, '../..', file), 'utf8');

const manifest = JSON.parse(read('package.json')) as {
  exports: Record<string, unknown>;
  peerDependencies: Record<string, string>;
};
const exportsMap = manifest.exports;

describe('package exports map', () => {
  // TypeScript 6 needs the declaration, and Tailwind resolves the import through `default`.
  it('gives the stylesheet entry a declaration and a default target', () => {
    const css = './dist/styles/index.css';
    expect(exportsMap['./styles']).toEqual({
      import: { types: './dist/styles/index.d.mts', default: css },
      require: { types: './dist/styles/index.d.cts', default: css },
      default: css,
    });
  });

  it('has no other stylesheet entry', () => {
    const cssEntries = Object.keys(exportsMap).filter((subpath) => JSON.stringify(exportsMap[subpath]).includes('.css"'));
    expect(cssEntries).toEqual(['./styles']);
  });
});

describe('the supported versions of @vaneui/charts', () => {
  const range = manifest.peerDependencies['@vaneui/charts'];
  /** The minor versions the range admits. Before 1.0 a caret admits the patches of one minor. */
  const minors = range.split(' || ').map((part) => {
    const minor = /^\^0\.(\d+)\.0$/.exec(part)?.[1];
    if (minor === undefined) throw new Error(`Not a caret range of one minor: ${JSON.stringify(part)}`);
    return Number(minor);
  });

  it('starts at 0.3: in 0.2 a ScatterChart whose axes are maps throws, which stops the whole page', () => {
    expect(minors[0]).toBe(3);
    // 0.2 may not come back between two others, and no version may be missing.
    expect(minors).toEqual(minors.map((_, index) => 3 + index));
  });

  it('goes up to the version the tests run on', () => {
    const { version } = JSON.parse(read('node_modules/@vaneui/charts/package.json')) as { version: string };
    expect(version).toMatch(new RegExp(`^0\\.${minors[minors.length - 1]}\\.`));
  });

  it('is what the README says', () => {
    const sentences = read('README.md').split(/\n|\. /).filter((sentence) => sentence.includes('@vaneui/charts'));
    const ranges = sentences.flatMap((sentence) => sentence.match(/\b\d+\.\d+ to \d+\.\d+\b/g) ?? []);
    expect(ranges).toEqual([`0.${minors[0]} to 0.${minors[minors.length - 1]}`]);
  });

  it('is the same in the lock file, or a clean install fails', () => {
    const lock = JSON.parse(read('package-lock.json')) as { packages: Record<string, { peerDependencies?: Record<string, string> }> };
    expect(lock.packages[''].peerDependencies).toEqual(manifest.peerDependencies);
  });
});
