export type MarketingSenderStatus = 'verified' | 'pending' | 'disabled';

export interface MarketingSender {
  id: string;
  displayName: string;
  email: string;
  replyTo?: string;
  domain: string;
  status: MarketingSenderStatus;
  source: 'allowlist' | 'resend_api';
  isDefault?: boolean;
  lastCheckedAt?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type MarketingTemplateCategory =
  | 'onboarding'
  | 'announcement'
  | 'retention'
  | 'promotion'
  | 'general';

export interface MarketingTemplate {
  id: string;
  name: string;
  category: MarketingTemplateCategory;
  subject: string;
  preheader?: string;
  htmlBody: string;
  textBody: string;
  isSystemDefault?: boolean;
  variables: string[];
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export type MarketingOnboardedPreset =
  | 'all'
  | 'last_7d'
  | 'last_30d'
  | 'last_90d'
  | 'custom';

export type MarketingActivityFilter =
  | 'all'
  | 'active_7d'
  | 'active_30d'
  | 'inactive_30d'
  | 'inactive_60d';

export interface MarketingSegmentFilter {
  /** Always enforced true on the server regardless of client payload. */
  verifiedOnly: true;
  onboardedPreset: MarketingOnboardedPreset;
  onboardedFrom?: string;
  onboardedTo?: string;
  activityFilter: MarketingActivityFilter;
  plans: string[];
  statuses: Array<'active' | 'suspended'>;
  cooldownDays: number;
}

export type MarketingScheduleMode = 'now' | 'once' | 'recurring';
export type MarketingIntervalUnit = 'days' | 'weeks' | 'months';

export interface MarketingScheduleConfig {
  mode: MarketingScheduleMode;
  sendAt?: string;
  intervalUnit?: MarketingIntervalUnit;
  intervalValue?: number;
  endAt?: string;
  maxRuns?: number;
}

export type MarketingCampaignStatus =
  | 'draft'
  | 'scheduled'
  | 'sending'
  | 'paused'
  | 'completed'
  | 'cancelled';

export interface MarketingCampaignStats {
  totalRuns: number;
  totalQueued: number;
  totalSent: number;
  totalSkipped: number;
  totalFailed: number;
  totalDelivered: number;
  totalBounced: number;
  totalComplained: number;
  totalOpened: number;
  totalClicked: number;
}

export interface MarketingCampaign {
  id: string;
  name: string;
  status: MarketingCampaignStatus;
  senderId: string;
  senderDisplayName?: string;
  senderEmail?: string;
  replyTo?: string;
  templateId?: string;
  contentMode: 'rich' | 'plain';
  subject: string;
  preheader?: string;
  htmlBody: string;
  textBody: string;
  segmentFilter: MarketingSegmentFilter;
  schedule: MarketingScheduleConfig;
  nextRunAt: string | null;
  lastRunAt: string | null;
  runCount: number;
  pausedReason?: string;
  stats: MarketingCampaignStats;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export type MarketingRunStatus =
  | 'queued'
  | 'sending'
  | 'paused'
  | 'completed'
  | 'cancelled'
  | 'failed';

export interface MarketingCampaignRun {
  id: string;
  campaignId: string;
  campaignName: string;
  status: MarketingRunStatus;
  scheduledFor: string;
  startedAt: string;
  completedAt?: string;
  triggeredBy: 'scheduler' | 'superadmin_manual';
  audienceSnapshotCount: number;
  pendingCount: number;
  sentCount: number;
  skippedCount: number;
  failedCount: number;
  deliveredCount: number;
  bouncedCount: number;
  complainedCount: number;
  openedCount: number;
  clickedCount: number;
  pausedReason?: string;
  updatedAt: string;
}

export type MarketingSendJobStatus =
  | 'pending'
  | 'processing'
  | 'sent'
  | 'skipped'
  | 'failed'
  | 'delivered'
  | 'bounced'
  | 'complained';

export interface MarketingSendJob {
  id: string;
  runId: string;
  campaignId: string;
  email: string;
  businessId?: string;
  businessName?: string;
  planName?: string;
  status: MarketingSendJobStatus;
  skipReason?: string;
  providerMessageId?: string;
  attempts: number;
  nextAttemptAt?: string;
  lastError?: string;
  openedAt?: string;
  clickedAt?: string;
  sentAt?: string;
  updatedAt: string;
}

export type MarketingSuppressionReason =
  | 'unsubscribe'
  | 'hard_bounce'
  | 'soft_bounce_limit'
  | 'complaint'
  | 'admin_block';

export interface MarketingSuppression {
  id: string;
  email: string;
  reason: MarketingSuppressionReason;
  sourceCampaignId?: string;
  note?: string;
  createdAt: string;
  expiresAt?: string | null;
}

export interface MarketingAudiencePreviewResult {
  totalBusinessesScanned: number;
  uniqueEmailsFound: number;
  eligibleCount: number;
  excluded: {
    unverified: number;
    verificationUnavailable: number;
    suppressed: number;
    invalidDomain: number;
    cooldown: number;
    duplicate: number;
    segmentMismatch: number;
  };
  sampleRecipients: Array<{
    maskedEmail: string;
    businessName: string;
    planName: string;
    createdAt: string;
    lastLoginAt?: string;
  }>;
  estimatedMinutes: number;
  checkedAt: string;
}

export interface MarketingBootstrapStatus {
  resendConfigured: boolean;
  keyMode: 'sending_only' | 'full_access' | 'unconfigured';
  allowedDomains: string[];
  resendVerifiedDomains: Array<{ name: string; status: string }>;
  webhookConfigured: boolean;
  webhookPath: string;
  batchSize: number;
  batchIntervalSeconds: number;
  maxBounceRatePct: number;
  maxComplaintRatePct: number;
  defaultReplyTo: string;
  senderCount: number;
  suppressionCount: number;
  senders: MarketingSender[];
  templates: MarketingTemplate[];
  campaigns: MarketingCampaign[];
  recentRuns: MarketingCampaignRun[];
  suppressions: MarketingSuppression[];
}
