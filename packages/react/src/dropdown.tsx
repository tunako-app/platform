import { type ReactNode, useRef } from 'react';
import { useDismiss } from './use-dismiss.js';

/** A trigger and the panel under it, closed by a press outside or Escape. The bar keeps one open at a time. */
export function Dropdown({
  open,
  onClose,
  trigger,
  children,
  align = 'left',
}: {
  open: boolean;
  onClose: () => void;
  trigger: ReactNode;
  children: ReactNode;
  align?: 'left' | 'right';
}) {
  const box = useRef<HTMLDivElement>(null);
  useDismiss(box, open, onClose);
  return (
    <div className="tk-menu" ref={box}>
      {trigger}
      {open ? <div className={`tk-menu__panel tk-menu__panel--${align}`}>{children}</div> : null}
    </div>
  );
}
