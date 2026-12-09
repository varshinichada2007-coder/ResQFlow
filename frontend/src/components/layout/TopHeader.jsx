import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  Bell,
  ChevronDown,
  ChevronRight,
  LogIn,
  LogOut,
  Menu,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';

export default function TopHeader({
  pageTitle,
  searchQuery,
  onSearchChange,
  health,
  healthLoading,
  healthError,
  onRefreshHealth,
  alerts = [],
  onSelectRegionFromAlert,
  onNavigateSettings,
  onOpenMobileMenu,
  authUser,
  onOpenLogin,
  onLogout,
}) {
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const isHealthy = health?.status === 'healthy';

  return (
    <header className="sticky top-0 z-20 border-b border-[#EAECF0] bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        {/* Left: Mobile Menu + Breadcrumb & Page Title */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="rounded-lg border border-[#EAECF0] bg-white p-2 text-[#344054] hover:bg-[#F9FAFB] lg:hidden"
            aria-label="Open navigation menu"
          >
            <Menu className="h-4 w-4" />
          </button>

          <div>
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#667085]">
              <span>ResQFlow AI</span>
              <ChevronRight className="h-3 w-3 text-[#98A2B3]" />
              <span className="text-[#4F46E5]">{pageTitle}</span>
            </div>
            <h1 className="text-base font-semibold tracking-tight text-[#101828] sm:text-lg">
              {pageTitle}
            </h1>
          </div>
        </div>

        {/* Right Controls */}
        <div className="flex flex-1 flex-wrap items-center justify-end gap-2.5 sm:gap-3">
          {/* Minimal Search Field */}
          <div className="relative w-full max-w-xs sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#667085]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search regions, depots, fleet..."
              className="w-full rounded-lg border border-[#EAECF0] bg-[#F9FAFB] py-1.5 pl-8 pr-8 text-xs text-[#101828] placeholder:text-[#667085] transition focus:border-[#4F46E5] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/15"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#667085] hover:text-[#101828]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* System Health Indicator */}
          <button
            type="button"
            onClick={onRefreshHealth}
            disabled={healthLoading}
            title={
              healthError
                ? `Backend error: ${healthError}`
                : `API ${health?.status || 'checking'} · SQLite ${health?.database?.driver || 'n/a'}`
            }
            className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
              healthLoading
                ? 'border-[#EAECF0] bg-[#F9FAFB] text-[#667085]'
                : isHealthy
                ? 'border-[#A6F4C5] bg-[#ECFDF3] text-[#027A48] hover:bg-[#D1FADF]/60'
                : 'border-[#FECDCA] bg-[#FEF3F2] text-[#B42318] hover:bg-[#FEE4E2]/70'
            }`}
          >
            {healthLoading ? (
              <RefreshCw className="h-3 w-3 animate-spin text-[#4F46E5]" />
            ) : (
              <span
                className={`h-2 w-2 rounded-full ${
                  isHealthy ? 'bg-[#12B76A]' : 'bg-[#F04438]'
                }`}
              />
            )}
            <span className="hidden sm:inline">
              {healthLoading ? 'Checking...' : isHealthy ? 'System Healthy' : 'API Offline'}
            </span>
          </button>

          {/* Notification Bell */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setAlertsOpen((prev) => !prev);
                setProfileOpen(false);
              }}
              className="relative flex h-8 w-8 items-center justify-center rounded-lg border border-[#EAECF0] bg-white text-[#344054] transition hover:bg-[#F9FAFB] hover:text-[#101828]"
              aria-label="Notifications"
            >
              <Bell className="h-4 w-4" />
              {alerts.length > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#F04438] px-1 text-[10px] font-semibold text-white">
                  {alerts.length}
                </span>
              )}
            </button>

            <AnimatePresence>
              {alertsOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 4 }}
                  transition={{ duration: 0.14 }}
                  className="absolute right-0 mt-2 w-80 rounded-xl border border-[#EAECF0] bg-white p-3 shadow-lg shadow-[#101828]/10"
                >
                  <div className="flex items-center justify-between border-b border-[#EAECF0] pb-2">
                    <span className="flex items-center gap-1.5 text-xs font-semibold text-[#101828]">
                      <AlertTriangle className="h-3.5 w-3.5 text-[#F04438]" />
                      Priority Alerts ({alerts.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setAlertsOpen(false)}
                      className="text-[11px] font-medium text-[#667085] hover:text-[#101828]"
                    >
                      Close
                    </button>
                  </div>
                  <div className="mt-2 max-h-64 space-y-1.5 overflow-y-auto">
                    {alerts.length === 0 ? (
                      <p className="py-4 text-center text-xs text-[#667085]">
                        No active high-priority alerts.
                      </p>
                    ) : (
                      alerts.map((alert) => (
                        <button
                          key={alert.id}
                          type="button"
                          onClick={() => {
                            onSelectRegionFromAlert?.(alert);
                            setAlertsOpen(false);
                          }}
                          className="w-full rounded-lg border border-[#EAECF0] bg-[#F9FAFB] p-2.5 text-left transition hover:border-[#D0D5DD] hover:bg-white"
                        >
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-semibold text-[#B42318]">{alert.severity}</span>
                            <span className="text-[#667085]">{alert.updatedAt}</span>
                          </div>
                          <p className="mt-1 text-xs font-medium text-[#101828]">{alert.name}</p>
                          <p className="mt-0.5 text-[11px] text-[#667085]">{alert.summary}</p>
                        </button>
                      ))
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* User Auth / Profile Menu */}
          {!authUser ? (
            <button
              type="button"
              onClick={onOpenLogin}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-3 py-1.5 text-xs font-medium text-[#344054] shadow-2xs transition hover:bg-[#F9FAFB]"
            >
              <LogIn className="h-3.5 w-3.5 text-[#4F46E5]" />
              Sign In
            </button>
          ) : (
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen((prev) => !prev);
                  setAlertsOpen(false);
                }}
                className="flex items-center gap-2 rounded-lg border border-[#EAECF0] bg-white px-2.5 py-1 text-left transition hover:bg-[#F9FAFB]"
              >
                <div
                  className={`flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-semibold text-white ${
                    authUser.role === 'admin' ? 'bg-[#4F46E5]' : 'bg-[#667085]'
                  }`}
                >
                  {authUser.username.slice(0, 2).toUpperCase()}
                </div>
                <div className="hidden leading-tight md:block">
                  <p className="text-xs font-medium text-[#101828]">{authUser.username}</p>
                  <p className="text-[10px] uppercase tracking-wide text-[#667085]">
                    {authUser.role}
                  </p>
                </div>
                <ChevronDown className="hidden h-3.5 w-3.5 text-[#667085] md:inline" />
              </button>

              <AnimatePresence>
                {profileOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 4 }}
                    transition={{ duration: 0.14 }}
                    className="absolute right-0 mt-2 w-60 rounded-xl border border-[#EAECF0] bg-white p-2 shadow-lg shadow-[#101828]/10"
                  >
                    <div className="border-b border-[#EAECF0] px-2.5 py-2">
                      <p className="text-xs font-semibold text-[#101828]">
                        {authUser.display_name || authUser.username}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1 text-[11px] text-[#667085]">
                        <ShieldCheck className="h-3 w-3 text-[#4F46E5]" />
                        Verified role: <strong className="text-[#101828]">{authUser.role}</strong>
                      </p>
                    </div>
                    <div className="mt-1 space-y-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          onNavigateSettings?.();
                          setProfileOpen(false);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-[#344054] transition hover:bg-[#F9FAFB]"
                      >
                        <Settings className="h-3.5 w-3.5 text-[#667085]" />
                        System Diagnostics
                      </button>
                      <div className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-[#667085]">
                        <User className="h-3.5 w-3.5" />
                        User: @{authUser.username}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setProfileOpen(false);
                          onLogout?.();
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#B42318] transition hover:bg-[#FEF3F2]"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        Sign Out
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
