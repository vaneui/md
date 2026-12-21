import React from 'react';
import { render } from '@testing-library/react';
import '@testing-library/jest-dom';
import { Md } from '../../components/md';
import { alignClass } from '../textAlign';

describe('MdText Component', () => {
  test('renders plain text content', () => {
    const content = 'Simple text content';
    const { container } = render(<Md content={content} />);
    expect(container).toHaveTextContent('Simple text content');
    const paragraph = container.querySelector('p');
    expect(paragraph).toBeInTheDocument();
    // VaneUI Text component classes for paragraphs
    expect(paragraph).toHaveClass('p-0', 'm-0', 'w-fit');
    // Text defaults to `inherit` appearance → font-size cascades from parent
    expect(paragraph).toHaveClass('text-(length:--fs)');
    expect(paragraph).toHaveClass('font-sans');
  });

  test('a paragraph starts at the reading-direction start, not at a physical left', () => {
    const start = alignClass('textStart');
    const left = alignClass('textLeft');
    expect(start).not.toBe(left);
    const { container } = render(<Md content="Simple text content" />);
    const paragraph = container.querySelector('p');
    expect(paragraph).toHaveClass(start);
    expect(paragraph).not.toHaveClass(left);
  });

  test('renders text with inline formatting', () => {
    const content = 'Text with **bold** and *italic* formatting';
    const { container } = render(<Md content={content} />);
    expect(container).toHaveTextContent('Text with bold and italic formatting');
    expect(container.querySelector('strong')).toHaveTextContent('bold');
    expect(container.querySelector('em')).toHaveTextContent('italic');
  });

  test('renders text in paragraphs', () => {
    const content = 'First paragraph\n\nSecond paragraph';
    const { container } = render(<Md content={content} />);
    const paragraphs = container.querySelectorAll('p');
    expect(paragraphs).toHaveLength(2);
    expect(paragraphs[0]).toHaveTextContent('First paragraph');
    expect(paragraphs[1]).toHaveTextContent('Second paragraph');
  });
});