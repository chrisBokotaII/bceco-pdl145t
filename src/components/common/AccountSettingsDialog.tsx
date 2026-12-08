import React, { useEffect, useId, useRef, useState } from 'react';
import { Camera, KeyRound, Trash2, X } from 'lucide-react';
import { fileToProfileAvatarDataUrl } from '../../domain/avatarImage';
import {
  DEFAULT_MESSAGING_PREFERENCES,
  readMessagingPreferences,
  writeMessagingPreferences,
} from '../../domain/messagingPreferences';
import { MIN_PASSWORD_LEN, validatePasswordComplexity } from '../../domain/passwordPolicy';
import { useApp } from '../../context/AppContext';
import type { MessagingPreferences } from '../../types/domain';
import { ProfileAvatar } from './ProfileAvatar';

interface Props {
  open: boolean;
  onClose: () => void;
}

/**
 * Own-account settings: profile fields, avatar, and demo password change.
 */
export const AccountSettingsDialog: React.FC<Props> = ({ open, onClose }) => {
  const { currentUser, authMode, updateOwnProfile, changeOwnPassword } = useApp();
  const titleId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [functionTitle, setFunctionTitle] = useState('');
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [avatarDirty, setAvatarDirty] = useState(false);
  const [removeAvatar, setRemoveAvatar] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [profileBusy, setProfileBusy] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordOk, setPasswordOk] = useState(false);
  const [msgPrefs, setMsgPrefs] = useState<MessagingPreferences>(DEFAULT_MESSAGING_PREFERENCES);

  useEffect(() => {
    if (!open || !currentUser) return;
    setMsgPrefs(readMessagingPreferences());
    setFullName(currentUser.fullName);
    setPhone(currentUser.phone || '');
    setFunctionTitle(currentUser.functionTitle || '');
    setAvatarPreview(currentUser.avatarUrl || null);
    setAvatarDirty(false);
    setRemoveAvatar(false);
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setProfileError(null);
    setPasswordError(null);
    setPasswordOk(false);
  }, [open, currentUser]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || !currentUser) return null;

  const roleLabel =
    currentUser.role === 'COORDINATEUR' ? 'Coordonnateur' : 'Agent de terrain';
  const canChangePassword = authMode === 'DEMO_ADAPTER' || authMode === 'NEON_POSTGRES';

  const handlePickAvatar = async (file: File | null) => {
    if (!file) return;
    setProfileError(null);
    try {
      const dataUrl = await fileToProfileAvatarDataUrl(file);
      setAvatarPreview(dataUrl);
      setAvatarDirty(true);
      setRemoveAvatar(false);
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Échec du traitement de l’image.');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileBusy(true);
    setProfileError(null);
    try {
      const input: {
        fullName: string;
        phone: string;
        functionTitle: string;
        avatarUrl?: string | null;
      } = {
        fullName: fullName.trim(),
        phone: phone.trim(),
        functionTitle: functionTitle.trim(),
      };
      if (removeAvatar) input.avatarUrl = null;
      else if (avatarDirty && avatarPreview) input.avatarUrl = avatarPreview;
      await updateOwnProfile(input);
      setAvatarDirty(false);
      setRemoveAvatar(false);
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Échec de l’enregistrement du profil.');
    } finally {
      setProfileBusy(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordBusy(true);
    setPasswordError(null);
    setPasswordOk(false);
    try {
      if (newPassword !== confirmPassword) {
        throw new Error('La confirmation ne correspond pas au nouveau mot de passe.');
      }
      const complexityError = validatePasswordComplexity(newPassword);
      if (complexityError) {
        throw new Error(complexityError);
      }
      await changeOwnPassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordOk(true);
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : 'Échec du changement de mot de passe.');
    } finally {
      setPasswordBusy(false);
    }
  };

  return (
    <div
      className="ui-dialog-overlay z-[60]"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="ui-dialog-panel max-w-lg max-h-[min(92vh,720px)]">
        <div className="ui-dialog-header items-center !py-3.5">
          <h2 id={titleId} className="text-sm font-bold">
            Paramètres du compte
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] -mr-2 rounded hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto flex-1 bg-app-card">
          <form onSubmit={handleSaveProfile} className="p-5 space-y-4 border-b border-app-border">
            <div className="flex items-start gap-4">
              <div className="relative shrink-0">
                <div className="w-20 h-20 rounded-lg border border-app-border bg-app-muted overflow-hidden flex items-center justify-center">
                  {!removeAvatar && (avatarPreview || currentUser.avatarUrl) ? (
                    <ProfileAvatar
                      url={avatarPreview || currentUser.avatarUrl}
                      className="w-full h-full object-cover"
                      iconClassName="w-9 h-9 text-app-muted-fg"
                    />
                  ) : (
                    <ProfileAvatar url={null} iconClassName="w-9 h-9 text-app-muted-fg" />
                  )}
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  className="sr-only"
                  onChange={(e) => {
                    void handlePickAvatar(e.target.files?.[0] ?? null);
                    e.target.value = '';
                  }}
                />
              </div>
              <div className="min-w-0 flex-1 space-y-2">
                <p className="text-xs font-semibold text-app-primary">Photo de profil</p>
                <p className="text-[11px] text-app-muted-fg leading-relaxed">
                  JPEG, PNG ou WebP. L’image est compressée automatiquement avant enregistrement.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="ui-btn-secondary text-xs !min-h-[40px]"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    Choisir une photo
                  </button>
                  {(avatarPreview || currentUser.avatarUrl) && !removeAvatar && (
                    <button
                      type="button"
                      onClick={() => {
                        setRemoveAvatar(true);
                        setAvatarDirty(true);
                        setAvatarPreview(null);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-[var(--status-error-border)] bg-app-card text-app-error hover:bg-[var(--status-error-bg)] min-h-[40px]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Retirer
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 text-xs">
              <div>
                <label htmlFor="acct-fullname" className="ui-label">
                  Nom complet *
                </label>
                <input
                  id="acct-fullname"
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  autoComplete="name"
                  className="ui-input"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="acct-email" className="ui-label">
                    E-mail
                  </label>
                  <input
                    id="acct-email"
                    type="email"
                    value={currentUser.email}
                    readOnly
                    className="ui-input bg-app-muted text-app-secondary font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="acct-role" className="ui-label">
                    Rôle
                  </label>
                  <input
                    id="acct-role"
                    type="text"
                    value={roleLabel}
                    readOnly
                    className="ui-input bg-app-muted text-app-secondary"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="acct-phone" className="ui-label">
                    Téléphone
                  </label>
                  <input
                    id="acct-phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    autoComplete="tel"
                    className="ui-input font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="acct-fn" className="ui-label">
                    Fonction
                  </label>
                  <input
                    id="acct-fn"
                    type="text"
                    value={functionTitle}
                    onChange={(e) => setFunctionTitle(e.target.value)}
                    className="ui-input"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="acct-scope" className="ui-label">
                  Périmètre
                </label>
                <input
                  id="acct-scope"
                  type="text"
                  value={currentUser.provinceScope}
                  readOnly
                  className="ui-input bg-app-muted text-app-secondary"
                />
              </div>
            </div>

            {profileError && (
              <p
                className="text-xs text-app-error bg-[var(--status-error-bg)] border border-[var(--status-error-border)] rounded-md px-3 py-2"
                role="alert"
              >
                {profileError}
              </p>
            )}

            <div className="flex justify-end">
              <button type="submit" disabled={profileBusy} className="ui-btn-primary text-xs !min-h-[40px]">
                {profileBusy ? 'Enregistrement…' : 'Enregistrer le profil'}
              </button>
            </div>
          </form>

          <div className="p-5 space-y-3 border-t border-app-border">
            <h3 className="text-xs font-bold uppercase tracking-wide text-app-primary">
              Préférences messagerie
            </h3>
            <p className="text-[11px] text-app-muted-fg leading-relaxed">
              Conservées localement sur cet appareil.
            </p>
            {(
              [
                ['soundEnabled', 'Sons de notification'],
                ['inAppNotifications', 'Notifications in-app'],
                ['unreadBadges', 'Badges non lus'],
                ['wallpaperVisible', 'Fond BCECO dans le chat'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex items-center gap-2 text-sm min-h-[40px]">
                <input
                  type="checkbox"
                  checked={Boolean(msgPrefs[key])}
                  onChange={(e) => {
                    const next = { ...msgPrefs, [key]: e.target.checked };
                    setMsgPrefs(next);
                    writeMessagingPreferences(next);
                  }}
                />
                {label}
              </label>
            ))}
            <label className="block text-sm">
              Échelle du texte
              <select
                className="ui-input mt-1 text-sm"
                value={msgPrefs.textScale}
                onChange={(e) => {
                  const next = {
                    ...msgPrefs,
                    textScale: e.target.value as MessagingPreferences['textScale'],
                  };
                  setMsgPrefs(next);
                  writeMessagingPreferences(next);
                }}
              >
                <option value="sm">Petite</option>
                <option value="md">Normale</option>
                <option value="lg">Grande</option>
              </select>
            </label>
            <label className="block text-sm">
              Thème
              <select
                className="ui-input mt-1 text-sm"
                value={msgPrefs.theme}
                onChange={(e) => {
                  const next = {
                    ...msgPrefs,
                    theme: e.target.value as MessagingPreferences['theme'],
                  };
                  setMsgPrefs(next);
                  writeMessagingPreferences(next);
                  document.documentElement.dataset.theme =
                    next.theme === 'system' ? '' : next.theme;
                }}
              >
                <option value="system">Système</option>
                <option value="light">Clair</option>
                <option value="dark">Sombre</option>
              </select>
            </label>
          </div>

          <form onSubmit={handleChangePassword} className="p-5 space-y-3.5">
            <div className="flex items-center gap-2 text-app-primary">
              <KeyRound className="w-4 h-4 shrink-0" />
              <h3 className="text-xs font-bold uppercase tracking-wide">Mot de passe</h3>
            </div>

            {!canChangePassword ? (
              <p className="text-[11px] text-app-muted-fg leading-relaxed">
                Connexion Google : le mot de passe se gère dans votre compte Google, pas dans cette
                application.
              </p>
            ) : (
              <>
                <p id="acct-pwd-constraints" className="text-[11px] text-app-muted-fg leading-relaxed">
                  Minimum {MIN_PASSWORD_LEN} caractères, avec majuscule, minuscule, chiffre et symbole.
                </p>
                <div className="space-y-3 text-xs">
                  <div>
                    <label htmlFor="acct-cur-pwd" className="ui-label">
                      Mot de passe actuel *
                    </label>
                    <input
                      id="acct-cur-pwd"
                      type="password"
                      required
                      autoComplete="current-password"
                      value={currentPassword}
                      onChange={(e) => {
                        setCurrentPassword(e.target.value);
                        setPasswordError(null);
                      }}
                      className="ui-input"
                    />
                  </div>
                  <div>
                    <label htmlFor="acct-new-pwd" className="ui-label">
                      Nouveau mot de passe *
                    </label>
                    <input
                      id="acct-new-pwd"
                      type="password"
                      required
                      minLength={MIN_PASSWORD_LEN}
                      autoComplete="new-password"
                      aria-describedby="acct-pwd-constraints"
                      value={newPassword}
                      onChange={(e) => {
                        setNewPassword(e.target.value);
                        setPasswordError(null);
                      }}
                      className="ui-input"
                    />
                  </div>
                  <div>
                    <label htmlFor="acct-confirm-pwd" className="ui-label">
                      Confirmer le nouveau mot de passe *
                    </label>
                    <input
                      id="acct-confirm-pwd"
                      type="password"
                      required
                      minLength={MIN_PASSWORD_LEN}
                      autoComplete="new-password"
                      aria-describedby="acct-pwd-constraints"
                      value={confirmPassword}
                      onChange={(e) => {
                        setConfirmPassword(e.target.value);
                        setPasswordError(null);
                      }}
                      className="ui-input"
                    />
                  </div>
                </div>

                {passwordError && (
                  <p
                    className="text-xs text-app-error bg-[var(--status-error-bg)] border border-[var(--status-error-border)] rounded-md px-3 py-2"
                    role="alert"
                  >
                    {passwordError}
                  </p>
                )}
                {passwordOk && (
                  <p
                    className="text-xs text-app-success bg-[var(--status-success-bg)] border border-[var(--status-success-border)] rounded-md px-3 py-2"
                    role="status"
                  >
                    Mot de passe mis à jour avec succès.
                  </p>
                )}

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={passwordBusy}
                    className="ui-btn-primary text-xs !min-h-[40px]"
                  >
                    {passwordBusy ? 'Modification…' : 'Changer le mot de passe'}
                  </button>
                </div>
              </>
            )}
          </form>
        </div>
      </div>
    </div>
  );
};
