import type {
  AgentAssignment,
  AuditLog,
  ChatMessage,
  ConversationSummary,
  FieldReport,
  GeneratedReportRecord,
  MessageType,
  Project,
  ReportReview,
  SyncLog,
  UserProfile,
} from '../../types/domain';

export interface BootstrapPayload {
  users: UserProfile[];
  projects: Project[];
  assignments: AgentAssignment[];
  reports: FieldReport[];
  generatedReports: GeneratedReportRecord[];
  syncLogs: SyncLog[];
  auditLogs: AuditLog[];
}

export interface CreateAgentInput {
  fullName: string;
  email: string;
  phone: string;
  functionTitle: string;
  provinceScope: string;
  password?: string;
}

export interface UpdateAgentInput {
  fullName?: string;
  phone?: string;
  functionTitle?: string;
  provinceScope?: string;
  isActive?: boolean;
}

export interface UpdateOwnProfileInput {
  fullName?: string;
  phone?: string;
  functionTitle?: string;
  /** Pass `null` to remove the profile picture. */
  avatarUrl?: string | null;
}

export interface ChangeOwnPasswordInput {
  currentPassword: string;
  newPassword: string;
}

export interface CreateAssignmentsInput {
  agentId: string;
  projectIds: string[];
  startDate: string;
  notes: string;
}

export interface UploadPhotoInput {
  id: string;
  reportId: string;
  projectId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  caption: string;
  capturedAt: string;
  dataUrl: string;
  checksum?: string;
}

export interface UploadPhotoResult {
  photoId: string;
  remoteUrl: string;
  uploadedAt: string;
  deduplicated: boolean;
}

export interface SubmitReportResult {
  report: FieldReport;
  conflictDetected: boolean;
  duplicates: string[];
  idempotentReplay?: boolean;
}

export interface ReviewReportResult {
  report: FieldReport;
  review: ReportReview;
  project?: Project;
}

export interface SendChatMessageInput {
  clientMessageId: string;
  content: string;
  messageType?: MessageType;
  projectId?: string | null;
  replyToMessageId?: string | null;
  fieldReportId?: string | null;
  isUrgent?: boolean;
  requiresAcknowledgement?: boolean;
  attachments?: Array<{
    fileName: string;
    mimeType: string;
    dataUrl: string;
    durationMs?: number | null;
    caption?: string | null;
  }>;
}

export type MessagingPresenceInput = 'idle' | 'typing' | 'recording';

export interface OpenConversationInput {
  agentId?: string;
  projectId?: string | null;
}

/**
 * Interface de dépôt agnostique (Repository Pattern) découpant totalement
 * l'interface utilisateur de l'implémentation de persistance (Firebase Firestore vs Adaptateur Démo API).
 */
export interface DataRepository {
  readonly modeLabel: string;
  bootstrap(currentUser: UserProfile): Promise<BootstrapPayload>;
  createAgent(currentUser: UserProfile, input: CreateAgentInput): Promise<UserProfile>;
  updateAgent(currentUser: UserProfile, agentId: string, input: UpdateAgentInput): Promise<UserProfile>;
  importProjects(currentUser: UserProfile, projects: Project[]): Promise<Project[]>;
  createAssignments(currentUser: UserProfile, input: CreateAssignmentsInput): Promise<AgentAssignment[]>;
  reassignAssignment(
    currentUser: UserProfile,
    assignmentId: string,
    targetAgentId: string,
    notes: string
  ): Promise<{ closedAssignment: AgentAssignment; newAssignment: AgentAssignment }>;
  endAssignment(currentUser: UserProfile, assignmentId: string, notes: string): Promise<AgentAssignment>;
  uploadPhoto(currentUser: UserProfile, photo: UploadPhotoInput): Promise<UploadPhotoResult>;
  submitReport(
    currentUser: UserProfile,
    report: FieldReport,
    options?: { syncFromOffline?: boolean; clientSubmissionId?: string }
  ): Promise<SubmitReportResult>;
  reviewReport(
    currentUser: UserProfile,
    reportId: string,
    decision: 'EN_COURS_VERIFICATION' | 'VALIDE' | 'RETOURNE',
    comment: string
  ): Promise<ReviewReportResult>;
  recordGeneratedReport(
    currentUser: UserProfile,
    record: Omit<GeneratedReportRecord, 'id' | 'generatedBy' | 'generatedByName' | 'createdAt'>
  ): Promise<GeneratedReportRecord>;
  recordSyncLog(
    currentUser: UserProfile,
    log: Omit<SyncLog, 'id' | 'userId' | 'createdAt'>
  ): Promise<SyncLog>;
  listConversations(
    currentUser: UserProfile,
    opts?: { q?: string; unreadOnly?: boolean }
  ): Promise<ConversationSummary[]>;
  openConversation(
    currentUser: UserProfile,
    input: OpenConversationInput
  ): Promise<ConversationSummary>;
  listMessages(
    currentUser: UserProfile,
    conversationId: string,
    opts?: { limit?: number; before?: string }
  ): Promise<ChatMessage[]>;
  sendMessage(
    currentUser: UserProfile,
    conversationId: string,
    input: SendChatMessageInput
  ): Promise<{ message: ChatMessage; idempotentReplay?: boolean }>;
  markConversationRead(
    currentUser: UserProfile,
    conversationId: string
  ): Promise<{ unreadCount: number }>;
  getUnreadMessageCount(currentUser: UserProfile): Promise<number>;
  setConversationPresence(
    currentUser: UserProfile,
    conversationId: string,
    state: MessagingPresenceInput
  ): Promise<void>;
  getConversationPresence(
    currentUser: UserProfile,
    conversationId: string
  ): Promise<{ state: MessagingPresenceInput; updatedAt: string | null }>;
  reactToMessage(
    currentUser: UserProfile,
    messageId: string,
    emoji: string
  ): Promise<{ ok: boolean; removed: boolean; emoji: string }>;
  pinMessage(currentUser: UserProfile, messageId: string): Promise<void>;
  unpinMessage(currentUser: UserProfile, messageId: string): Promise<void>;
  starMessage(currentUser: UserProfile, messageId: string): Promise<{ starred: boolean }>;
  editMessage(
    currentUser: UserProfile,
    messageId: string,
    content: string
  ): Promise<{ message: import('../../types/domain').ChatMessage }>;
  deleteMessage(
    currentUser: UserProfile,
    messageId: string,
    scope: 'me' | 'everyone'
  ): Promise<void>;
  forwardMessage(
    currentUser: UserProfile,
    messageId: string,
    input: { targetConversationId: string; clientMessageId: string }
  ): Promise<{ message: import('../../types/domain').ChatMessage }>;
  listStarredMessages(
    currentUser: UserProfile
  ): Promise<
    Array<{
      id: string;
      messageId: string;
      conversationId: string;
      starredAt: string;
      peerName?: string;
      preview?: string;
      senderName?: string;
    }>
  >;
  searchMessages(
    currentUser: UserProfile,
    conversationId: string,
    opts: {
      q?: string;
      messageType?: string;
      from?: string;
      to?: string;
      limit?: number;
      before?: string;
    }
  ): Promise<{ messages: import('../../types/domain').ChatMessage[]; nextBefore?: string | null }>;
  acknowledgeMessage(currentUser: UserProfile, messageId: string): Promise<void>;
  markConversationUnread(currentUser: UserProfile, conversationId: string): Promise<void>;
  clearConversationForMe(currentUser: UserProfile, conversationId: string): Promise<void>;
  upsertMessagingPublicKey(publicKeySpki: string): Promise<void>;
  getMessagingPublicKey(userId: string): Promise<string | null>;
  listConversationKeyWraps(
    conversationId: string
  ): Promise<
    Array<{
      userId: string;
      wrap: { ephemeralPublicKey: string; iv: string; ciphertext: string };
    }>
  >;
  putConversationKeyWraps(
    conversationId: string,
    wraps: Array<{
      userId: string;
      wrap: { ephemeralPublicKey: string; iv: string; ciphertext: string };
    }>
  ): Promise<void>;
}
