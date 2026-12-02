import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex select-none items-center justify-center gap-2 rounded-lg border font-semibold transition-colors disabled:pointer-events-none disabled:opacity-40',
  {
    variants: {
      variant: {
        default: 'border-line bg-surface-2 text-fg hover:border-muted active:bg-line',
        primary: 'border-brand bg-brand text-brand-fg hover:brightness-110',
        outline: 'border-line bg-transparent text-fg hover:bg-surface-2',
        ghost: 'border-transparent bg-transparent text-muted hover:bg-surface-2 hover:text-fg',
        danger: 'border-dirty bg-transparent text-dirty hover:bg-dirty/15',
        success: 'border-ok bg-ok/15 text-ok hover:bg-ok/25',
        info: 'border-bill bg-bill/15 text-bill hover:bg-bill/25',
      },
      size: {
        sm: 'min-h-9 px-3 text-sm pointer-coarse:min-h-11',
        md: 'min-h-11 px-4 text-sm',
        lg: 'min-h-14 px-4 text-base',
        icon: 'size-11 shrink-0',
      },
      // Selected is neutral and inverted, so orange stays reserved for the primary action.
      active: { true: 'border-fg bg-fg text-bg hover:border-fg', false: '' },
    },
    defaultVariants: { variant: 'default', size: 'md' },
  },
);

type ButtonProps = ComponentProps<'button'> & VariantProps<typeof buttonVariants>;

export function Button({ className, variant, size, active, type = 'button', ...props }: ButtonProps) {
  return (
    <button
      type={type}
      aria-pressed={active ?? undefined}
      className={cn(buttonVariants({ variant, size, active }), className)}
      {...props}
    />
  );
}
