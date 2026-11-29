# UI/UX Audit & Polish — BCECO / PDL-145T (2026-11-29)

## Verdict

Refinement pass delivered a cohesive institutional design for coordinator desktop workflows and agent smartphone use. Visual QA was performed on a live localhost session (rendered screenshots), not inferred from tests alone. Automated checks pass; residual dark-mode brand-text contrast and incomplete state-matrix coverage remain documented below.

---

## Completed items

| Area | Status |
|------|--------|
| Design system (`theme-tokens.css`, `ui-primitives.css`) | Done |
| PageHeader, OfflineSyncBanner, StatusBadge (icon + label) | Done |
| Coordinator dashboard hierarchy | Done |
| Responsive project register (desktop dense table + mobile cards) | Done |
| Sticky N° column contrast (dark: accent text on card bg) | Done |
| Assignment workload KPIs, unassigned clarity, history tabs | Done |
| Multi-site monitoring KPI strip + comparison chrome | Done |
| Reports / exports action hierarchy (structures unchanged) | Done |
| Agents management + audit page tokenization | Done |
| Field report wizard + agent Accueil / sync indicators | Done |
| Coordinator nav: bottom tabs through tablet; top nav from `xl` | Done |
| French plural accessible names (single string expressions) | Done |
| Residual slate/hex → tokens (register modals, agent views, reporting) | Done (majority) |

## Partially completed items

| Area | Notes |
|------|--------|
| Dark mode full sweep | Major screens tokenized; `text-app-brand` alone still fails on dark cards (needs `dark:text-app-accent`). Fixed on register sticky/cards and audit card titles; other call sites may remain. |
| Assignment agent picker | UX ready; demo session showed “Aucun agent actif disponible” when agent user list empty — data/env, not layout. |
| Reports history empty state | Present; 0 archived exports in QA session — empty state visible, not deeply restyled. |
| Login / account settings dialogs | Inherit tokens; not re-audited viewport-by-viewport this pass. |
| Agent smartphone full matrix | Agent layouts polished in code; this visual QA session was coordinator-authenticated. |

## Outstanding items / remaining risks

1. **Systemic dark brand text** — Consider a dedicated `text-app-brand-fg` token so navy backgrounds and readable brand text diverge in dark mode without dual classes everywhere.
2. **Automated visual regression** — Not implemented (no Percy/Playwright screenshot suite).
3. **Loading / empty / error matrices** — Not every screen×state×viewport combination was forced; normal-data states were the primary inspection target.
4. **Touch targets** — Generally ≥44px on mobile cards/nav; some dense desktop table actions remain compact by design.
5. **Chart dark readability** — Dashboard charts remount with theme; not exhaustively inspected at every viewport.
6. **Export button wrap at ~1024** — Export chip row wraps; usable but dense.

---

## Visual QA evidence (rendered)

Session: `http://localhost:3000/` as Coordonnateur (Jean-Baptiste Mukendi). Screenshots under Cursor browser-screenshots.

### Screens inspected

| Screen | Light | Dark | Notes |
|--------|-------|------|-------|
| Dashboard | ✓ (prior) | ✓ 390px | KPI grid, bottom nav, priorities |
| Registre (mobile cards) | — | ✓ 390px | Name, location, contractor, status, TEP/TEF, actions |
| Registre (desktop table) | ✓ 1440 | ✓ 1024 / 1440 | Sticky N° readable after accent fix |
| Affectations | ✓ 1440 | — | Workload KPIs (4 non affectés / 20 actives) |
| Rapports / multi-sites | ✓ 360 / 1024 / 1440 | — | Filters, export row, KPI strip |
| Agents | — | ✓ 1440 | Cards, Actif badge, KPIs, actions |
| Audit | — | ✓ 1440 | Info cards + journal (brand title contrast fixed) |

### Viewports tested

| Width | Mode | Result |
|-------|------|--------|
| 360 | Light | Reporting filters stack cleanly; no H-overflow |
| 390 | Dark | Dashboard + register cards OK |
| 430 | — | Not separately captured (covered by 390 pattern) |
| 768 | — | Not separately captured this pass |
| 1024 | Light | Top nav hidden; bottom nav shown — **no header scrollbar** (fixed) |
| 1440 | Light + Dark | Top nav complete; dense register OK |
| 1920 | — | Same layout max-width 1520; not separately captured |

### Light / dark coverage

- Theme switch verified via `localStorage` `bceco_pdl145t_theme_v1` + reload and class toggle.
- Tokens: `--surface-*`, `--text-*`, status chips preserved semantically (no CSS inversion).

---

## Accessibility findings

| Check | Finding |
|-------|---------|
| Keyboard / focus | Interactive controls use native buttons/inputs; focus rings from primitives |
| Semantic HTML | PageHeader headings; register `region`; nav `aria-label`s; dialogs `role="dialog"` |
| Form labels | Reporting / assignment fields labeled (`ui-label` / `htmlFor`) |
| Details/summary filters | Dashboard filters use disclosure pattern |
| Status | StatusBadge = icon + text (not colour alone) |
| Screen-reader plurals | Fixed split text nodes → single template strings in ReportingEngineView |
| Reduced motion | `usePrefersReducedMotion` gates layout motion indicators |
| Contrast | Dark `text-app-brand` on cards was FAIL; mitigated on register + audit titles |
| Touch targets | Mobile nav ≥54px; card actions min-h targets |

---

## Regression protection

| Check | Result |
|-------|--------|
| `npm run lint` (`tsc --noEmit`) | PASS |
| `npm test` | **23/23 PASS** (8 suites) |
| `npm run build:api` | PASS |
| `npm run build` | PASS (chunk size warning only; no new deps) |

Preserved: Vite + React SPA, Express `/api`, Neon Postgres, IndexedDB sync, DataRepository, photo privacy, authz, report workflow, export payloads/permissions.

---

## Files changed (this polish pass — principal)

**Layouts / chrome**
- `src/components/layout/CoordinatorLayout.tsx` — `xl` top nav; bottom nav through tablet
- `src/components/coordinator/ProjectRegisterView.tsx` — mobile cards; sticky/detail/modals tokens; dark accent N°
- `src/components/coordinator/ReportingEngineView.tsx` — tokens + plural a11y strings
- `src/components/coordinator/AuditLogsView.tsx` — dark brand titles
- `src/components/coordinator/AssignmentsView.tsx`, `AgentsManagementView.tsx`, `SubmissionsReviewView.tsx` — prior polish retained
- Agent: `FieldReportForm`, `AgentProjectsView`, `AgentSyncView`, `AgentReportsHistoryView`, `AgentRoadmapView`, `InteractiveLocationPicker`
- Common: `SignaturePad` (classes only); shared primitives unchanged structurally

**Docs**
- `docs/UI_UX_AUDIT.md` (this file)

**Dependencies:** none added or removed.

---

## Final summary

### Pages completed / improved
Dashboard, Registre (responsive), Affectations, Agents, Validation fiches (prior), Rapports multi-sites, Audit, Agent Accueil / fiche / sync (prior).

### Components improved
PageHeader, StatusBadge, OfflineSyncBanner, ui-table/cards/KPIs, coordinator nav, register mobile cards, assignment workload strip, multi-site KPI strip.

### Tests executed
Lint, 23 unit/security/export/offline tests, API bundle build, frontend production build — all pass.

### Actual visual QA
Rendered and inspected coordinator screens at 360 / 390 / 1024 / 1440 in light and/or dark as tabulated above. Evidence files include `qa-register-1440-dark-sticky.png`, `qa-reporting-1440-light.png`, `qa-agents-1440-dark.png`, and live browser captures from the QA session.

### Remaining work
Dark brand-text token split; fuller empty/loading/error matrix; agent-role visual QA pass; optional automated screenshot CI. **Do not treat the platform as “UI-complete” solely because tests pass** — residual contrast call sites and incomplete viewport×state coverage remain.
