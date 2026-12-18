'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  FileArchive,
  Menu,
  X,
  PlusCircle,
  LogOut,
  Zap,
} from 'lucide-react';
import { AutomationPublicInfo, StorageMode } from '../lib/automations/types';
import { AutomationIcon } from './AutomationIcon';
import { StorageBadge } from './StorageBanner';

interface AppShellProps {
  children: React.ReactNode;
  automations: AutomationPublicInfo[];
  storageMode: StorageMode;
  authEnabled?: boolean;
  onLogout?: () => void;
}

export function AppShell({
  children,
  automations,
  storageMode,
  authEnabled = false,
  onLogout,
}: AppShellProps) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navContent = (
    <div className="flex h-full flex-col justify-between">
      <div>
        <div className="flex items-center justify-between border-b border-[#e4ece8] px-5 py-4">
          <Link
            href="/"
            onClick={() => setMobileOpen(false)}
            className="flex items-center gap-3"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#0f5132] to-[#198754] text-white shadow-sm">
              <Zap className="h-5 w-5" />
            </div>
            <div>
              <div className="text-base font-bold tracking-tight text-[#112219]">
                GPL Automations
              </div>
              <div className="text-[11px] font-medium text-[#5a6d63]">
                Cloud Operations Hub
              </div>
            </div>
          </Link>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="rounded-lg p-1.5 text-[#5a6d63] hover:bg-[#eef4f1] lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="space-y-6 px-3.5 py-5">
          <div>
            <p className="mb-2 px-2.5 text-[11px] font-bold uppercase tracking-wider text-[#6a7d73]">
              Platform
            </p>
            <div className="space-y-1">
              <Link
                href="/"
                onClick={() => setMobileOpen(false)}
                className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                  pathname === '/'
                    ? 'bg-[#0f5132] text-white shadow-sm'
                    : 'text-[#243b2f] hover:bg-[#ebf3ee]'
                }`}
              >
                <LayoutDashboard className="h-4 w-4 shrink-0" />
                Dashboard
              </Link>
              <Link
                href="/reports"
                onClick={() => setMobileOpen(false)}
                className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                  pathname === '/reports'
                    ? 'bg-[#0f5132] text-white shadow-sm'
                    : 'text-[#243b2f] hover:bg-[#ebf3ee]'
                }`}
              >
                <FileArchive className="h-4 w-4 shrink-0" />
                All Reports
              </Link>
            </div>
          </div>

          <div>
            <p className="mb-2 px-2.5 text-[11px] font-bold uppercase tracking-wider text-[#6a7d73]">
              Automations ({automations.length})
            </p>
            <div className="space-y-1">
              {automations.map((auto) => {
                const href = `/automations/${auto.id}`;
                const active = pathname === href || pathname.startsWith(`${href}/`);
                return (
                  <Link
                    key={auto.id}
                    href={href}
                    onClick={() => setMobileOpen(false)}
                    className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                      active
                        ? 'bg-[#0f5132] text-white shadow-sm'
                        : 'text-[#243b2f] hover:bg-[#ebf3ee]'
                    }`}
                  >
                    <AutomationIcon icon={auto.icon} className="h-4 w-4 shrink-0" />
                    <span className="truncate">{auto.shortName}</span>
                  </Link>
                );
              })}

              <div className="mt-2 rounded-xl border border-dashed border-[#cddad3] bg-[#f8fbf9] px-3 py-2.5 text-xs text-[#5a6d63]">
                <div className="flex items-center gap-1.5 font-semibold text-[#2d4a3b]">
                  <PlusCircle className="h-3.5 w-3.5 text-[#198754]" />
                  Extensible Registry
                </div>
                <p className="mt-1 leading-relaxed">
                  New automations added to the registry get their own isolated workspace &amp; report folder.
                </p>
              </div>
            </div>
          </div>
        </nav>
      </div>

      <div className="border-t border-[#e4ece8] p-4 space-y-3">
        <StorageBadge storageMode={storageMode} />
        {authEnabled && onLogout && (
          <button
            type="button"
            onClick={onLogout}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#d6e2dc] bg-white px-3 py-2 text-xs font-semibold text-[#314b3d] transition hover:bg-[#f2f6f4]"
          >
            <LogOut className="h-3.5 w-3.5" />
            Lock Dashboard
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#f4f7f5] lg:flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:block lg:w-64 lg:border-r lg:border-[#dfe7e3] lg:bg-white">
        {navContent}
      </aside>

      {/* Mobile Top Header */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-[#dfe7e3] bg-white/95 px-4 py-3 backdrop-blur lg:hidden">
        <Link href="/" className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#0f5132] to-[#198754] text-white">
            <Zap className="h-4 w-4" />
          </div>
          <div>
            <div className="text-sm font-bold text-[#112219]">GPL Automations</div>
            <div className="text-[11px] text-[#5a6d63]">Cloud Platform</div>
          </div>
        </Link>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#d9e4de] bg-[#f8fbf9] text-[#1a3427] hover:bg-[#ebf3ee]"
            aria-label="Open menu"
          >
            <Menu className="h-5 w-5" />
          </button>
        </div>
      </header>

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="fixed inset-y-0 left-0 w-72 max-w-[85vw] bg-white shadow-2xl">
            {navContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="min-w-0 flex-1 lg:pl-64">
        <main className="mx-auto max-w-7xl px-4 py-5 sm:px-6 lg:px-8 lg:py-7">
          {children}
        </main>
      </div>
    </div>
  );
}
