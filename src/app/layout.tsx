import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'GPL Automations',
  description:
    'Centralized automation platform for Godrej Properties — run checks from anywhere and access isolated timestamped reports.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#f4f7f5] text-[#112219] antialiased">
        {children}
      </body>
    </html>
  );
}
