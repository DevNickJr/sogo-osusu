import * as React from 'react';
import { cn } from '@/app/lib/utils';

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'rounded-2xl border-2 border-slate-200 bg-white text-slate-900 shadow-xs',
        className
      )}
      {...props}
    />
  );
}
