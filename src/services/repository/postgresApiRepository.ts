/**
 * Neon Postgres-backed API client against `/api/v1/*` (+ `/api/auth/*`).
 * Same DataRepository contract as the demo adapter — offline sync unchanged.
 */
import type { ReportingFilterParams } from '../../domain/reportingEngine';
import type { CsvExportVariant } from '../export/reportExporter';
import type {
  AgentAssignment,
  ChatMessage,
  ConversationSummary,
  ExportFormat,
  FieldReport,
  GeneratedReportRecord,
  Project,
  SyncLog,
  UserProfile,
} from '../../types/domain';
import type {
  BootstrapPayload,
  ChangeOwnPasswordInput,
  CreateAgentInput,
  CreateAssignmentsInput,
  DataRepository,
  OpenConversationInput,
  ReviewReportResult,
  SendChatMessageInput,
  SubmitReportResult,
  UpdateAgentInput,
  UpdateOwnProfileInput,
  UploadPhotoInput,
  UploadPhotoResult,
} from './types';

export class PostgresApiRepository implements DataRepository {
  readonly modeLabel = 'Neon Postgres (API /api/v1)';
  private token: string;

  constructor(token: string) {
    this.token = token;
  }

  private async request<T>(url: string, init?: RequestInit): Promise<T> {
    const res = await fetch(url, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.token}`,
        ...(init?.headers || {}),
      },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Erreur serveur (${res.status})`);
    }
    return data as T;
  }

  async bootstrap(): Promise<BootstrapPayload> {
    return this.request<BootstrapPayload>('/api/v1/bootstrap');
  }

  async createAgent(_currentUser: UserProfile, input: CreateAgentInput): Promise<UserProfile> {
    const res = await this.request<{ agent: UserProfile }>('/api/v1/agents', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return res.agent;
  }

  async updateAgent(
    _currentUser: UserProfile,
    agentId: string,
    input: UpdateAgentInput
  ): Promise<UserProfile> {
    const res = await this.request<{ agent: UserProfile }>(`/api/v1/agents/${agentId}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
    return res.agent;
  }

  async importProjects(_currentUser: UserProfile, projects: Project[]): Promise<Project[]> {
    const res = await this.request<{ projects: Project[] }>('/api/v1/projects/import', {
      method: 'POST',
      body: JSON.stringify({ projects }),
    });
    return res.projects;
  }

  async createAssignments(
    _currentUser: UserProfile,
    input: CreateAssignmentsInput
  ): Promise<AgentAssignment[]> {
    const res = await this.request<{ assignments: AgentAssignment[] }>('/api/v1/assignments', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return res.assignments;
  }

  async reassignAssignment(
    _currentUser: UserProfile,
    assignmentId: string,
    targetAgentId: string,
    notes: string
  ): Promise<{ closedAssignment: AgentAssignment; newAssignment: AgentAssignment }> {
    return this.request(`/api/v1/assignments/${assignmentId}/reassign`, {
      method: 'POST',
      body: JSON.stringify({ targetAgentId, notes }),
    });
  }

  async endAssignment(
    _currentUser: UserProfile,
    assignmentId: string,
    notes: string
  ): Promise<AgentAssignment> {
    const res = await this.request<{ assignment: AgentAssignment }>(
      `/api/v1/assignments/${assignmentId}/end`,
      {
        method: 'POST',
        body: JSON.stringify({ notes }),
      }
    );
    return res.assignment;
  }

  async uploadPhoto(_currentUser: UserProfile, photo: UploadPhotoInput): Promise<UploadPhotoResult> {
    return this.request<UploadPhotoResult>('/api/v1/uploads/photos', {
      method: 'POST',
      body: JSON.stringify({
        photoId: photo.id,
        reportId: photo.reportId,
        projectId: photo.projectId,
        fileName: photo.fileName,
        mimeType: photo.mimeType,
        sizeBytes: photo.sizeBytes,
        caption: photo.caption,
        capturedAt: photo.capturedAt,
        dataUrl: photo.dataUrl,
        checksum: photo.checksum,
      }),
    });
  }

  async submitReport(
    _currentUser: UserProfile,
    report: FieldReport,
    options?: { syncFromOffline?: boolean; clientSubmissionId?: string }
  ): Promise<SubmitReportResult> {
    return this.request<SubmitReportResult>('/api/v1/reports', {
      method: 'POST',
      body: JSON.stringify({
        report,
        syncFromOffline: Boolean(options?.syncFromOffline),
        clientSubmissionId: options?.clientSubmissionId ?? report.clientSubmissionId,
      }),
    });
  }

  async reviewReport(
    _currentUser: UserProfile,
    reportId: string,
    decision: 'EN_COURS_VERIFICATION' | 'VALIDE' | 'RETOURNE',
    comment: string
  ): Promise<ReviewReportResult> {
    return this.request<ReviewReportResult>(`/api/v1/reports/${reportId}/review`, {
      method: 'POST',
      body: JSON.stringify({ decision, comment }),
    });
  }

  async recordGeneratedReport(
    _currentUser: UserProfile,
    record: Omit<GeneratedReportRecord, 'id' | 'generatedBy' | 'generatedByName' | 'createdAt'>
  ): Promise<GeneratedReportRecord> {
    const res = await this.request<{ generatedReport: GeneratedReportRecord }>(
      '/api/v1/generated-reports',
      {
        method: 'POST',
        body: JSON.stringify(record),
      }
    );
    return res.generatedReport;
  }

  async recordSyncLog(
    _currentUser: UserProfile,
    log: Omit<SyncLog, 'id' | 'userId' | 'createdAt'>
  ): Promise<SyncLog> {
    const res = await this.request<{ syncLog: SyncLog }>('/api/v1/sync-logs', {
      method: 'POST',
      body: JSON.stringify(log),
    });
    return res.syncLog;
  }

  async exportConsolidatedReport(input: {
    format: ExportFormat;
    csvVariant?: CsvExportVariant;
    isRoadmap?: boolean;
    params: ReportingFilterParams;
  }): Promise<{ blob: Blob; fileName: string; generatedReportId: string | null }> {
    const res = await fetch('/api/v1/reporting/export', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.token}`,
      },
      body: JSON.stringify(input),
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `Échec d'export serveur (${res.status}).`);
    }
    const blob = await res.blob();
    const headerName = res.headers.get('X-Export-Filename');
    const disp = res.headers.get('Content-Disposition') || '';
    const match = /filename="([^"]+)"/i.exec(disp);
    const ext = input.format === 'EXCEL' ? 'xlsx' : input.format === 'CSV' ? 'csv' : 'pdf';
    const fileName = headerName || match?.[1] || `BCECO_PDL145T_Export.${ext}`;
    return {
      blob,
      fileName,
      generatedReportId: res.headers.get('X-Generated-Report-Id'),
    };
  }

  async downloadArchivedReport(reportId: string): Promise<{ blob: Blob; fileName: string }> {
    const res = await fetch(`/api/v1/generated-reports/${encodeURIComponent(reportId)}/download`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${this.token}`,
      },
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `Échec du téléchargement d'archive (${res.status}).`);
    }
    const blob = await res.blob();
    const headerName = res.headers.get('X-Export-Filename');
    const disp = res.headers.get('Content-Disposition') || '';
    const match = /filename="([^"]+)"/i.exec(disp);
    return {
      blob,
      fileName: headerName || match?.[1] || `${reportId}.pdf`,
    };
  }

  async listConversations(
    _currentUser: UserProfile,
    opts?: { q?: string; unreadOnly?: boolean }
  ): Promise<ConversationSummary[]> {
    const params = new URLSearchParams();
    if (opts?.q) params.set('q', opts.q);
    if (opts?.unreadOnly) params.set('unread', '1');
    const qs = params.toString();
    const res = await this.request<{ conversations: ConversationSummary[] }>(
      `/api/v1/messages/conversations${qs ? `?${qs}` : ''}`
    );
    return res.conversations;
  }

  async openConversation(
    _currentUser: UserProfile,
    input: OpenConversationInput
  ): Promise<ConversationSummary> {
    const res = await this.request<{ conversation: ConversationSummary }>(
      '/api/v1/messages/conversations',
      { method: 'POST', body: JSON.stringify(input) }
    );
    return res.conversation;
  }

  async listMessages(
    _currentUser: UserProfile,
    conversationId: string,
    opts?: { limit?: number; before?: string }
  ): Promise<ChatMessage[]> {
    const params = new URLSearchParams();
    if (opts?.limit) params.set('limit', String(opts.limit));
    if (opts?.before) params.set('before', opts.before);
    const qs = params.toString();
    const res = await this.request<{ messages: ChatMessage[] }>(
      `/api/v1/messages/conversations/${encodeURIComponent(conversationId)}/messages${qs ? `?${qs}` : ''}`
    );
    return res.messages;
  }

  async sendMessage(
    _currentUser: UserProfile,
    conversationId: string,
    input: SendChatMessageInput
  ): Promise<{ message: ChatMessage; idempotentReplay?: boolean }> {
    return this.request(`/api/v1/messages/conversations/${encodeURIComponent(conversationId)}/messages`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  async markConversationRead(
    _currentUser: UserProfile,
    conversationId: string
  ): Promise<{ unreadCount: number }> {
    return this.request(`/api/v1/messages/conversations/${encodeURIComponent(conversationId)}/read`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  }

  async getUnreadMessageCount(_currentUser: UserProfile): Promise<number> {
    const res = await this.request<{ unreadCount: number }>('/api/v1/messages/unread-count');
    return res.unreadCount;
  }

  async setConversationPresence(
    _currentUser: UserProfile,
    conversationId: string,
    state: 'idle' | 'typing' | 'recording'
  ): Promise<void> {
    await this.request(`/api/v1/messages/conversations/${encodeURIComponent(conversationId)}/presence`, {
      method: 'POST',
      body: JSON.stringify({ state }),
    });
  }

  async getConversationPresence(
    _currentUser: UserProfile,
    conversationId: string
  ): Promise<{ state: 'idle' | 'typing' | 'recording'; updatedAt: string | null }> {
    return this.request(
      `/api/v1/messages/conversations/${encodeURIComponent(conversationId)}/presence`
    );
  }

  async reactToMessage(_currentUser: UserProfile, messageId: string, emoji: string) {
    return this.request<{ ok: boolean; removed: boolean; emoji: string }>(
      `/api/v1/messages/${encodeURIComponent(messageId)}/react`,
      { method: 'POST', body: JSON.stringify({ emoji }) }
    );
  }

  async pinMessage(_currentUser: UserProfile, messageId: string): Promise<void> {
    await this.request(`/api/v1/messages/${encodeURIComponent(messageId)}/pin`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  }

  async unpinMessage(_currentUser: UserProfile, messageId: string): Promise<void> {
    await this.request(`/api/v1/messages/${encodeURIComponent(messageId)}/pin`, {
      method: 'DELETE',
    });
  }

  async starMessage(_currentUser: UserProfile, messageId: string) {
    return this.request<{ starred: boolean }>(
      `/api/v1/messages/${encodeURIComponent(messageId)}/star`,
      { method: 'POST', body: JSON.stringify({}) }
    );
  }

  async editMessage(_currentUser: UserProfile, messageId: string, content: string) {
    return this.request<{ message: import('../../types/domain').ChatMessage }>(
      `/api/v1/messages/${encodeURIComponent(messageId)}`,
      { method: 'PATCH', body: JSON.stringify({ content }) }
    );
  }

  async deleteMessage(
    _currentUser: UserProfile,
    messageId: string,
    scope: 'me' | 'everyone'
  ): Promise<void> {
    await this.request(`/api/v1/messages/${encodeURIComponent(messageId)}/delete`, {
      method: 'POST',
      body: JSON.stringify({ scope }),
    });
  }

  async forwardMessage(
    _currentUser: UserProfile,
    messageId: string,
    input: { targetConversationId: string; clientMessageId: string }
  ) {
    return this.request<{ message: import('../../types/domain').ChatMessage }>(
      `/api/v1/messages/${encodeURIComponent(messageId)}/forward`,
      { method: 'POST', body: JSON.stringify(input) }
    );
  }

  async listStarredMessages(_currentUser: UserProfile) {
    const res = await this.request<{
      stars: Array<{ id: string; messageId: string; conversationId: string; starredAt: string }>;
    }>('/api/v1/messages/stars');
    return res.stars;
  }

  async searchMessages(
    _currentUser: UserProfile,
    conversationId: string,
    opts: {
      q?: string;
      messageType?: string;
      from?: string;
      to?: string;
      limit?: number;
      before?: string;
    }
  ) {
    const params = new URLSearchParams();
    if (opts.q) params.set('q', opts.q);
    if (opts.messageType) params.set('messageType', opts.messageType);
    if (opts.from) params.set('from', opts.from);
    if (opts.to) params.set('to', opts.to);
    if (opts.limit) params.set('limit', String(opts.limit));
    if (opts.before) params.set('before', opts.before);
    const qs = params.toString();
    return this.request<{
      messages: import('../../types/domain').ChatMessage[];
      nextBefore?: string | null;
    }>(
      `/api/v1/messages/conversations/${encodeURIComponent(conversationId)}/search${qs ? `?${qs}` : ''}`
    );
  }

  async acknowledgeMessage(_currentUser: UserProfile, messageId: string): Promise<void> {
    await this.request(`/api/v1/messages/${encodeURIComponent(messageId)}/acknowledge`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  }

  async markConversationUnread(_currentUser: UserProfile, conversationId: string): Promise<void> {
    await this.request(
      `/api/v1/messages/conversations/${encodeURIComponent(conversationId)}/unread`,
      { method: 'POST', body: JSON.stringify({}) }
    );
  }

  async clearConversationForMe(_currentUser: UserProfile, conversationId: string): Promise<void> {
    await this.request(
      `/api/v1/messages/conversations/${encodeURIComponent(conversationId)}/clear`,
      { method: 'POST', body: JSON.stringify({}) }
    );
  }

  async upsertMessagingPublicKey(publicKeySpki: string): Promise<void> {
    await this.request('/api/v1/messages/e2e/keys/me', {
      method: 'PUT',
      body: JSON.stringify({ publicKeySpki }),
    });
  }

  async getMessagingPublicKey(userId: string): Promise<string | null> {
    const res = await this.request<{ publicKeySpki: string | null }>(
      `/api/v1/messages/e2e/keys/${encodeURIComponent(userId)}`
    );
    return res.publicKeySpki;
  }

  async listConversationKeyWraps(conversationId: string) {
    const res = await this.request<{
      wraps: Array<{
        userId: string;
        wrap: { ephemeralPublicKey: string; iv: string; ciphertext: string };
      }>;
    }>(`/api/v1/messages/conversations/${encodeURIComponent(conversationId)}/e2e/wraps`);
    return res.wraps;
  }

  async putConversationKeyWraps(
    conversationId: string,
    wraps: Array<{
      userId: string;
      wrap: { ephemeralPublicKey: string; iv: string; ciphertext: string };
    }>
  ): Promise<void> {
    await this.request(
      `/api/v1/messages/conversations/${encodeURIComponent(conversationId)}/e2e/wraps`,
      { method: 'PUT', body: JSON.stringify({ wraps }) }
    );
  }
}

export async function loginWithPostgresApi(
  email: string,
  password: string
): Promise<{ token: string; user: UserProfile }> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Échec de connexion.');
  }
  return { token: data.token, user: data.user };
}

export async function updatePostgresAccountProfile(
  token: string,
  input: UpdateOwnProfileInput
): Promise<UserProfile> {
  const res = await fetch('/api/v1/account/profile', {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(input),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Échec de la mise à jour du profil.');
  }
  return data.user as UserProfile;
}

export async function changePostgresAccountPassword(
  token: string,
  input: ChangeOwnPasswordInput
): Promise<{ token: string; user: UserProfile }> {
  const res = await fetch('/api/v1/account/password', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(input),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Échec du changement de mot de passe.');
  }
  if (!data.token || !data.user) {
    throw new Error('Réponse de changement de mot de passe incomplète.');
  }
  return { token: data.token as string, user: data.user as UserProfile };
}

export type PostgresSessionVerificationResult =
  | { status: 'VALID'; user: UserProfile }
  | { status: 'INVALID' }
  | { status: 'UNREACHABLE' };

export async function verifyPostgresSessionDetailed(
  token: string
): Promise<PostgresSessionVerificationResult> {
  try {
    const res = await fetch('/api/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 401 || res.status === 403) {
      return { status: 'INVALID' };
    }
    if (!res.ok) {
      return { status: 'UNREACHABLE' };
    }
    const data = await res.json().catch(() => null);
    if (data?.user) {
      return { status: 'VALID', user: data.user as UserProfile };
    }
    return { status: 'UNREACHABLE' };
  } catch {
    return { status: 'UNREACHABLE' };
  }
}

export async function verifyPostgresSession(token: string): Promise<UserProfile | null> {
  const result = await verifyPostgresSessionDetailed(token);
  return result.status === 'VALID' ? result.user : null;
}
