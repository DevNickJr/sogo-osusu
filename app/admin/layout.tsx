import type { ReactNode } from 'react';
import { AdminAuthProvider } from '@/app/components/admin/AdminAuthProvider';

export const metadata = {
  title: 'Admin Console',
};

export default function AdminLayout({ children }: { children: ReactNode }) {
  return <AdminAuthProvider>{children}</AdminAuthProvider>;
}
