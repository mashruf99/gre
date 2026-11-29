import type { Metadata } from 'next';
import { AdminPanel } from '@/components/study/AdminPanel';

export const metadata: Metadata = { title: 'Admin' };

export default function Page() {
  return <AdminPanel />;
}
