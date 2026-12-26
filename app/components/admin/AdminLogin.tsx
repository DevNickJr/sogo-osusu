'use client';

import { useState, type FormEvent } from 'react';
import { AlertTriangle, ShieldCheck } from 'lucide-react';
import { useAdmin } from './AdminAuthProvider';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Input } from '../ui/input';

export function AdminLogin() {
  const { signIn } = useAdmin();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    const res = await signIn(email, password);
    setSubmitting(false);
    if (!res.ok) setError(res.error ?? 'Unable to sign in.');
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-slate-950 px-4 py-10">
      <div className="w-full max-w-md space-y-5">
        <div className="text-center text-white">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-600 shadow-lg">
            <ShieldCheck className="h-7 w-7" />
          </div>
          <h1 className="text-2xl font-black tracking-tight">Sogo Osusu Admin</h1>
          <p className="mt-1 text-sm font-medium text-slate-400">
            Collector onboarding, balances &amp; JSON migration console
          </p>
        </div>

        <Card className="border-slate-800 bg-slate-900 p-6 text-white">
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <label className="block space-y-1">
              <span className="text-xs font-extrabold uppercase tracking-wide text-slate-300">
                Admin Email
              </span>
              <Input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@sogoosusu.com"
                className="border-slate-700 bg-slate-950 text-white placeholder:text-slate-500"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-extrabold uppercase tracking-wide text-slate-300">
                Admin Password
              </span>
              <Input
                required
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter admin password"
                className="border-slate-700 bg-slate-950 text-white placeholder:text-slate-500"
              />
            </label>

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-red-700 bg-red-950/60 p-3 text-xs font-bold text-red-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <Button type="submit" size="lg" className="w-full" disabled={submitting}>
              {submitting ? 'Signing in...' : 'Sign In to Admin Console'}
            </Button>
          </form>
        </Card>

        <p className="text-center text-xs font-medium text-slate-500">
          Set <code className="text-slate-300">ADMIN_EMAIL</code> &amp;{' '}
          <code className="text-slate-300">ADMIN_PASSWORD</code> in{' '}
          <code className="text-slate-300">.env.local</code> for first-time login.
        </p>
      </div>
    </div>
  );
}
