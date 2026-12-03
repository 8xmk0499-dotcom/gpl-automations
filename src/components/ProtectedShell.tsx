'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AutomationPublicInfo, StorageMode } from '../lib/automations/types';
import { AppShell } from './AppShell';
import { AuthGate } from './AuthGate';

interface ProtectedShellProps {
  children: React.ReactNode;
  automations: AutomationPublicInfo[];
  storageMode: StorageMode;
  authEnabled: boolean;
  initiallyAuthenticated: boolean;
}

export function ProtectedShell({
  children,
  automations,
  storageMode,
  authEnabled,
  initiallyAuthenticated,
}: ProtectedShellProps) {
  const router = useRouter();
  const [authenticated, setAuthenticated] = useState(initiallyAuthenticated);

  if (authEnabled && !authenticated) {
    return (
      <AuthGate
        onSuccess={() => {
          setAuthenticated(true);
          router.refresh();
        }}
      />
    );
  }

  async function handleLogout() {
    await fetch('/api/auth', { method: 'DELETE' });
    setAuthenticated(false);
    router.refresh();
  }

  return (
    <AppShell
      automations={automations}
      storageMode={storageMode}
      authEnabled={authEnabled}
      onLogout={handleLogout}
    >
      {children}
    </AppShell>
  );
}
