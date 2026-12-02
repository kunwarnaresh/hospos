import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

const field =
  'min-h-11 w-full rounded-lg border border-line bg-bg px-3 text-fg placeholder:text-muted disabled:opacity-50';

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return <input className={cn(field, className)} {...props} />;
}

export function Select({ className, ...props }: ComponentProps<'select'>) {
  return <select className={cn(field, className)} {...props} />;
}
