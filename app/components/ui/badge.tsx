import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/app/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold tracking-tight whitespace-nowrap',
  {
    variants: {
      variant: {
        default: 'bg-slate-900 text-white',
        emerald: 'bg-emerald-100 text-emerald-900 border border-emerald-300',
        amber: 'bg-amber-100 text-amber-900 border border-amber-400',
        red: 'bg-red-100 text-red-900 border border-red-300',
        slate: 'bg-slate-100 text-slate-800 border border-slate-300',
        outline: 'border border-slate-300 text-slate-700 bg-white',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
