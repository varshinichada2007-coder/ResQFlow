import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Lock, LogIn, ShieldCheck, X } from 'lucide-react';
import { loginUser, setStoredAuthToken } from '../../api/client.js';

export default function LoginModal({ open, onClose, onLoginSuccess }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || typeof document === 'undefined') {
      return undefined;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    function handleKeyDown(event) {
      if (event.key === 'Escape' && !loading) {
        onClose?.();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, loading, onClose]);

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const result = await loginUser({ username: username.trim(), password });
      setStoredAuthToken(result.token);
      setUsername('');
      setPassword('');
      onLoginSuccess?.(result.user);
      onClose?.();
    } catch (err) {
      setError(
        err.response?.data?.error?.message || err.message || 'Authentication failed'
      );
    } finally {
      setLoading(false);
    }
  }

  const modalContent = (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={() => {
            if (!loading) {
              onClose?.();
            }
          }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="login-modal-title"
          className="fixed inset-0 z-[2000] flex items-center justify-center overflow-y-auto bg-[#101828]/55 p-4"
        >
          <motion.div
            initial={{ scale: 0.97, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.97, opacity: 0 }}
            onClick={(e) => e.stopPropagation()}
            className="my-auto max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-xl border border-[#EAECF0] bg-white p-5 shadow-2xl sm:p-6"
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#EAECF0] pb-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#C7D7FE] bg-[#EEF2FF] text-[#4F46E5]">
                  <Lock className="h-4 w-4" />
                </div>
                <div>
                  <h3 id="login-modal-title" className="text-sm font-semibold text-[#101828]">
                    ResQFlow AI Operator Sign In
                  </h3>
                  <p className="text-xs text-[#667085]">
                    Server-verified authentication for dispatch authorization
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                disabled={loading}
                className="rounded-md p-1 text-[#667085] hover:bg-[#F9FAFB] hover:text-[#101828] disabled:opacity-50"
                aria-label="Close login modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-4 space-y-3.5 text-xs">
              {error && (
                <div className="rounded-lg border border-[#FECDCA] bg-[#FEF3F2] px-3 py-2 text-[#B42318]">
                  {error}
                </div>
              )}

              <div>
                <label className="mb-1 block font-medium text-[#344054]">Username</label>
                <input
                  type="text"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter operator username"
                  className="w-full rounded-lg border border-[#D0D5DD] bg-white px-3 py-2 text-[#101828] focus:border-[#4F46E5] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/15"
                />
              </div>

              <div>
                <label className="mb-1 block font-medium text-[#344054]">Password</label>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="w-full rounded-lg border border-[#D0D5DD] bg-white px-3 py-2 text-[#101828] focus:border-[#4F46E5] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/15"
                />
              </div>

              <div className="flex items-start gap-2 rounded-lg border border-[#EAECF0] bg-[#F9FAFB] p-2.5 text-[11px] text-[#667085]">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#4F46E5]" />
                <span>
                  Only accounts with the server-verified <strong>admin</strong> role can
                  approve, reject, or execute dispatches. Viewer accounts have read-only access.
                </span>
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={loading}
                  className="rounded-lg border border-[#D0D5DD] bg-white px-3.5 py-2 font-medium text-[#344054] hover:bg-[#F9FAFB] disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#4F46E5] px-4 py-2 font-medium text-white transition hover:bg-[#4338CA] disabled:opacity-50"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  {loading ? 'Signing in...' : 'Sign In'}
                </button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  if (typeof document === 'undefined') {
    return null;
  }

  return createPortal(modalContent, document.body);
}
