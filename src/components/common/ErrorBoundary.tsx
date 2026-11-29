import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: error?.message || 'Erreur inattendue de l’application.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('BCECO App ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      let displayDetail = this.state.errorMessage;
      try {
        const parsed = JSON.parse(this.state.errorMessage);
        if (parsed?.operationType && parsed?.error) {
          displayDetail = `Opération Firestore (${parsed.operationType} sur ${parsed.path || 'collection'}) refusée : ${parsed.error}`;
        }
      } catch {
        // non-JSON message
      }

      return (
        <div className="min-h-screen bg-app-page flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-app-card border border-app-border rounded-lg p-6 space-y-4">
            <div className="flex items-center gap-3 text-app-error">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h1 className="text-lg font-semibold text-app-primary">
                Incident technique détecté
              </h1>
            </div>
            <p className="text-sm text-app-secondary leading-relaxed">
              Une erreur a interrompu l’affichage de cette vue. Vos brouillons enregistrés localement dans IndexedDB restent intacts.
            </p>
            <div className="bg-app-muted border border-app-border rounded p-3 text-xs font-mono text-app-secondary break-words">
              {displayDetail}
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="ui-btn-primary"
            >
              <RotateCcw className="w-4 h-4" />
              Recharger l’application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
