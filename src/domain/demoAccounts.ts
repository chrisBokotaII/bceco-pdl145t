/** Staging/dev-only demo account directory. Do not import from Production login path. */
export const DEMO_ACCOUNTS_DISPLAY = [
  {
    label: 'Coordonnateur National (Démo)',
    role: 'COORDINATEUR' as const,
    email: 'coordinateur.demo@pd145t.test',
    passwordHint: 'Demo2026!',
    scope: 'Registre national (24 ouvrages), Affectations, Validation, Rapports Excel/CSV/PDF',
  },
  {
    label: 'Agent de Terrain 1 — P. Kalumba (Démo)',
    role: 'AGENT_TERRAIN' as const,
    email: 'agent1.demo@pd145t.test',
    passwordHint: 'Demo2026!',
    scope: 'Haut-Katanga & Lualaba — 8 chantiers affectés',
  },
  {
    label: 'Agent de Terrain 2 — C. Mwamba (Démo)',
    role: 'AGENT_TERRAIN' as const,
    email: 'agent2.demo@pd145t.test',
    passwordHint: 'Demo2026!',
    scope: 'Haut-Lomami & Haut-Katanga — 7 chantiers affectés',
  },
  {
    label: 'Agent de Terrain 3 — D. Kasongo (Démo)',
    role: 'AGENT_TERRAIN' as const,
    email: 'agent3.demo@pd145t.test',
    passwordHint: 'Demo2026!',
    scope: 'Tanganyika, Kasaï-Central & Kongo-Central — 5 chantiers affectés',
  },
];
