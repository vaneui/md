import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { Md } from '../../components/md';

describe('MdBlockquote Component', () => {
  test('renders blockquote with content', () => {
    const content = '> This is a blockquote text';
    render(<Md content={content} />);
    const blockquoteText = screen.getByText('This is a blockquote text');
    expect(blockquoteText).toBeInTheDocument();

    // Find the Card container (blockquote is rendered as Card with left-border accent)
    const cardElement = blockquoteText.closest('div.flex');
    expect(cardElement).toBeInTheDocument();
    // VaneUI Card component classes with CSS variables
    expect(cardElement).toHaveClass(
      'px-(--px-desktop)', 'max-tablet:px-(--px-tablet)', 'max-mobile:px-(--px-mobile)',
      'py-(--py-desktop)', 'max-tablet:py-(--py-tablet)', 'max-mobile:py-(--py-mobile)',
      'gap-(--gap-desktop)', 'max-tablet:gap-(--gap-tablet)', 'max-mobile:gap-(--gap-mobile)',
      'flex'
    );
    // The default squircle shape (rounded where corner-shape is missing)
    expect(cardElement).toHaveClass('vane-squircle', 'rounded-(--br-squircle)');
    expect(cardElement).toHaveClass('flex-col');
    expect(cardElement).toHaveClass('bg-(--bg-color)', 'text-(--text-color)', 'border-(--border-color)');
    // borderStart only: the accent bar on the inline-start side (left in LTR, right in RTL)
    expect(cardElement).toHaveClass('border-s-[length:var(--bw)]');
    expect(cardElement).not.toHaveClass('border-[length:var(--bw)]');
    // secondary appearance for subtle blockquote look
    expect(cardElement).toHaveAttribute('data-appearance', 'secondary');
  });
});