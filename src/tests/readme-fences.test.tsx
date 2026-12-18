import fs from 'fs';
import path from 'path';
import React from 'react';
import { render } from '@testing-library/react';
import { Md } from '../components/md';
import { defaultRegistry } from '../registry';
import { chartsRegistry } from '../charts';
import { parseYamlFrontmatter } from '../yaml';

// A reader copies the README's examples. Every Markdown example that holds a `vaneui` fence has
// to render its components, not an error card or the YAML as code, with the setup the README
// gives: the YAML parser and the default registry with the charts added.

const readme = fs.readFileSync(path.join(__dirname, '..', '..', 'README.md'), 'utf8');
const examples = Array.from(readme.matchAll(/^````(?:md|markdown)\n([\s\S]*?)^````$/gm), (match) => match[1])
  .filter((example) => /^(`{3,}|~{3,})vaneui\s*$/m.test(example));

let errors: jest.SpyInstance;
beforeEach(() => {
  errors = jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  expect(errors).not.toHaveBeenCalled();
  errors.mockRestore();
});

describe('vaneui fence examples in the README', () => {
  it('finds the examples', () => {
    // The shorthand, map, verbose, chart and donut examples at least.
    expect(examples.length).toBeGreaterThanOrEqual(5);
  });

  it.each(examples.map((example) => [example.split('\n').slice(1, 3).join(' / '), example]))(
    'renders %s',
    (_, example) => {
      const { container } = render(
        <Md content={example} parseFrontmatter={parseYamlFrontmatter} components={{ ...defaultRegistry, ...chartsRegistry }} />,
      );
      expect(container.querySelector('[data-appearance="danger"]')).toBeNull();
      expect(container.textContent).not.toMatch(/Error:|needs `/);
      // The fence became components, not a code block showing the YAML.
      expect(container.querySelector('pre')).toBeNull();
      expect(container.querySelector('.vaneui-md')?.children.length).toBeGreaterThan(0);
    },
  );
});
