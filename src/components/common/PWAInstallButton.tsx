import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';

interface Props {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<Props> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`inline-flex items-center justify-center gap-2 font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
          compact
            ? 'px-2.5 py-1.5 text-xs bg-app-accent text-app-inverse border-app-accent hover:brightness-110'
            : 'px-3.5 py-2 text-xs bg-app-card text-app-brand border-app-border-strong hover:bg-app-muted'
        }`}
      >
        <Download className="w-3.5 h-3.5" />
        <span>Installer l’application</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-app-brand bg-app-card border border-app-border-strong rounded-md hover:bg-app-muted whitespace-nowrap shrink-0"
        >
          <Smartphone className="w-3.5 h-3.5" />
          <span>Installer sur iOS</span>
        </button>

        {showIOSGuide && (
          <div className="ui-dialog-overlay">
            <div className="ui-dialog-panel max-w-sm p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-app-primary">
                  Installer sur iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1 text-app-muted-fg hover:text-app-primary"
                  aria-label="Fermer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="text-sm text-app-secondary space-y-2 list-decimal pl-5">
                <li>Appuyez sur le bouton <strong>Partager</strong> dans la barre de navigation Safari.</li>
                <li>Faites défiler et choisissez <strong>Sur l’écran d’accueil</strong>.</li>
                <li>Confirmez pour activer l’accès hors ligne terrain.</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="ui-btn-primary w-full"
              >
                Fermer
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
