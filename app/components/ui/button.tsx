'use client';

import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/app/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl font-semibold transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 active:scale-[0.98] cursor-pointer select-none',
  {
    variants: {
      variant: {
        default: 'bg-emerald-700 text-white hover:bg-emerald-800 shadow-sm',
        secondary:
          'bg-white text-slate-900 border-2 border-slate-300 hover:bg-slate-50 hover:border-slate-400',
        amber: 'bg-amber-600 text-white hover:bg-amber-700 shadow-sm',
        destructive: 'bg-red-700 text-white hover:bg-red-800 shadow-sm',
        ghost: 'text-slate-700 hover:bg-slate-200/70',
        subtle: 'bg-emerald-50 text-emerald-900 border border-emerald-200 hover:bg-emerald-100',
      },
      size: {
        default: 'min-h-12 px-4 py-2.5 text-sm',
        sm: 'min-h-10 px-3 py-2 text-xs',
        lg: 'min-h-14 px-5 py-3 text-base',
        icon: 'h-11 w-11',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => {
    return (
      <button
        ref={ref}
        className={cn(buttonVariants({ variant, size, className }))}
        {...props}
      />
    );
  }
);
Button.displayName = 'Button';
