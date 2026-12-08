import React, { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, LogOut, Settings } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useApp } from '../../context/AppContext';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion';
import { menuPanel } from '../../motion/presets';
import { AccountSettingsDialog } from './AccountSettingsDialog';
import { ProfileAvatar } from './ProfileAvatar';
import { ThemeSwitcher } from './ThemeSwitcher';

interface Props {
  /** Compact trigger for the navy top bar */
  compact?: boolean;
  className?: string;
}

function AvatarThumb({
  url,
  compact,
}: {
  url?: string;
  compact: boolean;
}) {
  const box = compact
    ? 'w-7 h-7 rounded-md bg-white/15 border border-white/20 flex items-center justify-center overflow-hidden'
    : 'w-8 h-8 rounded-md bg-app-muted border border-app-border flex items-center justify-center text-app-secondary overflow-hidden';
  return (
    <span className={box}>
      <ProfileAvatar
        url={url}
        className="w-full h-full object-cover"
        iconClassName={compact ? 'w-4 h-4 text-white/90' : 'w-4 h-4 text-app-secondary'}
      />
    </span>
  );
}

/**
 * Profile / settings menu: identity, account settings, theme, logout.
 */
export const UserAccountMenu: React.FC<Props> = ({ compact = true, className = '' }) => {
  const { currentUser, logout } = useApp();
  const [open, setOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const menuId = useId();
  const reduced = usePrefersReducedMotion();

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!currentUser) return null;

  const roleLabel =
    currentUser.role === 'COORDINATEUR' ? 'Coordonnateur' : 'Agent de terrain';

  return (
    <>
      <div ref={rootRef} className={`relative ${className}`}>
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={menuId}
          onClick={() => setOpen((v) => !v)}
          className={
            compact
              ? 'inline-flex items-center gap-1.5 px-2 py-1.5 text-xs font-medium rounded-md text-app-inverse hover:bg-white/10 border border-transparent hover:border-white/15 min-h-[40px]'
              : 'inline-flex items-center gap-2 px-3 py-2 text-sm font-medium rounded-md border border-app-border-strong bg-app-card text-app-primary hover:bg-app-muted min-h-[40px]'
          }
          title="Compte et paramètres"
        >
          <AvatarThumb url={currentUser.avatarUrl} compact={compact} />
          <span className="hidden lg:flex flex-col items-start leading-tight min-w-0 max-w-[140px]">
            <span className="truncate font-semibold">{currentUser.fullName.split('(')[0].trim()}</span>
            <span className={`truncate text-[10px] ${compact ? 'text-blue-200' : 'text-app-muted-fg'}`}>
              {roleLabel}
            </span>
          </span>
          <motion.span
            animate={{ rotate: open ? 180 : 0 }}
            transition={{ duration: reduced ? 0 : 0.2 }}
            className="inline-flex"
          >
            <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-80" />
          </motion.span>
        </button>

        <AnimatePresence>
          {open && (
            <motion.div
              id={menuId}
              role="menu"
              initial={reduced ? false : 'hidden'}
              animate="show"
              exit={reduced ? undefined : 'exit'}
              variants={menuPanel}
              className="absolute right-0 top-[calc(100%+6px)] z-50 w-[min(100vw-1.5rem,300px)] rounded-lg border border-app-border bg-app-card shadow-xl overflow-hidden origin-top-right text-app-primary"
            >
              <div className="px-3.5 py-3 border-b border-app-border bg-app-muted flex items-center gap-3">
                <AvatarThumb url={currentUser.avatarUrl} compact={false} />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-app-primary truncate">{currentUser.fullName}</p>
                  <p className="text-[11px] text-app-muted-fg truncate mt-0.5">{currentUser.email}</p>
                  <p className="text-[11px] font-medium text-app-secondary mt-1">{roleLabel}</p>
                </div>
              </div>

              <div className="p-2 border-b border-app-border">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    setSettingsOpen(true);
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-md text-sm font-medium text-app-primary hover:bg-app-muted min-h-[44px]"
                >
                  <Settings className="w-4 h-4 shrink-0 text-app-muted-fg" />
                  Paramètres du compte
                </button>
              </div>

              <div className="p-3 border-b border-app-border">
                <ThemeSwitcher variant="list" showLabel />
              </div>

              <div className="p-2">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    void logout();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-md text-sm font-medium text-app-error hover:bg-[var(--status-error-bg)] min-h-[44px]"
                >
                  <LogOut className="w-4 h-4 shrink-0" />
                  Déconnexion
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <AccountSettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </>
  );
};
