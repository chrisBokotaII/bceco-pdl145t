import React, { useMemo, useState } from 'react';
import { Cloud, Database, Lock, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { AUDIT_ACTION_LABELS, USER_ROLE_LABELS } from '../../domain/constants';
import { formatDateTimeFr } from '../../domain/formatters';
import { PageHeader } from '../common/PageHeader';

export const AuditLogsView: React.FC = () => {
  const { auditLogs, syncLogs, authMode, firestoreReachable } = useApp();
  const [search, setSearch] = useState('');

  const filteredAuditLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...auditLogs]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .filter((log) => {
        if (!q) return true;
        return (
          log.actorName.toLowerCase().includes(q) ||
          log.action.toLowerCase().includes(q) ||
          log.entityType.toLowerCase().includes(q) ||
          log.entityId.toLowerCase().includes(q) ||
          log.details.toLowerCase().includes(q)
        );
      });
  }, [auditLogs, search]);

  const sortedSyncLogs = useMemo(
    () => [...syncLogs].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [syncLogs]
  );

  return (
    <div className="ui-page">
      <PageHeader
        eyebrow="Coordonnateur"
        title="Journal d’Audit, Synchronisation & Sécurité RBAC"
        subtitle="Traçabilité immuable des opérations administratives, des validations de fiches et des synchronisations hors ligne."
      />

      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="ui-card ui-card-pad space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-bold text-app-brand dark:text-app-accent">
            <Lock className="w-4 h-4 text-app-accent" aria-hidden />
            <span>Contrôle d’accès serveur (RBAC)</span>
          </div>
          <p className="text-xs text-app-secondary">
            Strictement deux rôles (Coordonnateur, Agent de Terrain). Chaque requête vérifie côté serveur le rôle et l’affectation active sur l’ouvrage avant lecture ou écriture.
          </p>
        </div>

        <div className="ui-card ui-card-pad space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-bold text-app-brand dark:text-app-accent">
            <Database className="w-4 h-4 text-app-success" aria-hidden />
            <span>Couche de persistance active</span>
          </div>
          <p className="text-xs text-app-secondary">
            Session en cours :{' '}
            <strong className="text-app-primary">
              {authMode === 'FIREBASE_AUTH'
                ? 'Firebase Auth + Cloud Firestore (règles déployées)'
                : 'Adaptateur Démo isolé (Express API + HMAC)'}
            </strong>
            . Cloud Firestore : {firestoreReachable ? 'accessible' : 'hors ligne'}.
          </p>
        </div>

        <div className="ui-card ui-card-pad space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-bold text-app-brand dark:text-app-accent">
            <ShieldCheck className="w-4 h-4 text-app-accent" aria-hidden />
            <span>Intégrité des données contractuelles</span>
          </div>
          <p className="text-xs text-app-secondary">
            Les 9 colonnes d’identification contractuelle de la Matrice Unique ne peuvent jamais être modifiées par les agents. Les validations n’actualisent que l’état terrain consolidé.
          </p>
        </div>
      </section>

      <section className="ui-card overflow-hidden">
        <div className="px-5 py-3.5 border-b border-app-border flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-app-primary">
              Journal d’audit opérationnel ({filteredAuditLogs.length})
            </h3>
            <p className="text-xs text-app-muted-fg">
              Affectations, validations, retours, créations de comptes et exports de rapports
            </p>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-app-muted-fg absolute left-3 top-1/2 -translate-y-1/2" aria-hidden />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher acteur, action, entité…"
              className="ui-input pl-9 text-xs"
              aria-label="Rechercher dans le journal d’audit"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-app-muted border-b border-app-border text-app-secondary uppercase tracking-wider text-[11px]">
                <th className="py-2.5 px-4 font-semibold">Horodatage</th>
                <th className="py-2.5 px-3 font-semibold">Acteur &amp; Rôle</th>
                <th className="py-2.5 px-3 font-semibold">Action</th>
                <th className="py-2.5 px-3 font-semibold">Entité</th>
                <th className="py-2.5 px-4 font-semibold">Détails</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {filteredAuditLogs.map((log) => (
                <tr key={log.id} className="hover:bg-app-muted">
                  <td className="py-2.5 px-4 font-mono text-app-secondary whitespace-nowrap">
                    {formatDateTimeFr(log.createdAt)}
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    <span className="font-semibold text-app-primary">{log.actorName}</span>
                    <span className="block text-[11px] text-app-muted-fg">
                      {USER_ROLE_LABELS[log.actorRole]}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 font-semibold text-app-brand whitespace-nowrap">
                    {AUDIT_ACTION_LABELS[log.action] ?? log.action}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-app-secondary whitespace-nowrap">
                    {log.entityType} · {log.entityId}
                  </td>
                  <td className="py-2.5 px-4 text-app-secondary max-w-md">{log.details}</td>
                </tr>
              ))}
              {filteredAuditLogs.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-app-muted-fg">
                    Aucune entrée d’audit correspondante.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="ui-card overflow-hidden">
        <div className="px-5 py-3.5 border-b border-app-border flex items-center gap-2">
          <RefreshCw className="w-4 h-4 text-app-brand" aria-hidden />
          <h3 className="text-sm font-bold text-app-primary">
            Historique des synchronisations terrain ({sortedSyncLogs.length})
          </h3>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-app-muted border-b border-app-border text-app-secondary uppercase tracking-wider text-[11px]">
                <th className="py-2.5 px-4 font-semibold">Date</th>
                <th className="py-2.5 px-3 font-semibold">Agent ID</th>
                <th className="py-2.5 px-3 font-semibold text-right">Confirmées</th>
                <th className="py-2.5 px-3 font-semibold text-right">Conflits</th>
                <th className="py-2.5 px-3 font-semibold text-right">Échecs</th>
                <th className="py-2.5 px-4 font-semibold">Résumé</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {sortedSyncLogs.map((s) => (
                <tr key={s.id} className="hover:bg-app-muted">
                  <td className="py-2.5 px-4 font-mono text-app-secondary whitespace-nowrap">
                    {formatDateTimeFr(s.createdAt)}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-app-secondary whitespace-nowrap">
                    <span className="inline-flex items-center gap-1">
                      <Cloud className="w-3.5 h-3.5 text-app-accent" aria-hidden />
                      {s.userId}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono font-semibold text-app-success">
                    {s.syncedCount}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono font-semibold text-app-warning">
                    {s.conflictCount}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono font-semibold text-app-error">
                    {s.failedCount}
                  </td>
                  <td className="py-2.5 px-4 text-app-secondary">{s.summary}</td>
                </tr>
              ))}
              {sortedSyncLogs.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-app-muted-fg">
                    Aucun événement de synchronisation enregistré.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
