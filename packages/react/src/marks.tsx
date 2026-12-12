import type { AppId } from '@tunako/contracts/apps';
import { type MarkName, marks } from '@tunako/ui/marks';

/** `mark` on a light ground, `dark` on a dark one, `ink` in one colour, `icon` is the coloured tile. */
export type MarkVariant = 'mark' | 'dark' | 'ink' | 'icon';

const FILE: Record<MarkVariant, string> = { mark: 'mark', dark: 'mark-dark', ink: 'mark-ink', icon: 'icon' };

interface MarkProps {
  size?: number;
  /** Decorative by default (the app name is written next to the mark). Give a title when the mark stands alone. */
  title?: string;
  className?: string;
}

function Mark({ name, size = 24, title, className }: MarkProps & { name: MarkName }) {
  const common = {
    className: className ? `tk-mark ${className}` : 'tk-mark',
    style: { width: size, height: size },
    // The SVG is our own file from @tunako/ui, never user input.
    dangerouslySetInnerHTML: { __html: marks[name] },
  };
  if (title) return <span {...common} role="img" aria-label={title} />;
  return <span {...common} aria-hidden="true" />;
}

/** The mark of one of the sixteen apps: `<AppMark app="drive" size={24} />`. */
export function AppMark({
  app,
  variant = 'mark',
  ...rest
}: MarkProps & { app: AppId; variant?: MarkVariant }) {
  return <Mark name={`${app}-${FILE[variant]}` as MarkName} {...rest} />;
}

/** The Tunako sign. */
export function TunakoMark({ variant = 'mark', ...rest }: MarkProps & { variant?: MarkVariant }) {
  return <Mark name={`tunako-${FILE[variant]}` as MarkName} {...rest} />;
}
