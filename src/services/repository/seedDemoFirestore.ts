/**
 * Firestore demo seed — Firebase/dev path only.
 * Dynamically imported so Production Neon builds omit demoSeed from the client graph.
 */
import { doc, writeBatch } from 'firebase/firestore';
import { createDemoDataset } from '../../data/demoSeed';
import { generateUniqueId } from '../../domain/formatters';
import type { UserProfile } from '../../types/domain';
import { db, handleFirestoreError, OperationType } from '../firebase/firebaseClient';

function stripUndefined<T extends Record<string, unknown>>(obj: T): T {
  const result: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) result[k] = v;
  }
  return result as T;
}

export async function seedDemoDataToFirestore(coordinator: UserProfile): Promise<void> {
  const demo = createDemoDataset();
  const batch = writeBatch(db);

  for (const u of demo.users) {
    if (u.id === coordinator.id) continue;
    batch.set(doc(db, 'users', u.id), stripUndefined(u as unknown as Record<string, unknown>));
  }
  for (const p of demo.projects) {
    batch.set(doc(db, 'projects', p.id), stripUndefined(p as unknown as Record<string, unknown>));
  }
  for (const a of demo.assignments) {
    batch.set(
      doc(db, 'agent_assignments', a.id),
      stripUndefined({ ...a, assignedBy: coordinator.id } as unknown as Record<string, unknown>)
    );
  }
  for (const r of demo.reports) {
    batch.set(doc(db, 'field_reports', r.id), stripUndefined(r as unknown as Record<string, unknown>));
  }
  for (const g of demo.generatedReports) {
    batch.set(
      doc(db, 'generated_reports', g.id),
      stripUndefined({ ...g, generatedBy: coordinator.id } as unknown as Record<string, unknown>)
    );
  }

  const auditId = generateUniqueId('AUD');
  batch.set(doc(db, 'audit_logs', auditId), {
    id: auditId,
    actorId: coordinator.id,
    actorName: coordinator.fullName,
    actorRole: coordinator.role,
    action: 'INITIALISATION_DEMO_FIRESTORE',
    entityType: 'SYSTEME',
    entityId: 'SEED-DEMO',
    details: `Peuplement initial du jeu de données de démonstration dans Cloud Firestore (${demo.projects.length} ouvrages, ${demo.reports.length} fiches).`,
    createdAt: new Date().toISOString(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'projects');
  }
}
