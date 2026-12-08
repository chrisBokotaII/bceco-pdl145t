import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

/** Application users (profile + credentials). */
export const users = pgTable(
  'users',
  {
    id: text('id').primaryKey(),
    email: text('email').notNull(),
    fullName: text('full_name').notNull(),
    role: text('role').notNull(),
    phone: text('phone').notNull().default(''),
    functionTitle: text('function_title').notNull().default(''),
    provinceScope: text('province_scope').notNull().default(''),
    avatarUrl: text('avatar_url'),
    passwordHash: text('password_hash').notNull(),
    /** When true, authenticated user may only call me/logout/password-change until cleared. */
    mustChangePassword: boolean('must_change_password').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    isDemoData: boolean('is_demo_data').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('users_email_uidx').on(t.email),
    index('users_role_idx').on(t.role),
    index('users_demo_idx').on(t.isDemoData),
  ]
);

/** Opaque API sessions (Bearer token). */
export const sessions = pgTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('sessions_token_hash_uidx').on(t.tokenHash),
    index('sessions_user_idx').on(t.userId),
    index('sessions_expires_idx').on(t.expiresAt),
  ]
);

/** Official project register (Matrice Unique). */
export const projects = pgTable(
  'projects',
  {
    id: text('id').primaryKey(),
    matrixNumber: text('matrix_number').notNull(),
    contractor: text('contractor').notNull(),
    province: text('province').notNull(),
    territory: text('territory').notNull(),
    infrastructureType: text('infrastructure_type').notNull(),
    projectName: text('project_name').notNull(),
    sectorChiefdom: text('sector_chiefdom').notNull(),
    locality: text('locality').notNull().default(''),
    contractStatus: text('contract_status').notNull(),
    startDate: text('start_date').notNull(),
    definitiveReceptionDeadline: text('definitive_reception_deadline').notNull(),
    referenceLat: real('reference_lat').notNull().default(0),
    referenceLng: real('reference_lng').notNull().default(0),
    baselineDate: text('baseline_date').notNull().default(''),
    baselineStatus: text('baseline_status').notNull(),
    baselineTep: numeric('baseline_tep', { precision: 6, scale: 2 }).notNull().default('0'),
    baselineTef: numeric('baseline_tef', { precision: 6, scale: 2 }).notNull().default('0'),
    currentStatus: text('current_status').notNull(),
    latestPeriodRealization: text('latest_period_realization').notNull().default(''),
    latestExecutionStages: jsonb('latest_execution_stages').notNull().$type<string[]>().default([]),
    currentTep: numeric('current_tep', { precision: 6, scale: 2 }).notNull().default('0'),
    currentTef: numeric('current_tef', { precision: 6, scale: 2 }).notNull().default('0'),
    currentGap: numeric('current_gap', { precision: 6, scale: 2 }).notNull().default('0'),
    latestConstraintsSummary: text('latest_constraints_summary').notNull().default(''),
    latestConstraintCategories: jsonb('latest_constraint_categories')
      .notNull()
      .$type<string[]>()
      .default([]),
    hasUnresolvedConstraints: boolean('has_unresolved_constraints').notNull().default(false),
    hasCriticalConstraint: boolean('has_critical_constraint').notNull().default(false),
    latestImpactsSummary: text('latest_impacts_summary').notNull().default(''),
    receptions: jsonb('receptions').notNull().$type<Record<string, unknown>>().default({}),
    latestObservation: text('latest_observation').notNull().default(''),
    assignedAgentIds: jsonb('assigned_agent_ids').notNull().$type<string[]>().default([]),
    lastValidatedReportId: text('last_validated_report_id'),
    lastValidatedAt: timestamp('last_validated_at', { withTimezone: true }),
    isDemoData: boolean('is_demo_data').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('projects_matrix_uidx').on(t.matrixNumber),
    index('projects_province_idx').on(t.province),
    index('projects_demo_idx').on(t.isDemoData),
  ]
);

export const assignments = pgTable(
  'assignments',
  {
    id: text('id').primaryKey(),
    agentId: text('agent_id')
      .notNull()
      .references(() => users.id),
    agentName: text('agent_name').notNull(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    projectMatrixNumber: text('project_matrix_number').notNull(),
    projectName: text('project_name').notNull(),
    startDate: text('start_date').notNull(),
    endDate: text('end_date'),
    status: text('status').notNull(),
    assignedBy: text('assigned_by').notNull(),
    assignedByName: text('assigned_by_name').notNull(),
    notes: text('notes').notNull().default(''),
    reassignedToAgentId: text('reassigned_to_agent_id'),
    isDemoData: boolean('is_demo_data').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('assignments_agent_status_idx').on(t.agentId, t.status),
    index('assignments_project_idx').on(t.projectId),
  ]
);

export const fieldReports = pgTable(
  'field_reports',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id),
    matrixNumber: text('matrix_number').notNull(),
    agentId: text('agent_id')
      .notNull()
      .references(() => users.id),
    agentName: text('agent_name').notNull(),
    assignmentId: text('assignment_id').notNull(),
    status: text('status').notNull(),
    syncStatus: text('sync_status').notNull(),
    syncConflictReason: text('sync_conflict_reason'),
    clientSubmissionId: text('client_submission_id'),
    potentialDuplicateOf: jsonb('potential_duplicate_of').notNull().$type<string[]>().default([]),
    version: integer('version').notNull().default(1),
    periodKey: text('period_key').notNull(),
    periodicity: text('periodicity').notNull(),
    collectionDate: text('collection_date').notNull(),
    currentTep: numeric('current_tep', { precision: 6, scale: 2 }).notNull().default('0'),
    currentTef: numeric('current_tef', { precision: 6, scale: 2 }).notNull().default('0'),
    identification: jsonb('identification').notNull().$type<Record<string, unknown>>(),
    progress: jsonb('progress').notNull().$type<Record<string, unknown>>(),
    constraints: jsonb('constraints').notNull().$type<Record<string, unknown>>(),
    receptions: jsonb('receptions').notNull().$type<Record<string, unknown>>(),
    signature: jsonb('signature').notNull().$type<Record<string, unknown>>(),
    reviews: jsonb('reviews').notNull().$type<unknown[]>().default([]),
    versionHistory: jsonb('version_history').notNull().$type<unknown[]>().default([]),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    validatedAt: timestamp('validated_at', { withTimezone: true }),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
    isDemoData: boolean('is_demo_data').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('field_reports_agent_status_idx').on(t.agentId, t.status),
    index('field_reports_project_idx').on(t.projectId),
    index('field_reports_period_idx').on(t.periodKey),
    uniqueIndex('field_reports_client_submission_uidx').on(t.clientSubmissionId),
  ]
);

export const photos = pgTable(
  'photos',
  {
    id: text('id').primaryKey(),
    reportId: text('report_id'),
    projectId: text('project_id').references(() => projects.id),
    agentId: text('agent_id')
      .notNull()
      .references(() => users.id),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull().default(0),
    checksum: text('checksum'),
    blobUrl: text('blob_url').notNull(),
    caption: text('caption').notNull().default(''),
    capturedAt: text('captured_at'),
    uploadedAt: timestamp('uploaded_at', { withTimezone: true }).notNull().defaultNow(),
    isDemoData: boolean('is_demo_data').notNull().default(false),
  },
  (t) => [
    index('photos_report_idx').on(t.reportId),
    index('photos_agent_idx').on(t.agentId),
    index('photos_project_idx').on(t.projectId),
  ]
);

export const generatedReports = pgTable('generated_reports', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  periodicity: text('periodicity').notNull(),
  periodLabel: text('period_label').notNull(),
  format: text('format').notNull(),
  dataScope: text('data_scope').notNull(),
  filtersSummary: text('filters_summary').notNull().default(''),
  generatedBy: text('generated_by').notNull(),
  generatedByName: text('generated_by_name').notNull(),
  projectCount: integer('project_count').notNull().default(0),
  reportCount: integer('report_count').notNull().default(0),
  averageTep: numeric('average_tep', { precision: 6, scale: 2 }).notNull().default('0'),
  averageTef: numeric('average_tef', { precision: 6, scale: 2 }).notNull().default('0'),
  recipe: jsonb('recipe').$type<Record<string, unknown>>(),
  blobUrl: text('blob_url'),
  isDemoData: boolean('is_demo_data').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const syncLogs = pgTable(
  'sync_logs',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    syncedCount: integer('synced_count').notNull().default(0),
    failedCount: integer('failed_count').notNull().default(0),
    conflictCount: integer('conflict_count').notNull().default(0),
    summary: text('summary').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('sync_logs_user_idx').on(t.userId)]
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: text('id').primaryKey(),
    actorId: text('actor_id').notNull(),
    actorName: text('actor_name').notNull(),
    actorRole: text('actor_role').notNull(),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    details: text('details').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('audit_logs_created_idx').on(t.createdAt)]
);

/** Private Agent ↔ Coordinator conversation (exactly one pair). */
export const conversations = pgTable(
  'conversations',
  {
    id: text('id').primaryKey(),
    agentId: text('agent_id')
      .notNull()
      .references(() => users.id),
    coordinatorId: text('coordinator_id')
      .notNull()
      .references(() => users.id),
    projectId: text('project_id').references(() => projects.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    lastMessageAt: timestamp('last_message_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('conversations_agent_coord_uidx').on(t.agentId, t.coordinatorId),
    index('conversations_agent_idx').on(t.agentId),
    index('conversations_coord_idx').on(t.coordinatorId),
    index('conversations_last_msg_idx').on(t.lastMessageAt),
  ]
);

export const messages = pgTable(
  'messages',
  {
    id: text('id').primaryKey(),
    conversationId: text('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    senderId: text('sender_id')
      .notNull()
      .references(() => users.id),
    senderRole: text('sender_role').notNull(),
    messageType: text('message_type').notNull().default('TEXT'),
    content: text('content').notNull().default(''),
    clientMessageId: text('client_message_id').notNull(),
    projectId: text('project_id').references(() => projects.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp('sent_at', { withTimezone: true }).notNull().defaultNow(),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    readAt: timestamp('read_at', { withTimezone: true }),
    deliveryStatus: text('delivery_status').notNull().default('SENT'),
    // Self-FK enforced in SQL migration (drizzle circular ref avoided here).
    replyToMessageId: text('reply_to_message_id'),
    forwardedFromMessageId: text('forwarded_from_message_id'),
    forwardedFromSenderName: text('forwarded_from_sender_name'),
    editedAt: timestamp('edited_at', { withTimezone: true }),
    deletedForEveryoneAt: timestamp('deleted_for_everyone_at', { withTimezone: true }),
    isUrgent: boolean('is_urgent').notNull().default(false),
    fieldReportId: text('field_report_id').references(() => fieldReports.id, {
      onDelete: 'set null',
    }),
    requiresAcknowledgement: boolean('requires_acknowledgement').notNull().default(false),
  },
  (t) => [
    uniqueIndex('messages_client_msg_uidx').on(t.senderId, t.clientMessageId),
    index('messages_conversation_created_idx').on(t.conversationId, t.createdAt),
    index('messages_unread_idx').on(t.conversationId, t.readAt),
    index('messages_reply_to_idx').on(t.replyToMessageId),
    index('messages_field_report_idx').on(t.fieldReportId),
  ]
);

export const messageAttachments = pgTable(
  'message_attachments',
  {
    id: text('id').primaryKey(),
    messageId: text('message_id')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    fileSize: integer('file_size').notNull().default(0),
    storageKey: text('storage_key').notNull(),
    durationMs: integer('duration_ms'),
    caption: text('caption'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('message_attachments_message_idx').on(t.messageId)]
);

export const messageReactions = pgTable(
  'message_reactions',
  {
    id: text('id').primaryKey(),
    messageId: text('message_id')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    emoji: text('emoji').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('message_reactions_user_msg_uidx').on(t.messageId, t.userId),
    index('message_reactions_message_idx').on(t.messageId),
  ]
);

export const messagePins = pgTable(
  'message_pins',
  {
    id: text('id').primaryKey(),
    conversationId: text('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    messageId: text('message_id')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    pinnedBy: text('pinned_by')
      .notNull()
      .references(() => users.id),
    pinnedAt: timestamp('pinned_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('message_pins_conv_msg_uidx').on(t.conversationId, t.messageId),
    index('message_pins_conversation_idx').on(t.conversationId),
  ]
);

export const messageStars = pgTable(
  'message_stars',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    messageId: text('message_id')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    conversationId: text('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    starredAt: timestamp('starred_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('message_stars_user_msg_uidx').on(t.userId, t.messageId),
    index('message_stars_user_idx').on(t.userId),
  ]
);

export const messageEditHistory = pgTable(
  'message_edit_history',
  {
    id: text('id').primaryKey(),
    messageId: text('message_id')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    previousContent: text('previous_content').notNull(),
    editedBy: text('edited_by')
      .notNull()
      .references(() => users.id),
    editedAt: timestamp('edited_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('message_edit_history_message_idx').on(t.messageId)]
);

export const messageDeletesForMe = pgTable(
  'message_deletes_for_me',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    messageId: text('message_id')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    deletedAt: timestamp('deleted_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.messageId] })]
);

export const messageAcknowledgements = pgTable(
  'message_acknowledgements',
  {
    id: text('id').primaryKey(),
    messageId: text('message_id')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    conversationId: text('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    requestedBy: text('requested_by')
      .notNull()
      .references(() => users.id),
    requiredFrom: text('required_from')
      .notNull()
      .references(() => users.id),
    acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }),
    acknowledgedBy: text('acknowledged_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('message_acknowledgements_msg_uidx').on(t.messageId),
    index('message_acknowledgements_required_idx').on(t.requiredFrom, t.acknowledgedAt),
  ]
);

export const messagingAuditLog = pgTable(
  'messaging_audit_log',
  {
    id: text('id').primaryKey(),
    conversationId: text('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    messageId: text('message_id').references(() => messages.id, { onDelete: 'set null' }),
    actorId: text('actor_id')
      .notNull()
      .references(() => users.id),
    action: text('action').notNull(),
    metadataJson: text('metadata_json'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('messaging_audit_conversation_idx').on(t.conversationId, t.createdAt),
    index('messaging_audit_actor_idx').on(t.actorId, t.createdAt),
  ]
);

/** Ephemeral typing/recording presence — TTL by updated_at, never chat history. */
export const messagingPresence = pgTable(
  'messaging_presence',
  {
    conversationId: text('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    state: text('state').notNull().default('idle'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.conversationId, t.userId] }),
    index('messaging_presence_updated_idx').on(t.updatedAt),
  ]
);

/** ECDH P-256 public identity keys for E2E messaging (SPKI base64). */
export const messagingUserKeys = pgTable('messaging_user_keys', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  publicKeySpki: text('public_key_spki').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Per-participant wrapped AES conversation keys (ciphertext only). */
export const conversationKeyWraps = pgTable(
  'conversation_key_wraps',
  {
    conversationId: text('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    ephemeralPublicKey: text('ephemeral_public_key').notNull(),
    iv: text('iv').notNull(),
    ciphertext: text('ciphertext').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.conversationId, t.userId] }),
    index('conversation_key_wraps_user_idx').on(t.userId),
  ]
);

export type DbUser = typeof users.$inferSelect;
export type DbProject = typeof projects.$inferSelect;
export type DbAssignment = typeof assignments.$inferSelect;
export type DbFieldReport = typeof fieldReports.$inferSelect;
export type DbConversation = typeof conversations.$inferSelect;
export type DbMessage = typeof messages.$inferSelect;
export type DbMessageAttachment = typeof messageAttachments.$inferSelect;
export type DbMessagingPresence = typeof messagingPresence.$inferSelect;
