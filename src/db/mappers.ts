import type {
  AgentAssignment,
  AuditLog,
  ChatMessage,
  ConversationSummary,
  FieldReport,
  GeneratedReportRecord,
  MessageAttachment,
  MessageDeliveryStatus,
  MessageType,
  Project,
  ProjectReceptions,
  SyncLog,
  UserProfile,
  UserRole,
} from '../types/domain.ts';
import type {
  DbAssignment,
  DbConversation,
  DbFieldReport,
  DbMessage,
  DbMessageAttachment,
  DbProject,
  DbUser,
} from './schema.ts';

function num(v: string | number | null | undefined): number {
  if (v == null) return 0;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

function iso(d: Date | string | null | undefined): string | undefined {
  if (!d) return undefined;
  if (d instanceof Date) return d.toISOString();
  return String(d);
}

export function toUserProfile(row: DbUser): UserProfile {
  return {
    id: row.id,
    email: row.email,
    fullName: row.fullName,
    role: row.role as UserRole,
    phone: row.phone,
    functionTitle: row.functionTitle,
    provinceScope: row.provinceScope,
    avatarUrl: row.avatarUrl ?? undefined,
    mustChangePassword: Boolean(row.mustChangePassword),
    isActive: row.isActive,
    isDemoData: row.isDemoData,
    createdAt: iso(row.createdAt)!,
    updatedAt: iso(row.updatedAt)!,
  };
}

export function toProject(row: DbProject): Project {
  return {
    id: row.id,
    matrixNumber: row.matrixNumber,
    contractor: row.contractor,
    province: row.province,
    territory: row.territory,
    infrastructureType: row.infrastructureType as Project['infrastructureType'],
    projectName: row.projectName,
    sectorChiefdom: row.sectorChiefdom,
    locality: row.locality,
    contractStatus: row.contractStatus as Project['contractStatus'],
    startDate: row.startDate,
    definitiveReceptionDeadline: row.definitiveReceptionDeadline,
    referenceCoords: { lat: row.referenceLat, lng: row.referenceLng },
    baselineDate: row.baselineDate,
    baselineStatus: row.baselineStatus as Project['baselineStatus'],
    baselineTep: num(row.baselineTep),
    baselineTef: num(row.baselineTef),
    currentStatus: row.currentStatus as Project['currentStatus'],
    latestPeriodRealization: row.latestPeriodRealization,
    latestExecutionStages: (row.latestExecutionStages ?? []) as Project['latestExecutionStages'],
    currentTep: num(row.currentTep),
    currentTef: num(row.currentTef),
    currentGap: num(row.currentGap),
    latestConstraintsSummary: row.latestConstraintsSummary,
    latestConstraintCategories: (row.latestConstraintCategories ??
      []) as Project['latestConstraintCategories'],
    hasUnresolvedConstraints: row.hasUnresolvedConstraints,
    hasCriticalConstraint: row.hasCriticalConstraint,
    latestImpactsSummary: row.latestImpactsSummary,
    receptions: (row.receptions ?? {}) as unknown as ProjectReceptions,
    latestObservation: row.latestObservation,
    assignedAgentIds: row.assignedAgentIds ?? [],
    lastValidatedReportId: row.lastValidatedReportId ?? undefined,
    lastValidatedAt: iso(row.lastValidatedAt),
    isDemoData: row.isDemoData,
    createdAt: iso(row.createdAt)!,
    updatedAt: iso(row.updatedAt)!,
  };
}

export function toAssignment(row: DbAssignment): AgentAssignment {
  return {
    id: row.id,
    agentId: row.agentId,
    agentName: row.agentName,
    projectId: row.projectId,
    projectMatrixNumber: row.projectMatrixNumber,
    projectName: row.projectName,
    startDate: row.startDate,
    endDate: row.endDate,
    status: row.status as AgentAssignment['status'],
    assignedBy: row.assignedBy,
    assignedByName: row.assignedByName,
    notes: row.notes,
    reassignedToAgentId: row.reassignedToAgentId ?? undefined,
    isDemoData: row.isDemoData,
    createdAt: iso(row.createdAt)!,
    updatedAt: iso(row.updatedAt)!,
  };
}

export function toFieldReport(row: DbFieldReport): FieldReport {
  return {
    id: row.id,
    projectId: row.projectId,
    matrixNumber: row.matrixNumber,
    agentId: row.agentId,
    agentName: row.agentName,
    assignmentId: row.assignmentId,
    status: row.status as FieldReport['status'],
    syncStatus: row.syncStatus as FieldReport['syncStatus'],
    syncConflictReason: row.syncConflictReason ?? undefined,
    clientSubmissionId: row.clientSubmissionId ?? undefined,
    potentialDuplicateOf: row.potentialDuplicateOf ?? [],
    version: row.version,
    periodKey: row.periodKey,
    periodicity: row.periodicity as FieldReport['periodicity'],
    collectionDate: row.collectionDate,
    currentTep: num(row.currentTep),
    currentTef: num(row.currentTef),
    identification: row.identification as unknown as FieldReport['identification'],
    progress: row.progress as unknown as FieldReport['progress'],
    constraints: row.constraints as unknown as FieldReport['constraints'],
    receptions: row.receptions as unknown as FieldReport['receptions'],
    signature: row.signature as unknown as FieldReport['signature'],
    reviews: (row.reviews ?? []) as FieldReport['reviews'],
    versionHistory: (row.versionHistory ?? []) as FieldReport['versionHistory'],
    createdAt: iso(row.createdAt)!,
    updatedAt: iso(row.updatedAt)!,
    submittedAt: iso(row.submittedAt),
    validatedAt: iso(row.validatedAt),
    lastSyncedAt: iso(row.lastSyncedAt),
    isDemoData: row.isDemoData,
  };
}

export function projectToInsert(p: Project) {
  return {
    id: p.id,
    matrixNumber: p.matrixNumber,
    contractor: p.contractor,
    province: p.province,
    territory: p.territory,
    infrastructureType: p.infrastructureType,
    projectName: p.projectName,
    sectorChiefdom: p.sectorChiefdom,
    locality: p.locality,
    contractStatus: p.contractStatus,
    startDate: p.startDate,
    definitiveReceptionDeadline: p.definitiveReceptionDeadline,
    referenceLat: p.referenceCoords.lat,
    referenceLng: p.referenceCoords.lng,
    baselineDate: p.baselineDate,
    baselineStatus: p.baselineStatus,
    baselineTep: String(p.baselineTep),
    baselineTef: String(p.baselineTef),
    currentStatus: p.currentStatus,
    latestPeriodRealization: p.latestPeriodRealization,
    latestExecutionStages: p.latestExecutionStages,
    currentTep: String(p.currentTep),
    currentTef: String(p.currentTef),
    currentGap: String(p.currentGap),
    latestConstraintsSummary: p.latestConstraintsSummary,
    latestConstraintCategories: p.latestConstraintCategories,
    hasUnresolvedConstraints: p.hasUnresolvedConstraints,
    hasCriticalConstraint: p.hasCriticalConstraint,
    latestImpactsSummary: p.latestImpactsSummary,
    receptions: p.receptions as unknown as Record<string, unknown>,
    latestObservation: p.latestObservation,
    assignedAgentIds: p.assignedAgentIds,
    lastValidatedReportId: p.lastValidatedReportId ?? null,
    lastValidatedAt: p.lastValidatedAt ? new Date(p.lastValidatedAt) : null,
    isDemoData: p.isDemoData,
    createdAt: new Date(p.createdAt),
    updatedAt: new Date(p.updatedAt),
  };
}

export function assignmentToInsert(a: AgentAssignment) {
  return {
    id: a.id,
    agentId: a.agentId,
    agentName: a.agentName,
    projectId: a.projectId,
    projectMatrixNumber: a.projectMatrixNumber,
    projectName: a.projectName,
    startDate: a.startDate,
    endDate: a.endDate,
    status: a.status,
    assignedBy: a.assignedBy,
    assignedByName: a.assignedByName,
    notes: a.notes,
    reassignedToAgentId: a.reassignedToAgentId ?? null,
    isDemoData: a.isDemoData,
    createdAt: new Date(a.createdAt),
    updatedAt: new Date(a.updatedAt),
  };
}

export function fieldReportToInsert(r: FieldReport) {
  return {
    id: r.id,
    projectId: r.projectId,
    matrixNumber: r.matrixNumber,
    agentId: r.agentId,
    agentName: r.agentName,
    assignmentId: r.assignmentId,
    status: r.status,
    syncStatus: r.syncStatus,
    syncConflictReason: r.syncConflictReason ?? null,
    clientSubmissionId: r.clientSubmissionId ?? null,
    potentialDuplicateOf: r.potentialDuplicateOf,
    version: r.version,
    periodKey: r.periodKey,
    periodicity: r.periodicity,
    collectionDate: r.collectionDate,
    currentTep: String(r.currentTep),
    currentTef: String(r.currentTef),
    identification: r.identification as unknown as Record<string, unknown>,
    progress: r.progress as unknown as Record<string, unknown>,
    constraints: r.constraints as unknown as Record<string, unknown>,
    receptions: r.receptions as unknown as Record<string, unknown>,
    signature: r.signature as unknown as Record<string, unknown>,
    reviews: r.reviews,
    versionHistory: r.versionHistory,
    submittedAt: r.submittedAt ? new Date(r.submittedAt) : null,
    validatedAt: r.validatedAt ? new Date(r.validatedAt) : null,
    lastSyncedAt: r.lastSyncedAt ? new Date(r.lastSyncedAt) : null,
    isDemoData: r.isDemoData,
    createdAt: new Date(r.createdAt),
    updatedAt: new Date(r.updatedAt),
  };
}

export function toSyncLog(row: {
  id: string;
  userId: string;
  syncedCount: number;
  failedCount: number;
  conflictCount: number;
  summary: string;
  createdAt: Date;
}): SyncLog {
  return {
    id: row.id,
    userId: row.userId,
    syncedCount: row.syncedCount,
    failedCount: row.failedCount,
    conflictCount: row.conflictCount,
    summary: row.summary,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toAuditLog(row: {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
  createdAt: Date;
}): AuditLog {
  return {
    id: row.id,
    actorId: row.actorId,
    actorName: row.actorName,
    actorRole: row.actorRole as UserRole,
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    details: row.details,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toGeneratedReport(row: {
  id: string;
  title: string;
  periodicity: string;
  periodLabel: string;
  format: string;
  dataScope: string;
  filtersSummary: string;
  generatedBy: string;
  generatedByName: string;
  projectCount: number;
  reportCount: number;
  averageTep: string;
  averageTef: string;
  isDemoData: boolean;
  createdAt: Date;
}): GeneratedReportRecord {
  return {
    id: row.id,
    title: row.title,
    periodicity: row.periodicity as GeneratedReportRecord['periodicity'],
    periodLabel: row.periodLabel,
    format: row.format as GeneratedReportRecord['format'],
    dataScope: row.dataScope as GeneratedReportRecord['dataScope'],
    filtersSummary: row.filtersSummary,
    generatedBy: row.generatedBy,
    generatedByName: row.generatedByName,
    projectCount: row.projectCount,
    reportCount: row.reportCount,
    averageTep: num(row.averageTep),
    averageTef: num(row.averageTef),
    isDemoData: row.isDemoData,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toMessageAttachment(
  row: DbMessageAttachment,
  contentUrl: string
): MessageAttachment {
  return {
    id: row.id,
    messageId: row.messageId,
    fileName: row.fileName,
    mimeType: row.mimeType,
    fileSize: row.fileSize,
    contentUrl,
    durationMs: row.durationMs ?? null,
    caption: (row as { caption?: string | null }).caption ?? null,
    createdAt: iso(row.createdAt)!,
  };
}

export function resolveMessageDeliveryStatus(row: {
  deliveryStatus?: string | null;
  deliveredAt?: Date | string | null;
  readAt?: Date | string | null;
}): MessageDeliveryStatus {
  if (row.readAt) return 'READ';
  if (row.deliveryStatus === 'READ') return 'READ';
  if (row.deliveryStatus === 'FAILED') return 'FAILED';
  if (row.deliveredAt || row.deliveryStatus === 'DELIVERED') return 'DELIVERED';
  return 'SENT';
}

export function toChatMessage(
  row: DbMessage,
  attachments: MessageAttachment[] = [],
  extras?: {
    senderName?: string;
    projectLabel?: string | null;
    replyTo?: ChatMessage['replyTo'];
    reactions?: ChatMessage['reactions'];
    pinned?: boolean;
    pinInfo?: ChatMessage['pinInfo'];
    starredByMe?: boolean;
    fieldReportLabel?: string | null;
    acknowledgement?: ChatMessage['acknowledgement'];
  }
): ChatMessage {
  const deleted = Boolean(row.deletedForEveryoneAt);
  return {
    id: row.id,
    conversationId: row.conversationId,
    senderId: row.senderId,
    senderRole: row.senderRole as UserRole,
    senderName: extras?.senderName,
    messageType: row.messageType as MessageType,
    content: deleted ? '' : row.content,
    clientMessageId: row.clientMessageId,
    projectId: row.projectId ?? null,
    projectLabel: extras?.projectLabel ?? null,
    createdAt: iso(row.createdAt)!,
    updatedAt: iso(row.updatedAt)!,
    sentAt: iso(row.sentAt)!,
    deliveredAt: iso(row.deliveredAt) ?? null,
    readAt: iso(row.readAt) ?? null,
    deliveryStatus: resolveMessageDeliveryStatus(row),
    attachments: deleted ? [] : attachments,
    replyToMessageId: row.replyToMessageId ?? null,
    replyTo: extras?.replyTo ?? null,
    forwardedFromMessageId: row.forwardedFromMessageId ?? null,
    forwardedFromSenderName: row.forwardedFromSenderName ?? null,
    editedAt: iso(row.editedAt) ?? null,
    deletedForEveryone: deleted,
    pinned: extras?.pinned ?? false,
    pinInfo: extras?.pinInfo ?? null,
    starredByMe: extras?.starredByMe ?? false,
    reactions: extras?.reactions ?? [],
    isUrgent: Boolean((row as { isUrgent?: boolean }).isUrgent),
    fieldReportId: (row as { fieldReportId?: string | null }).fieldReportId ?? null,
    fieldReportLabel: extras?.fieldReportLabel ?? null,
    requiresAcknowledgement: Boolean(
      (row as { requiresAcknowledgement?: boolean }).requiresAcknowledgement
    ),
    acknowledgement: extras?.acknowledgement ?? null,
  };
}

export function conversationPeer(
  row: DbConversation,
  viewer: UserProfile
): { peerId: string; peerRole: UserRole } {
  if (viewer.role === 'COORDINATEUR') {
    return { peerId: row.agentId, peerRole: 'AGENT_TERRAIN' };
  }
  return { peerId: row.coordinatorId, peerRole: 'COORDINATEUR' };
}

export function toConversationSummary(
  row: DbConversation,
  viewer: UserProfile,
  peer: UserProfile,
  extras: {
    unreadCount: number;
    lastMessagePreview?: string;
    lastMessageSenderId?: string;
    hasAttachment?: boolean;
    projectLabel?: string | null;
    hasUrgent?: boolean;
  }
): ConversationSummary {
  const { peerId, peerRole } = conversationPeer(row, viewer);
  return {
    id: row.id,
    agentId: row.agentId,
    coordinatorId: row.coordinatorId,
    projectId: row.projectId ?? null,
    createdAt: iso(row.createdAt)!,
    updatedAt: iso(row.updatedAt)!,
    lastMessageAt: iso(row.lastMessageAt) ?? null,
    peerId,
    peerName: peer.fullName,
    peerRole,
    peerAvatarUrl: peer.avatarUrl,
    peerProvinceScope: peer.provinceScope,
    lastMessagePreview: extras.lastMessagePreview,
    lastMessageSenderId: extras.lastMessageSenderId,
    unreadCount: extras.unreadCount,
    hasAttachment: extras.hasAttachment,
    projectLabel: extras.projectLabel ?? null,
    hasUrgent: extras.hasUrgent ?? false,
  };
}
