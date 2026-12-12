import { render, screen } from '@testing-library/react';
import { APP_IDS } from '@tunako/contracts/apps';
import { describe, expect, it } from 'vitest';
import { AppMark, TunakoMark } from '../src/marks.js';

describe('AppMark', () => {
  it.each(APP_IDS)('renders the mark of %s in every variant', (app) => {
    for (const variant of ['mark', 'dark', 'ink', 'icon'] as const) {
      const { container, unmount } = render(<AppMark app={app} variant={variant} />);
      const svg = container.querySelector('svg');
      expect(svg, `${app} ${variant}`).toBeTruthy();
      expect(svg?.innerHTML.length).toBeGreaterThan(50);
      unmount();
    }
  });

  it('is the size asked, and decorative by default', () => {
    const { container } = render(<AppMark app="drive" size={40} />);
    const mark = container.firstElementChild as HTMLElement;
    expect(mark.style.width).toBe('40px');
    expect(mark.getAttribute('aria-hidden')).toBe('true');
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('is an image with a name when it has a title', () => {
    render(<AppMark app="drive" title="Drive" />);
    expect(screen.getByRole('img', { name: 'Drive' })).toBeTruthy();
  });

  it('draws a different sign for each variant', () => {
    const html = (variant: 'mark' | 'ink') =>
      render(<AppMark app="chat" variant={variant} />).container.innerHTML;
    expect(html('mark')).not.toBe(html('ink'));
  });
});

describe('TunakoMark', () => {
  it('renders the Tunako sign, with a title when it stands alone', () => {
    render(<TunakoMark title="Tunako" />);
    expect(screen.getByRole('img', { name: 'Tunako' }).querySelector('svg')).toBeTruthy();
  });
});
