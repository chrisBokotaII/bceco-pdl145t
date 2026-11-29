import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  Mail,
  MapPin,
  Phone,
  Plus,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { DRC_PROVINCES } from '../../domain/constants';
import { formatDateFr } from '../../domain/formatters';
import type { UserProfile } from '../../types/domain';
import { PageHeader } from '../common/PageHeader';

export const AgentsManagementView: React.FC = () => {
  const { users, projects, reports, createAgent, updateAgent, pushToast } = useApp();

  const [createOpen, setCreateOpen] = useState(false);
  const [editingAgent, setEditingAgent] = useState<UserProfile | null>(null);
  const [busy, setBusy] = useState(false);

  // Create form fields
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [functionTitle, setFunctionTitle] = useState('Agent de Terrain — Suivi-Évaluation');
  const [provinceScope, setProvinceScope] = useState('Haut-Katanga');
  const [password, setPassword] = useState('');

  // Edit form fields
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editFunction, setEditFunction] = useState('');
  const [editProvince, setEditProvince] = useState('');

  const agents = useMemo(
    () =>
      users
        .filter((u) => u.role === 'AGENT_TERRAIN')
        .sort((a, b) => a.fullName.localeCompare(b.fullName)),
    [users]
  );

  const agentStats = useMemo(() => {
    const map = new Map<
      string,
      { assignedCount: number; submittedCount: number; validatedCount: number; returnedCount: number }
    >();
    for (const ag of agents) {
      const assignedCount = projects.filter((p) => p.assignedAgentIds.includes(ag.id)).length;
      const agReports = reports.filter((r) => r.agentId === ag.id && r.status !== 'BROUILLON');
      map.set(ag.id, {
        assignedCount,
        submittedCount: agReports.length,
        validatedCount: agReports.filter((r) => r.status === 'VALIDE').length,
        returnedCount: agReports.filter((r) => r.status === 'RETOURNE').length,
      });
    }
    return map;
  }, [agents, projects, reports]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !email.trim()) return;
    const pwd = password.trim();
    if (pwd.length < 10) {
      pushToast('error', 'Mot de passe trop court', 'Le mot de passe initial doit contenir au moins 10 caractères.');
      return;
    }
    setBusy(true);
    try {
      await createAgent({
        fullName: fullName.trim(),
        email: email.trim().toLowerCase(),
        phone: phone.trim() || '+243 99 000 0000',
        functionTitle: functionTitle.trim(),
        provinceScope: provinceScope.trim(),
        password: pwd,
      });
      setCreateOpen(false);
      setFullName('');
      setEmail('');
      setPhone('');
      setPassword('');
    } catch (err) {
      pushToast(
        'error',
        'Création du compte impossible',
        err instanceof Error ? err.message : 'Erreur inconnue.'
      );
    } finally {
      setBusy(false);
    }
  };

  const openEditModal = (ag: UserProfile) => {
    setEditingAgent(ag);
    setEditName(ag.fullName);
    setEditPhone(ag.phone);
    setEditFunction(ag.functionTitle);
    setEditProvince(ag.provinceScope);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAgent) return;
    setBusy(true);
    try {
      await updateAgent(editingAgent.id, {
        fullName: editName.trim(),
        phone: editPhone.trim(),
        functionTitle: editFunction.trim(),
        provinceScope: editProvince.trim(),
      });
      setEditingAgent(null);
    } catch (err) {
      pushToast('error', 'Mise à jour impossible', err instanceof Error ? err.message : 'Erreur');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleActive = async (ag: UserProfile) => {
    setBusy(true);
    try {
      await updateAgent(ag.id, { isActive: !ag.isActive });
    } catch (err) {
      pushToast('error', 'Changement de statut impossible', err instanceof Error ? err.message : 'Erreur');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ui-page">
      <PageHeader
        eyebrow="Coordonnateur"
        title="Gestion des Agents de Terrain"
        subtitle="Création, suivi d’activité et activation/désactivation des comptes enquêteurs PDL-145T. Seul le rôle Agent de Terrain est créé depuis cet écran."
        actions={
          <button type="button" onClick={() => setCreateOpen(true)} className="ui-btn-primary">
            <Plus className="w-4 h-4" aria-hidden />
            <span>Créer un compte agent</span>
          </button>
        }
      />

      {agents.length === 0 ? (
        <div className="ui-empty text-sm text-app-secondary">
          <p className="font-semibold text-app-primary">Aucun agent de terrain enregistré.</p>
          <p className="mt-1">Créez un compte pour affecter des ouvrages et suivre l’activité terrain.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {agents.map((ag) => {
            const stats = agentStats.get(ag.id) ?? {
              assignedCount: 0,
              submittedCount: 0,
              validatedCount: 0,
              returnedCount: 0,
            };
            return (
              <article key={ag.id} className="ui-card ui-card-pad flex flex-col justify-between gap-4">
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-app-primary truncate">{ag.fullName}</h3>
                      <p className="text-xs text-app-muted-fg truncate">{ag.functionTitle}</p>
                    </div>
                    <span
                      className={`ui-chip shrink-0 ${
                        ag.isActive ? 'ui-chip-success' : 'ui-chip-error'
                      }`}
                    >
                      {ag.isActive ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden />
                          Actif
                        </>
                      ) : (
                        <>
                          <UserX className="w-3.5 h-3.5" aria-hidden />
                          Désactivé
                        </>
                      )}
                    </span>
                  </div>

                  <div className="space-y-1 text-xs text-app-secondary pt-1">
                    <div className="flex items-center gap-2">
                      <Mail className="w-3.5 h-3.5 text-app-muted-fg shrink-0" aria-hidden />
                      <span className="font-mono text-[11px] truncate">{ag.email}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Phone className="w-3.5 h-3.5 text-app-muted-fg shrink-0" aria-hidden />
                      <span className="font-mono text-[11px]">{ag.phone || 'Non renseigné'}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <MapPin className="w-3.5 h-3.5 text-app-muted-fg shrink-0" aria-hidden />
                      <span>Zone : {ag.provinceScope}</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-4 gap-2 pt-3 border-t border-app-border text-center">
                    <div>
                      <div className="text-sm font-bold font-mono text-app-brand">{stats.assignedCount}</div>
                      <div className="text-[10px] text-app-muted-fg">Chantiers</div>
                    </div>
                    <div>
                      <div className="text-sm font-bold font-mono text-app-primary">{stats.submittedCount}</div>
                      <div className="text-[10px] text-app-muted-fg">Fiches</div>
                    </div>
                    <div>
                      <div className="text-sm font-bold font-mono text-app-success">{stats.validatedCount}</div>
                      <div className="text-[10px] text-app-muted-fg">Validées</div>
                    </div>
                    <div>
                      <div className="text-sm font-bold font-mono text-app-error">{stats.returnedCount}</div>
                      <div className="text-[10px] text-app-muted-fg">Retournées</div>
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-app-border flex items-center justify-between gap-2 text-xs">
                  <span className="text-[11px] text-app-muted-fg font-mono">
                    Créé le {formatDateFr(ag.createdAt)}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openEditModal(ag)}
                      className="ui-btn-secondary"
                    >
                      <Edit3 className="w-3.5 h-3.5" aria-hidden />
                      Modifier
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleToggleActive(ag)}
                      className={ag.isActive ? 'ui-btn-danger' : 'ui-btn-accent'}
                    >
                      {ag.isActive ? (
                        <>
                          <UserX className="w-3.5 h-3.5" aria-hidden />
                          Désactiver
                        </>
                      ) : (
                        <>
                          <UserCheck className="w-3.5 h-3.5" aria-hidden />
                          Réactiver
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {createOpen && (
        <div className="fixed inset-0 z-50 bg-app-brand/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form
            onSubmit={handleCreate}
            className="ui-card max-w-lg w-full overflow-hidden shadow-xl"
          >
            <div className="px-5 py-3.5 bg-app-brand text-app-inverse flex items-center justify-between">
              <h3 className="text-sm font-bold">Nouveau compte Agent de Terrain</h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="Fermer"
                className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] -mr-2 rounded hover:bg-app-inverse/10"
              >
                <X className="w-5 h-5" aria-hidden />
              </button>
            </div>

            <div className="p-5 space-y-3.5 text-xs bg-app-card text-app-primary">
              <div>
                <label htmlFor="ag-name" className="ui-label">
                  Nom complet *
                </label>
                <input
                  id="ag-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Ex. : Jean-Luc Kabongo"
                  className="ui-input text-xs"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="ag-email" className="ui-label">
                    Adresse e-mail professionnelle *
                  </label>
                  <input
                    id="ag-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="agent4.demo@pd145t.test"
                    className="ui-input text-xs font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="ag-phone" className="ui-label">
                    Téléphone
                  </label>
                  <input
                    id="ag-phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+243 99 123 4567"
                    className="ui-input text-xs font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="ag-fn" className="ui-label">
                    Fonction
                  </label>
                  <input
                    id="ag-fn"
                    type="text"
                    value={functionTitle}
                    onChange={(e) => setFunctionTitle(e.target.value)}
                    className="ui-input text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="ag-prov" className="ui-label">
                    Province d’intervention
                  </label>
                  <select
                    id="ag-prov"
                    value={provinceScope}
                    onChange={(e) => setProvinceScope(e.target.value)}
                    className="ui-select text-xs"
                  >
                    {DRC_PROVINCES.map((p) => (
                      <option key={p.code} value={p.name}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="ag-pwd" className="ui-label">
                  Mot de passe initial (obligatoire, ≥ 10 caractères)
                </label>
                <input
                  id="ag-pwd"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={10}
                  maxLength={128}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="ui-input text-xs font-mono"
                />
              </div>
            </div>

            <div className="px-5 py-3 bg-app-muted border-t border-app-border flex justify-end gap-2">
              <button type="button" onClick={() => setCreateOpen(false)} className="ui-btn-secondary">
                Annuler
              </button>
              <button type="submit" disabled={busy} className="ui-btn-primary">
                {busy ? 'Création…' : 'Créer le compte agent'}
              </button>
            </div>
          </form>
        </div>
      )}

      {editingAgent && (
        <div className="fixed inset-0 z-50 bg-app-brand/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form
            onSubmit={handleSaveEdit}
            className="ui-card max-w-md w-full overflow-hidden shadow-xl"
          >
            <div className="px-5 py-3.5 bg-app-brand text-app-inverse flex items-center justify-between">
              <h3 className="text-sm font-bold">Modifier le profil agent</h3>
              <button
                type="button"
                onClick={() => setEditingAgent(null)}
                aria-label="Fermer"
                className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] -mr-2 rounded hover:bg-app-inverse/10"
              >
                <X className="w-5 h-5" aria-hidden />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs bg-app-card text-app-primary">
              <div>
                <label htmlFor="ed-name" className="ui-label">
                  Nom complet
                </label>
                <input
                  id="ed-name"
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="ui-input text-xs"
                />
              </div>
              <div>
                <label htmlFor="ed-phone" className="ui-label">
                  Téléphone
                </label>
                <input
                  id="ed-phone"
                  type="tel"
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  className="ui-input text-xs font-mono"
                />
              </div>
              <div>
                <label htmlFor="ed-fn" className="ui-label">
                  Fonction
                </label>
                <input
                  id="ed-fn"
                  type="text"
                  value={editFunction}
                  onChange={(e) => setEditFunction(e.target.value)}
                  className="ui-input text-xs"
                />
              </div>
              <div>
                <label htmlFor="ed-prov" className="ui-label">
                  Province d’intervention
                </label>
                <input
                  id="ed-prov"
                  type="text"
                  value={editProvince}
                  onChange={(e) => setEditProvince(e.target.value)}
                  className="ui-input text-xs"
                />
              </div>
            </div>
            <div className="px-5 py-3 bg-app-muted border-t border-app-border flex justify-end gap-2">
              <button type="button" onClick={() => setEditingAgent(null)} className="ui-btn-secondary">
                Annuler
              </button>
              <button type="submit" disabled={busy} className="ui-btn-primary">
                {busy ? 'Enregistrement…' : 'Enregistrer'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
