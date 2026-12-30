import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { Md } from '../../components/md';
import { Md as ClientMd, MdStream } from '../../client';

describe('MdImage Component', () => {
  test('renders image with src and alt', () => {
    const content = '![Test image](https://example.com/image.jpg)';
    render(<Md content={content} />);
    const img = screen.getByAltText('Test image');
    expect(img).toBeInTheDocument();
    expect(img).toHaveAttribute('src', 'https://example.com/image.jpg');
    
    // VaneUI Img component doesn't add inline styles, check attributes instead
    expect(img.tagName).toBe('IMG');
    expect(img).toHaveAttribute('alt', 'Test image');
  });

  test('renders image with title', () => {
    const content = '![Test](test.jpg "Image title")';
    render(<Md content={content} />);
    const img = screen.getByAltText('Test');
    expect(img).toHaveAttribute('title', 'Image title');
    expect(img).toHaveAttribute('src', 'test.jpg');
  });

  test('renders image with empty alt', () => {
    const content = '![](test.jpg)';
    const { container } = render(<Md content={content} />);
    const img = container.querySelector('img');
    expect(img).toBeInTheDocument();
    expect(img).toHaveAttribute('alt', '');
    expect(img).toHaveAttribute('src', 'test.jpg');
  });
});

// The installed @vaneui/ui resets an image to `display: block`, so a class has to put it on the line.
const uiCss = fs.readFileSync(path.resolve(__dirname, '../../../node_modules/@vaneui/ui/dist/ui.css'), 'utf8');

const displayOf = (image: Element): string => {
  const classes = [...image.classList].map((name) => new RegExp(`\\.${name.replace(/[^\w-]/g, '\\\\$&')}\\s*\\{\\s*display:\\s*([\\w-]+)`).exec(uiCss)?.[1]);
  return (image as HTMLElement).style.display || classes.filter(Boolean).pop() || 'block';
};

describe('where an image stands on the page', () => {
  afterEach(() => jest.restoreAllMocks());

  test('the installed stylesheet sets an image to a block, and has a class for the line', () => {
    expect(uiCss).toMatch(/img[^{}]*\{[^}]*display:\s*block/);
    expect(uiCss).toMatch(/\.inline-block\s*\{\s*display:\s*inline-block/);
  });

  const IN_A_LINE: Array<[name: string, content: string, images: number]> = [
    ['inside a sentence', 'Press ![icon](i.svg) to start.', 1],
    ['at the start of a sentence', '![icon](i.svg) starts it.', 1],
    ['at the end of a sentence', 'Press ![icon](i.svg)', 1],
    ['on the next line of a paragraph', 'Press\n![icon](i.svg)', 1],
    ['in bold text of a sentence', 'Press **![icon](i.svg)** to start.', 1],
    ['two badges', '![build](a.svg) ![npm](b.svg)', 2],
    ['two badges on two lines', '![build](a.svg)\n![npm](b.svg)', 2],
    ['two linked badges', '[![build](a.svg)](/a) [![npm](b.svg)](/b)', 2],
    ['a linked image in a sentence', 'See [![build](a.svg)](/a) here.', 1],
    ['in a list item with text', '- Press ![icon](i.svg)\n- b', 1],
    ['in a heading with text', '## Press ![icon](i.svg)', 1],
    ['in a table cell with text', '| a |\n|---|\n| Press ![icon](i.svg) |', 1],
    ['in a quote with text', '> Press ![icon](i.svg)', 1],
  ];

  test.each(IN_A_LINE)('%s, it stays on the line', (_name, content, images) => {
    for (const Component of [Md, ClientMd, MdStream]) {
      const { container, unmount } = render(<Component content={content} />);
      const shown = [...container.querySelectorAll('img')];
      expect(shown).toHaveLength(images);
      for (const image of shown) expect(displayOf(image)).toMatch(/^inline/);
      unmount();
    }
    const host = document.createElement('div');
    host.innerHTML = renderToStaticMarkup(<Md content={content} />);
    for (const image of host.querySelectorAll('img')) expect(displayOf(image)).toMatch(/^inline/);
  });

  test.each([
    ['in its paragraph', '![photo](p.jpg)'],
    ['between two paragraphs', 'a\n\n![photo](p.jpg "Title")\n\nb'],
    ['with an annotation', '![photo](p.jpg) {% #photo %}'],
    ['in a list item of its own paragraph', '- a\n\n  ![photo](p.jpg)'],
    ['in a quote', '> ![photo](p.jpg)'],
  ])('alone %s, it is a block, as before', (_name, content) => {
    for (const Component of [Md, ClientMd, MdStream]) {
      const { container, unmount } = render(<Component content={content} />);
      expect(displayOf(container.querySelector('img')!)).toBe('block');
      unmount();
    }
  });

  test('a display set in the renderer theme wins on the line and alone', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const inLine = render(<Md content="Press ![icon](i.svg)" rendererTheme={{ mdImage: { block: true } }} />).container;
    expect(displayOf(inLine.querySelector('img')!)).toBe('block');
    const alone = render(<Md content="![icon](i.svg)" rendererTheme={{ mdImage: { inlineBlock: true } }} />).container;
    expect(displayOf(alone.querySelector('img')!)).toBe('inline-block');
    expect(warn).not.toHaveBeenCalled();
  });

  test('text that joins the image while it streams does not mount it again', () => {
    const { container, rerender } = render(<MdStream content="![icon](i.svg)" />);
    const image = container.querySelector('img');
    rerender(<MdStream content="![icon](i.svg) starts it." />);
    expect(container.querySelector('img')).toBe(image);
    expect(displayOf(image!)).toMatch(/^inline/);
  });

  test('where it stands never reaches the page as an attribute', () => {
    const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
    const attributes = (content: string) =>
      render(<Md content={content} />).container.querySelector('img')!.getAttributeNames().filter((name) => !name.startsWith('data-') && name !== 'class');
    expect(attributes('Press ![icon](i.svg)').sort()).toEqual(['alt', 'src']);
    expect(attributes('![icon](i.svg)').sort()).toEqual(['alt', 'src']);
    expect(errors).not.toHaveBeenCalled();
  });
});
