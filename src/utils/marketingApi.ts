import { auth } from '../lib/firebase';
import { resolveApiUrl } from '../lib/apiConfig';
import type {
  MarketingAudiencePreviewResult,
  MarketingBootstrapStatus,
  MarketingCampaign,
  MarketingCampaignRun,
  MarketingSegmentFilter,
  MarketingSender,
  MarketingSendJob,
  MarketingSuppression,
  MarketingSuppressionReason,
  MarketingTemplate,
} from '../types/marketing';

async function getFreshSuperAdminToken(): Promise<string> {
  if (typeof (auth as any).authStateReady === 'function') {
    await (auth as any).authStateReady().catch(() => undefined);
  }
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Sign in with your verified Super Admin account to manage marketing campaigns.');
  }
  return user.getIdToken(true);
}

async function requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await getFreshSuperAdminToken();
  const resp = await fetch(resolveApiUrl(path), {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers || {}),
    },
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(json?.error || `Request failed (${resp.status}).`);
  }
  return json as T;
}

export function fetchMarketingBootstrap(refreshDomains = false): Promise<MarketingBootstrapStatus> {
  const qs = refreshDomains ? '?refreshDomains=1' : '';
  return requestJson<MarketingBootstrapStatus>(`/api/superadmin/marketing/bootstrap${qs}`);
}

export function saveMarketingSender(payload: {
  id?: string;
  displayName: string;
  email: string;
  replyTo?: string;
  isDefault?: boolean;
  status?: 'verified' | 'pending' | 'disabled';
}): Promise<{ sender: MarketingSender }> {
  return requestJson('/api/superadmin/marketing/senders', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function deleteMarketingSender(id: string): Promise<{ ok: boolean }> {
  return requestJson(`/api/superadmin/marketing/senders/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function saveMarketingTemplate(payload: {
  id?: string;
  name: string;
  category: MarketingTemplate['category'];
  subject: string;
  preheader?: string;
  htmlBody: string;
  textBody?: string;
}): Promise<{ template: MarketingTemplate }> {
  return requestJson('/api/superadmin/marketing/templates', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function deleteMarketingTemplate(id: string): Promise<{ ok: boolean }> {
  return requestJson(`/api/superadmin/marketing/templates/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function previewMarketingAudience(
  segmentFilter: MarketingSegmentFilter
): Promise<MarketingAudiencePreviewResult> {
  return requestJson('/api/superadmin/marketing/audience-preview', {
    method: 'POST',
    body: JSON.stringify({ segmentFilter }),
  });
}

export function saveMarketingCampaignApi(payload: {
  id?: string;
  name: string;
  senderId: string;
  templateId?: string;
  contentMode: 'rich' | 'plain';
  subject: string;
  preheader?: string;
  htmlBody: string;
  textBody?: string;
  segmentFilter: MarketingSegmentFilter;
  schedule: MarketingCampaign['schedule'];
  status?: 'draft' | 'scheduled';
}): Promise<{ campaign: MarketingCampaign }> {
  return requestJson('/api/superadmin/marketing/campaigns', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function runMarketingCampaignAction(
  id: string,
  action: 'pause' | 'resume' | 'cancel' | 'launch_now'
): Promise<{ campaign: MarketingCampaign }> {
  return requestJson(`/api/superadmin/marketing/campaigns/${encodeURIComponent(id)}/action`, {
    method: 'POST',
    body: JSON.stringify({ action }),
  });
}

export function deleteMarketingCampaignApi(id: string): Promise<{ ok: boolean }> {
  return requestJson(`/api/superadmin/marketing/campaigns/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function sendMarketingTestApi(payload: {
  senderId: string;
  subject: string;
  preheader?: string;
  htmlBody: string;
  textBody?: string;
  contentMode: 'rich' | 'plain';
}): Promise<{ ok: boolean; providerMessageId?: string; fromEmail: string }> {
  return requestJson('/api/superadmin/marketing/test-send', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchMarketingJobs(params: {
  runId?: string;
  campaignId?: string;
  status?: string;
  limit?: number;
}): Promise<{ jobs: MarketingSendJob[]; runs: MarketingCampaignRun[] }> {
  const sp = new URLSearchParams();
  if (params.runId) sp.set('runId', params.runId);
  if (params.campaignId) sp.set('campaignId', params.campaignId);
  if (params.status) sp.set('status', params.status);
  if (params.limit) sp.set('limit', String(params.limit));
  return requestJson(`/api/superadmin/marketing/jobs?${sp.toString()}`);
}

export function addMarketingSuppressionApi(payload: {
  email: string;
  reason?: MarketingSuppressionReason;
  note?: string;
}): Promise<{ suppression: MarketingSuppression }> {
  return requestJson('/api/superadmin/marketing/suppressions', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function removeMarketingSuppressionApi(id: string): Promise<{ ok: boolean }> {
  return requestJson(`/api/superadmin/marketing/suppressions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}
