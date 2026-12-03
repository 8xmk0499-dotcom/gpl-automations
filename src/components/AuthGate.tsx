'use client';

import { useState } from 'react';
import { Lock, ShieldCheck, ArrowRight } from 'lucide-react';

export function AuthGate({ onSuccess }: { onSuccess: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error || 'Incorrect password');
        return;
      }
      onSuccess();
    } catch {
      setError('Network error while verifying password.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f4f7f5] px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-[#dfe7e3] bg-white p-6 shadow-lg sm:p-8">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#0f5132] text-white">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[#112219]">GPL Automations</h1>
            <p className="text-xs text-[#5a6d63]">Protected Automation Platform</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="dashboard-password"
              className="mb-1.5 block text-sm font-medium text-[#1e3529]"
            >
              Dashboard Password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6b7e74]" />
              <input
                id="dashboard-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter access password"
                required
                autoFocus
                className="w-full rounded-xl border border-[#cfdcd5] bg-[#f9fbfa] py-2.5 pl-10 pr-4 text-sm text-[#112219] outline-none transition focus:border-[#0f5132] focus:bg-white focus:ring-2 focus:ring-[#0f5132]/15"
              />
            </div>
          </div>

          {error && (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0f5132] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#0c4128] disabled:opacity-60"
          >
            {loading ? 'Signing in...' : 'Open Dashboard'}
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
