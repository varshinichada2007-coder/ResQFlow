import { motion, AnimatePresence } from 'framer-motion';
import {
  Activity,
  BarChart3,
  Bot,
  Boxes,
  LayoutDashboard,
  Map,
  PackageCheck,
  Radio,
  Settings,
  ShieldAlert,
  Truck,
  X,
} from 'lucide-react';

export const NAV_ITEMS = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'disasters', label: 'Disaster Monitoring', icon: Radio },
  { id: 'map', label: 'Live Operations Map', icon: Map },
  { id: 'agents', label: 'AI Agent Centre', icon: Bot, badge: '6' },
  { id: 'resources', label: 'Resource Management', icon: Boxes },
  { id: 'fleet', label: 'Fleet Management', icon: Truck },
  { id: 'operations', label: 'Relief Operations', icon: PackageCheck },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'settings', label: 'Settings', icon: Settings },
];

function SidebarContent({
  activeTab,
  onSelectTab,
  health,
  navItems = NAV_ITEMS,
  onCloseMobile,
}) {
  const isConnected = health?.status === 'healthy';

  return (
    <div className="flex h-full flex-col border-r border-[#1F2937] bg-[#111827] text-[#D1D5DB]">
      {/* Brand Header */}
      <div className="flex items-center justify-between border-b border-[#1F2937] px-5 py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#4F46E5] text-white shadow-xs">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-semibold tracking-tight text-white">
                ResQFlow AI
              </span>
            </div>
            <p className="truncate text-[11px] text-[#9CA3AF]">
              Emergency Intelligence Platform
            </p>
          </div>
        </div>
        {onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            className="rounded-md p-1.5 text-[#9CA3AF] transition hover:bg-[#1F2937] hover:text-white lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Primary Navigation">
        <p className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
          Workspace
        </p>
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectTab(item.id);
                if (onCloseMobile) onCloseMobile();
              }}
              className={`group relative flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-[13px] font-medium transition-colors ${
                isActive
                  ? 'text-white'
                  : 'text-[#9CA3AF] hover:bg-white/[0.05] hover:text-[#F9FAFB]'
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId="sidebar-active-pill"
                  transition={{ type: 'spring', stiffness: 400, damping: 34 }}
                  className="absolute inset-0 rounded-lg bg-[#4F46E5]/20 ring-1 ring-inset ring-[#6366F1]/35"
                />
              )}
              <span className="relative z-10 flex items-center gap-2.5">
                <Icon
                  className={`h-4 w-4 shrink-0 transition-colors ${
                    isActive ? 'text-[#818CF8]' : 'text-[#9CA3AF] group-hover:text-white'
                  }`}
                />
                <span>{item.label}</span>
              </span>
              {item.badge && (
                <span
                  className={`relative z-10 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    isActive
                      ? 'bg-[#4F46E5] text-white'
                      : 'bg-[#1F2937] text-[#9CA3AF] group-hover:text-white'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom System Status Card */}
      <div className="border-t border-[#1F2937] p-3">
        <div className="rounded-lg border border-[#1F2937] bg-[#1F2937]/60 p-3">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-medium text-[#E5E7EB]">
              <Activity className="h-3.5 w-3.5 text-[#818CF8]" />
              System Status
            </span>
            <span
              className={`inline-flex items-center gap-1.5 text-[11px] font-medium ${
                isConnected ? 'text-[#12B76A]' : 'text-[#F79009]'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isConnected ? 'bg-[#12B76A]' : 'bg-[#F79009]'
                }`}
              />
              {isConnected ? 'Operational' : 'Offline'}
            </span>
          </div>
          <p className="mt-1.5 text-[11px] text-[#9CA3AF]">
            SQLite: {health?.database?.connected ? health.database.driver : 'Checking...'}
          </p>
        </div>
      </div>
    </div>
  );
}

export default function Sidebar({
  activeTab,
  onSelectTab,
  health,
  navItems = NAV_ITEMS,
  mobileOpen,
  onCloseMobile,
}) {
  return (
    <>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 lg:block">
        <SidebarContent
          activeTab={activeTab}
          onSelectTab={onSelectTab}
          health={health}
          navItems={navItems}
        />
      </aside>

      <AnimatePresence>
        {mobileOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={onCloseMobile}
              className="fixed inset-0 z-40 bg-[#101828]/40 lg:hidden"
            />
            <motion.aside
              initial={{ x: -270 }}
              animate={{ x: 0 }}
              exit={{ x: -270 }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
              className="fixed inset-y-0 left-0 z-50 w-64 lg:hidden"
            >
              <SidebarContent
                activeTab={activeTab}
                onSelectTab={onSelectTab}
                health={health}
                navItems={navItems}
                onCloseMobile={onCloseMobile}
              />
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
