'use client';

import Link from 'next/link';
import { ReactNode, useState } from 'react';
import { logout, User } from '@/lib/api';

export interface NavItem {
  id: string;
  label: string;
  icon: ReactNode;
  badge?: number;
}

const ROLE_LABEL: Record<string, string> = {
  admin: 'Super admin', factory_owner: 'Industry admin', operator: 'Operator', viewer: 'Viewer',
};

/** Sidebar + sticky header layout shared by the industry dashboard and the super-admin console. */
export function Shell({
  user, nav, active, onNavigate, title, subtitle, actions, children, contextLabel,
}: {
  user: User | null;
  nav: NavItem[];
  active: string;
  onNavigate: (id: string) => void;
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  contextLabel?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const sidebar = (
    <aside className="h-full w-64 bg-ink text-white flex flex-col">
      <div className="p-6 border-b border-white/10">
        <Link href="/" className="text-xl font-semibold">carbonseed</Link>
        <div className="text-[11px] text-white/40 mt-1 font-mono uppercase tracking-wider">
          {user?.role === 'admin' ? 'Super admin console' : 'CO2 compliance'}
        </div>
      </div>
      {contextLabel && <div className="px-6 py-4 border-b border-white/10 text-sm">{contextLabel}</div>}
      <nav className="flex-1 p-4 overflow-y-auto">
        <ul className="space-y-1">
          {nav.map((item) => (
            <li key={item.id}>
              <button
                onClick={() => { onNavigate(item.id); setOpen(false); }}
                className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-lg transition-all text-sm ${
                  active === item.id ? 'bg-white/10 text-white' : 'text-white/60 hover:text-white hover:bg-white/5'
                }`}
              >
                <span className="w-5 h-5 flex items-center justify-center">{item.icon}</span>
                <span className="font-medium">{item.label}</span>
                {!!item.badge && (
                  <span className="ml-auto bg-red-500 text-white text-[11px] px-2 py-0.5 rounded-full">{item.badge}</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <div className="p-4 border-t border-white/10">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-full bg-accent-green/20 flex items-center justify-center">
            <span className="text-accent-green font-medium">{user?.full_name?.charAt(0) || 'U'}</span>
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium truncate">{user?.full_name}</p>
            <p className="text-xs text-white/50">{ROLE_LABEL[user?.role || 'viewer']}</p>
          </div>
        </div>
        <button onClick={logout}
          className="w-full px-4 py-2.5 text-sm text-white/70 hover:text-white border border-white/10 rounded-lg hover:bg-white/5 transition-all">
          Sign out
        </button>
      </div>
    </aside>
  );

  return (
    <div className="min-h-screen bg-surface-muted">
      <div className="fixed left-0 top-0 bottom-0 hidden lg:block z-50">{sidebar}</div>
      {open && (
        <div className="fixed inset-0 z-[150] lg:hidden flex" onClick={() => setOpen(false)}>
          <div onClick={(e) => e.stopPropagation()}>{sidebar}</div>
          <div className="flex-1 bg-ink/40" />
        </div>
      )}
      <main className="lg:ml-64">
        <header className="sticky top-0 z-40 bg-surface-elevated/95 backdrop-blur-sm border-b border-border px-4 md:px-6 py-4">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button className="lg:hidden p-2 -ml-2 text-ink" onClick={() => setOpen(true)} aria-label="Menu">
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" /></svg>
              </button>
              <div className="min-w-0">
                <h1 className="text-lg md:text-xl font-semibold text-ink truncate">{title}</h1>
                {subtitle && <div className="text-xs md:text-sm text-ink-muted mt-0.5 truncate">{subtitle}</div>}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">{actions}</div>
          </div>
        </header>
        <div className="p-4 md:p-6">{children}</div>
      </main>
    </div>
  );
}

// Small stroke icons (24x24) used in both panels
const I = (d: string) => (
  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d={d} /></svg>
);
export const Icons = {
  overview: I('M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z'),
  analytics: I('M3 3v18h18M7 15l4-4 3 3 5-6'),
  nodes: I('M9 3v2m6-2v2M9 19v2m6-2v2M5 9H3m2 6H3m18-6h-2m2 6h-2M7 19h10a2 2 0 002-2V7a2 2 0 00-2-2H7a2 2 0 00-2 2v10a2 2 0 002 2zM9 9h6v6H9V9z'),
  electricity: I('M13 10V3L4 14h7v7l9-11h-7z'),
  alerts: I('M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9'),
  reports: I('M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z'),
  settings: I('M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065zM15 12a3 3 0 11-6 0 3 3 0 016 0z'),
  industries: I('M3 21h18M5 21V8l5 3V8l5 3V4h4v17'),
  simulation: I('M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664zM21 12a9 9 0 11-18 0 9 9 0 0118 0z'),
  users: I('M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z'),
  back: I('M10 19l-7-7m0 0l7-7m-7 7h18'),
};
