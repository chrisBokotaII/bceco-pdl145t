import { eq } from 'drizzle-orm';
import { createDemoDataset } from '../data/demoSeed.ts';
import { getDb } from '../db/client.ts';
import {
  assignmentToInsert,
  fieldReportToInsert,
  projectToInsert,
} from '../db/mappers.ts';
import {
  assignments,
  auditLogs,
  fieldReports,
  generatedReports,
  projects,
  syncLogs,
  users,
} from '../db/schema.ts';
import { generateUniqueId } from '../domain/formatters.ts';
import { hashPassword } from './auth.ts';
import { allowsDemoSeed } from './env.ts';

const DEFAULT_DEMO_PASSWORDS: Record<string, string> = {
  'coordinateur.demo@pd145t.test': 'Demo2026!',
  'agent1.demo@pd145t.test': 'Demo2026!',
  'agent2.demo@pd145t.test': 'Demo2026!',
  'agent3.demo@pd145t.test': 'Demo2026!',
};

/**
 * Wipes demo rows and reloads the isolated demo dataset. Staging/dev only.
 */
export async function seedStagingDemoData(): Promise<{
  users: number;
  projects: number;
  assignments: number;
  reports: number;
}> {
  if (!allowsDemoSeed()) {
    throw Object.assign(new Error('Le seed démo est interdit hors staging/development.'), {
      status: 403,
    });
  }

  const db = getDb();
  const dataset = createDemoDataset();

  // Delete demo data only (preserve any non-demo rows if present)
  await db.delete(fieldReports).where(eq(fieldReports.isDemoData, true));
  await db.delete(assignments).where(eq(assignments.isDemoData, true));
  await db.delete(projects).where(eq(projects.isDemoData, true));
  await db.delete(generatedReports).where(eq(generatedReports.isDemoData, true));
  await db.delete(users).where(eq(users.isDemoData, true));

  const passwordHash = await hashPassword('Demo2026!');

  for (const u of dataset.users) {
    const email = u.email.toLowerCase();
    const pwd = DEFAULT_DEMO_PASSWORDS[email] ?? 'Demo2026!';
    const hash = pwd === 'Demo2026!' ? passwordHash : await hashPassword(pwd);
    await db.insert(users).values({
      id: u.id,
      email,
      fullName: u.fullName,
      role: u.role,
      phone: u.phone,
      functionTitle: u.functionTitle,
      provinceScope: u.provinceScope,
      avatarUrl: u.avatarUrl ?? null,
      passwordHash: hash,
      mustChangePassword: false,
      isActive: u.isActive,
      isDemoData: true,
      createdAt: new Date(u.createdAt),
      updatedAt: new Date(u.updatedAt),
    });
  }

  for (const p of dataset.projects) {
    await db.insert(projects).values({ ...projectToInsert({ ...p, isDemoData: true }) });
  }
  for (const a of dataset.assignments) {
    await db.insert(assignments).values({ ...assignmentToInsert({ ...a, isDemoData: true }) });
  }
  for (const r of dataset.reports) {
    await db.insert(fieldReports).values({
      ...fieldReportToInsert({ ...r, isDemoData: true }),
      clientSubmissionId: r.clientSubmissionId || null,
    });
  }
  for (const g of dataset.generatedReports) {
    await db.insert(generatedReports).values({
      id: g.id,
      title: g.title,
      periodicity: g.periodicity,
      periodLabel: g.periodLabel,
      format: g.format,
      dataScope: g.dataScope,
      filtersSummary: g.filtersSummary,
      generatedBy: g.generatedBy,
      generatedByName: g.generatedByName,
      projectCount: g.projectCount,
      reportCount: g.reportCount,
      averageTep: String(g.averageTep),
      averageTef: String(g.averageTef),
      isDemoData: true,
      createdAt: new Date(g.createdAt),
    });
  }
  for (const s of dataset.syncLogs) {
    await db.insert(syncLogs).values({
      id: s.id,
      userId: s.userId,
      syncedCount: s.syncedCount,
      failedCount: s.failedCount,
      conflictCount: s.conflictCount,
      summary: s.summary,
      createdAt: new Date(s.createdAt),
    });
  }
  for (const a of dataset.auditLogs) {
    await db.insert(auditLogs).values({
      id: a.id || generateUniqueId('AUD'),
      actorId: a.actorId,
      actorName: a.actorName,
      actorRole: a.actorRole,
      action: a.action,
      entityType: a.entityType,
      entityId: a.entityId,
      details: a.details,
      createdAt: new Date(a.createdAt),
    });
  }

  return {
    users: dataset.users.length,
    projects: dataset.projects.length,
    assignments: dataset.assignments.length,
    reports: dataset.reports.length,
  };
}
