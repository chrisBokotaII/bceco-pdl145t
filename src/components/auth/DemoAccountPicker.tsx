import React from 'react';
import { UserCheck } from 'lucide-react';
import { DEMO_ACCOUNTS_DISPLAY } from '../../domain/demoAccounts';

interface Props {
  email: string;
  submitting: boolean;
  onQuickFill: (email: string, password: string) => void;
  onQuickLogin: (email: string, password: string) => void;
}

/** Staging/dev-only quick-login helpers. Not imported by Production Neon login path. */
export const DemoAccountPicker: React.FC<Props> = ({
  email,
  submitting,
  onQuickFill,
  onQuickLogin,
}) => (
  <div className="border-t border-slate-200 pt-5 space-y-2.5">
    <p className="text-xs font-semibold text-slate-700">
      Comptes de démonstration préconfigurés (mot de passe : <span className="font-mono">Demo2026!</span>)
    </p>
    <div className="divide-y divide-slate-200 border border-slate-200 rounded-md">
      {DEMO_ACCOUNTS_DISPLAY.map((acc) => {
        const isSelected = email.toLowerCase() === acc.email.toLowerCase();
        return (
          <div
            key={acc.email}
            className={`px-3.5 py-2.5 transition-colors flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 ${
              isSelected ? 'bg-blue-50/70' : 'bg-white hover:bg-slate-50'
            }`}
          >
            <button
              type="button"
              onClick={() => onQuickFill(acc.email, acc.passwordHint)}
              className="min-w-0 flex-1 text-left"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                <UserCheck className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                <span className="truncate">{acc.label}</span>
              </div>
              <p className="text-xs font-mono text-slate-600 mt-0.5 truncate">{acc.email}</p>
              <p className="text-[11px] text-slate-500 mt-0.5">{acc.scope}</p>
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => onQuickLogin(acc.email, acc.passwordHint)}
              className="px-3 py-1.5 text-xs font-semibold text-[#0F2544] bg-white border border-slate-300 rounded-md hover:bg-slate-100 whitespace-nowrap shrink-0 min-h-[36px] disabled:opacity-50"
            >
              Accéder
            </button>
          </div>
        );
      })}
    </div>
  </div>
);
