import React, { useId, useState } from 'react';
import { Building2, KeyRound, ShieldAlert } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { APP_TITLE, INSTITUTION_REF } from '../../domain/constants';
import { MIN_PASSWORD_LEN } from '../../domain/passwordPolicy';

/**
 * Full-screen gate: blocks dashboard until the temporary password is replaced.
 */
export const ForcePasswordChangeScreen: React.FC = () => {
  const { currentUser, changeOwnPassword, logout } = useApp();
  const titleId = useId();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!currentUser) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword !== confirmPassword) {
      setError('La confirmation ne correspond pas au nouveau mot de passe.');
      return;
    }
    if (newPassword.length < MIN_PASSWORD_LEN) {
      setError(`Le nouveau mot de passe doit contenir au moins ${MIN_PASSWORD_LEN} caractères.`);
      return;
    }
    setBusy(true);
    try {
      await changeOwnPassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec du changement de mot de passe.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-app-page flex items-center justify-center p-6">
      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="w-12 h-12 rounded-lg bg-app-sidebar text-white flex items-center justify-center">
            <Building2 className="w-7 h-7" aria-hidden />
          </div>
          <div>
            <p className="text-sm font-semibold text-app-primary">{APP_TITLE}</p>
            <p className="text-xs text-app-secondary">{INSTITUTION_REF}</p>
          </div>
        </div>

        <section
          className="ui-card ui-card-pad space-y-4"
          aria-labelledby={titleId}
        >
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" aria-hidden />
            <div>
              <h1 id={titleId} className="text-base font-semibold text-app-primary">
                Changement de mot de passe obligatoire
              </h1>
              <p className="text-sm text-app-secondary mt-1">
                Bonjour {currentUser.fullName}. Pour sécuriser votre compte, remplacez le mot de
                passe temporaire avant d’accéder à l’application.
              </p>
            </div>
          </div>

          <form className="space-y-3" onSubmit={handleSubmit}>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-app-secondary">Mot de passe temporaire</span>
              <input
                type="password"
                autoComplete="current-password"
                required
                className="ui-input w-full"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-app-secondary">Nouveau mot de passe</span>
              <input
                type="password"
                autoComplete="new-password"
                required
                minLength={MIN_PASSWORD_LEN}
                className="ui-input w-full"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-app-secondary">Confirmer le nouveau</span>
              <input
                type="password"
                autoComplete="new-password"
                required
                minLength={MIN_PASSWORD_LEN}
                className="ui-input w-full"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </label>

            <p className="text-[11px] text-app-secondary">
              Minimum {MIN_PASSWORD_LEN} caractères, avec majuscule, minuscule, chiffre et symbole.
            </p>

            {error ? (
              <p className="text-sm text-red-700" role="alert">
                {error}
              </p>
            ) : null}

            <button type="submit" className="ui-btn-primary w-full" disabled={busy}>
              <KeyRound className="w-4 h-4" aria-hidden />
              {busy ? 'Enregistrement…' : 'Enregistrer et continuer'}
            </button>
          </form>

          <button
            type="button"
            className="ui-btn-ghost w-full text-sm"
            onClick={() => void logout()}
            disabled={busy}
          >
            Se déconnecter
          </button>
        </section>
      </div>
    </div>
  );
};
