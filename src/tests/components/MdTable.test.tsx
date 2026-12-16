import React from 'react';
import { render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import '@testing-library/jest-dom';
import { Md } from '../../components/md';
import { MdStream } from '../../client';

const content = '| Header 1 | Header 2 |\n|----------|----------|\n| Cell 1   | Cell 2   |';

describe('MdTable Component', () => {
  test('renders the VaneUI Table inside an overflow-x scroll wrapper', () => {
    render(<Md content={content} />);

    const table = screen.getByRole('table');
    expect(table).toBeInTheDocument();
    expect(screen.getByText('Header 1')).toBeInTheDocument();
    expect(screen.getByText('Header 2')).toBeInTheDocument();
    expect(screen.getByText('Cell 1')).toBeInTheDocument();
    expect(screen.getByText('Cell 2')).toBeInTheDocument();

    // Renders the VaneUI Table (border-collapse, full width) — not a Card wrapper.
    expect(table).toHaveClass('vane-table', 'border-collapse', 'w-full');

    // Wrapped in an overflow-x-auto scroll container with a vertical margin.
    const wrapper = table.parentElement;
    expect(wrapper).toHaveClass('overflow-x-auto', 'my-4');
  });

  // A table wider than a phone screen scrolls inside the wrapper; without a tab stop a keyboard
  // user could not reach the box to scroll it, and only a pointer showed the cut-off columns.
  test('the scroll wrapper is a named region the keyboard can focus', () => {
    render(<Md content={content} />);

    const region = screen.getByRole('region', { name: 'Table' });
    expect(region).toBe(screen.getByRole('table').parentElement);
    expect(region).toHaveClass('overflow-x-auto');
    expect(region).toHaveAttribute('tabindex', '0');
    region.focus();
    expect(region).toHaveFocus();
  });

  test('the server markup and MdStream carry the same wrapper', () => {
    const html = renderToStaticMarkup(<Md content={content} />);
    expect(html).toMatch(/<div [^>]*role="region"[^>]*>\s*<table/);
    expect(html).toContain('aria-label="Table"');
    expect(html).toContain('tabindex="0"');

    render(<MdStream content={content} />);
    expect(screen.getByRole('region', { name: 'Table' })).toHaveAttribute('tabindex', '0');
  });
});
