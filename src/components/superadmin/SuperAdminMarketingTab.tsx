import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bold,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Edit3,
  FileCode2,
  Heading2,
  Italic,
  Link2,
  List,
  Loader2,
  Mail,
  Megaphone,
  Monitor,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Smartphone,
  Square,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { usePos } from '../../context/PosContext';
import { SettingsSectionHeader } from '../common/SettingsSectionHeader';
import { ModalOverlay, SubTabTransitionPanel } from '../common/MotionPrimitives';
import type {
  MarketingActivityFilter,
  MarketingAudiencePreviewResult,
  MarketingBootstrapStatus,
  MarketingCampaign,
  MarketingCampaignRun,
  MarketingIntervalUnit,
  MarketingOnboardedPreset,
  MarketingSegmentFilter,
  MarketingSender,
  MarketingSendJob,
  MarketingSuppressionReason,
  MarketingTemplate,
} from '../../types/marketing';
import {
  addMarketingSuppressionApi,
  deleteMarketingCampaignApi,
  deleteMarketingSender,
  deleteMarketingTemplate,
  fetchMarketingBootstrap,
  fetchMarketingJobs,
  previewMarketingAudience,
  removeMarketingSuppressionApi,
  runMarketingCampaignAction,
  saveMarketingCampaignApi,
  saveMarketingSender,
  saveMarketingTemplate,
  sendMarketingTestApi,
} from '../../utils/marketingApi';
import { resolveApiUrl } from '../../lib/apiConfig';

type MarketingSubTab = 'campaigns' | 'composer' | 'templates' | 'senders' | 'logs';

const PLAN_OPTIONS = [
  { id: 'free', label: 'Free' },
  { id: 'starter', label: 'Starter' },
  { id: 'business', label: 'Business' },
  { id: 'premium', label: 'Premium' },
];

const MERGE_VARS = [
  { token: '{{firstName}}', label: 'First Name' },
  { token: '{{businessName}}', label: 'Store Name' },
  { token: '{{planName}}', label: 'Plan Tier' },
  { token: '{{email}}', label: 'Email' },
  { token: '{{unsubscribeUrl}}', label: 'Unsubscribe URL' },
];

const DEFAULT_SEGMENT: MarketingSegmentFilter = {
  verifiedOnly: true,
  onboardedPreset: 'all',
  activityFilter: 'all',
  plans: [],
  statuses: [],
  cooldownDays: 3,
};

function escapePreviewHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripUnsafePreviewTags(html: string): string {
  return String(html || '')
    .replace(/<\s*(script|style|iframe|object|embed|form|svg|math)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*\/?\s*(script|style|iframe|object|embed|form|svg|math)[^>]*\/?\s*>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\shref\s*=\s*(["'])\s*javascript:[\s\S]*?\1/gi, ' href="#"');
}

function buildSandboxedPreviewHtml(params: {
  senderName: string;
  replyTo: string;
  subject: string;
  preheader: string;
  contentMode: 'rich' | 'plain';
  htmlBody: string;
  textBody: string;
}): string {
  const sampleVars: Record<string, string> = {
    firstName: 'Amina',
    businessName: 'Savannah Mini Mart',
    planName: 'Business',
    email: 'owner@example-store.co.ke',
    unsubscribeUrl: '#unsubscribe',
  };
  const applyVars = (str: string, escapeVals: boolean) =>
    str.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_m, k: string) => {
      const val = sampleVars[k] ?? '';
      return escapeVals ? escapePreviewHtml(val) : val;
    });

  const inner =
    params.contentMode === 'plain'
      ? applyVars(params.textBody || '', true)
          .split(/\n{2,}/)
          .map((p) => `<p style="margin:0 0 12px;line-height:1.6;">${p.replace(/\n/g, '<br />')}</p>`)
          .join('')
      : applyVars(stripUnsafePreviewTags(params.htmlBody || ''), true);

  return `<!doctype html><html><head><meta charset="utf-8" /></head>
  <body style="margin:0;padding:16px;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;">
      <tr><td style="background:#132c54;padding:14px 20px;color:#fff;font-weight:700;font-size:15px;">${escapePreviewHtml(params.senderName || 'SokoPoS')}</td></tr>
      <tr><td style="padding:20px;font-size:14px;line-height:1.6;color:#1e293b;">${inner || '<p style="color:#94a3b8;margin:0;">Start drafting your email body…</p>'}</td></tr>
      <tr><td style="padding:14px 20px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;line-height:1.5;">
        <div>You received this email because you have a verified account on SokoPoS (${sampleVars.email}).</div>
        <div>Reply to ${escapePreviewHtml(params.replyTo || 'info@sokoplus.co.ke')} · <span style="text-decoration:underline;">Unsubscribe</span></div>
      </td></tr>
    </table>
  </body></html>`;
}

function statusBadgeClasses(status: string): string {
  switch (status) {
    case 'completed':
    case 'delivered':
    case 'verified':
      return 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70';
    case 'sending':
    case 'sent':
    case 'queued':
      return 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800/70';
    case 'scheduled':
      return 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800/70';
    case 'paused':
    case 'pending':
    case 'soft_bounce_limit':
      return 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/70';
    case 'failed':
    case 'bounced':
    case 'complained':
    case 'hard_bounce':
    case 'complaint':
    case 'cancelled':
      return 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/70';
    default:
      return 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700';
  }
}

export const SuperAdminMarketingTab: React.FC = () => {
  const { currentUser, showToast, logSuperAdminAction } = usePos();

  const [subTab, setSubTab] = useState<MarketingSubTab>('campaigns');
  const [data, setData] = useState<MarketingBootstrapStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Composer state
  const [editingCampaignId, setEditingCampaignId] = useState<string | undefined>(undefined);
  const [name, setName] = useState('');
  const [senderId, setSenderId] = useState('');
  const [templateId, setTemplateId] = useState<string>('');
  const [contentMode, setContentMode] = useState<'rich' | 'plain'>('rich');
  const [subject, setSubject] = useState('');
  const [preheader, setPreheader] = useState('');
  const [htmlBody, setHtmlBody] = useState(
    '<h2 style="margin:0 0 12px;font-size:20px;color:#0f172a;">Hi {{firstName}},</h2>\n<p style="margin:0 0 14px;">Share your update for <strong>{{businessName}}</strong> here.</p>'
  );
  const [textBody, setTextBody] = useState('');
  const [segmentFilter, setSegmentFilter] = useState<MarketingSegmentFilter>(DEFAULT_SEGMENT);
  const [scheduleMode, setScheduleMode] = useState<'now' | 'once' | 'recurring'>('once');
  const [sendAtLocal, setSendAtLocal] = useState('');
  const [intervalUnit, setIntervalUnit] = useState<MarketingIntervalUnit>('weeks');
  const [intervalValue, setIntervalValue] = useState(1);
  const [endAtLocal, setEndAtLocal] = useState('');
  const [maxRuns, setMaxRuns] = useState('');
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [audiencePreview, setAudiencePreview] = useState<MarketingAudiencePreviewResult | null>(null);
  const [isPreviewingAudience, setIsPreviewingAudience] = useState(false);
  const [isSavingCampaign, setIsSavingCampaign] = useState(false);
  const [isSendingTest, setIsSendingTest] = useState(false);
  const [busyCampaignId, setBusyCampaignId] = useState<string | null>(null);
  const bodyTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Save-as-template modal
  const [isTemplateModalOpen, setIsTemplateModalOpen] = useState(false);
  const [tplName, setTplName] = useState('');
  const [tplCategory, setTplCategory] = useState<MarketingTemplate['category']>('announcement');
  const [editingTemplateId, setEditingTemplateId] = useState<string | undefined>(undefined);
  const [isSavingTemplate, setIsSavingTemplate] = useState(false);

  // Senders form
  const [senderDisplayName, setSenderDisplayName] = useState('SokoPoS Updates');
  const [senderEmailLocal, setSenderEmailLocal] = useState('');
  const [senderDomain, setSenderDomain] = useState('sokoplus.co.ke');
  const [senderReplyTo, setSenderReplyTo] = useState('');
  const [senderIsDefault, setSenderIsDefault] = useState(false);
  const [isSavingSender, setIsSavingSender] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  // Logs & suppressions
  const [logsSection, setLogsSection] = useState<'runs' | 'suppressions'>('runs');
  const [jobs, setJobs] = useState<MarketingSendJob[]>([]);
  const [filteredRuns, setFilteredRuns] = useState<MarketingCampaignRun[]>([]);
  const [selectedRunFilter, setSelectedRunFilter] = useState<string>('');
  const [selectedJobStatus, setSelectedJobStatus] = useState<string>('all');
  const [isLoadingJobs, setIsLoadingJobs] = useState(false);
  const [newSuppressEmail, setNewSuppressEmail] = useState('');
  const [newSuppressReason, setNewSuppressReason] = useState<MarketingSuppressionReason>('admin_block');
  const [newSuppressNote, setNewSuppressNote] = useState('');
  const [isAddingSuppression, setIsAddingSuppression] = useState(false);

  const loadBootstrap = useCallback(async (isRefresh = false, refreshDomains = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const res = await fetchMarketingBootstrap(refreshDomains);
      setData(res);
      setSenderDomain((prev) => res.allowedDomains.includes(prev) ? prev : res.allowedDomains[0] || 'sokoplus.co.ke');
      setSenderReplyTo((prev) => prev || res.defaultReplyTo || '');
      setSenderId((prev) => {
        if (prev && res.senders.some((s) => s.id === prev && s.status !== 'disabled')) return prev;
        return res.senders.find((s) => s.isDefault && s.status !== 'disabled')?.id || res.senders.find((s) => s.status !== 'disabled')?.id || '';
      });
    } catch (err: any) {
      setError(err?.message || 'Failed to load marketing campaign settings.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadBootstrap(false);
  }, [loadBootstrap]);

  const loadJobs = useCallback(async (runId?: string, status?: string) => {
    setIsLoadingJobs(true);
    try {
      const res = await fetchMarketingJobs({
        runId: runId || undefined,
        status: status || 'all',
        limit: 120,
      });
      setJobs(res.jobs || []);
      setFilteredRuns(res.runs || []);
    } catch (err: any) {
      showToast(err?.message || 'Failed to load delivery logs.', 'error');
    } finally {
      setIsLoadingJobs(false);
    }
  }, [showToast]);

  useEffect(() => {
    if (subTab === 'logs') {
      void loadJobs(selectedRunFilter, selectedJobStatus);
    }
  }, [subTab, selectedRunFilter, selectedJobStatus, loadJobs]);

  const selectedSender = useMemo<MarketingSender | undefined>(
    () => data?.senders.find((s) => s.id === senderId) || data?.senders[0],
    [data?.senders, senderId]
  );

  const previewHtml = useMemo(
    () =>
      buildSandboxedPreviewHtml({
        senderName: selectedSender?.displayName || 'SokoPoS',
        replyTo: selectedSender?.replyTo || data?.defaultReplyTo || 'info@sokoplus.co.ke',
        subject,
        preheader,
        contentMode,
        htmlBody,
        textBody,
      }),
    [selectedSender, data?.defaultReplyTo, subject, preheader, contentMode, htmlBody, textBody]
  );

  const webhookFullUrl = useMemo(() => {
    const resolved = resolveApiUrl(data?.webhookPath || '/api/webhooks/resend');
    if (resolved.startsWith('http')) return resolved;
    if (typeof window !== 'undefined') return `${window.location.origin}${resolved}`;
    return resolved;
  }, [data?.webhookPath]);

  const insertSnippet = (snippet: string) => {
    const el = bodyTextareaRef.current;
    const isPlain = contentMode === 'plain';
    const current = isPlain ? textBody : htmlBody;
    const setter = isPlain ? setTextBody : setHtmlBody;
    if (!el) {
      setter(`${current}${snippet}`);
      return;
    }
    const start = el.selectionStart ?? current.length;
    const end = el.selectionEnd ?? current.length;
    const selected = current.slice(start, end);
    const wrapped = snippet.includes('$SEL') ? snippet.replace('$SEL', selected || 'text') : snippet;
    const next = `${current.slice(0, start)}${wrapped}${current.slice(end)}`;
    setter(next);
    requestAnimationFrame(() => {
      el.focus();
      const cursor = start + wrapped.length;
      el.setSelectionRange(cursor, cursor);
    });
  };

  const resetComposer = () => {
    setEditingCampaignId(undefined);
    setName('');
    setTemplateId('');
    setContentMode('rich');
    setSubject('');
    setPreheader('');
    setHtmlBody(
      '<h2 style="margin:0 0 12px;font-size:20px;color:#0f172a;">Hi {{firstName}},</h2>\n<p style="margin:0 0 14px;">Share your update for <strong>{{businessName}}</strong> here.</p>'
    );
    setTextBody('');
    setSegmentFilter(DEFAULT_SEGMENT);
    setScheduleMode('once');
    setSendAtLocal('');
    setIntervalUnit('weeks');
    setIntervalValue(1);
    setEndAtLocal('');
    setMaxRuns('');
    setAudiencePreview(null);
  };

  const loadCampaignIntoComposer = (cmp: MarketingCampaign) => {
    setEditingCampaignId(cmp.id);
    setName(cmp.name);
    setSenderId(cmp.senderId);
    setTemplateId(cmp.templateId || '');
    setContentMode(cmp.contentMode || 'rich');
    setSubject(cmp.subject);
    setPreheader(cmp.preheader || '');
    setHtmlBody(cmp.htmlBody || '');
    setTextBody(cmp.textBody || '');
    setSegmentFilter({ ...DEFAULT_SEGMENT, ...(cmp.segmentFilter || {}), verifiedOnly: true });
    setScheduleMode(cmp.schedule?.mode || 'once');
    setSendAtLocal(cmp.schedule?.sendAt ? cmp.schedule.sendAt.slice(0, 16) : '');
    setIntervalUnit(cmp.schedule?.intervalUnit || 'weeks');
    setIntervalValue(cmp.schedule?.intervalValue || 1);
    setEndAtLocal(cmp.schedule?.endAt ? cmp.schedule.endAt.slice(0, 16) : '');
    setMaxRuns(cmp.schedule?.maxRuns ? String(cmp.schedule.maxRuns) : '');
    setAudiencePreview(null);
    setSubTab('composer');
  };

  const applyTemplateToComposer = (tpl: MarketingTemplate) => {
    setTemplateId(tpl.id);
    setSubject(tpl.subject);
    setPreheader(tpl.preheader || '');
    setHtmlBody(tpl.htmlBody || '');
    setTextBody(tpl.textBody || '');
    if (!name.trim()) setName(`${tpl.name} — ${new Date().toLocaleDateString()}`);
    setContentMode('rich');
    setSubTab('composer');
    showToast(`Loaded template "${tpl.name}".`, 'success');
  };

  const handlePreviewAudience = async () => {
    setIsPreviewingAudience(true);
    try {
      const res = await previewMarketingAudience(segmentFilter);
      setAudiencePreview(res);
    } catch (err: any) {
      showToast(err?.message || 'Could not calculate eligible audience.', 'error');
    } finally {
      setIsPreviewingAudience(false);
    }
  };

  const handleSendTest = async () => {
    if (!senderId) {
      showToast('Select a sender identity first.', 'error');
      return;
    }
    setIsSendingTest(true);
    try {
      const res = await sendMarketingTestApi({
        senderId,
        subject: subject || 'Test Marketing Email',
        preheader,
        htmlBody,
        textBody,
        contentMode,
      });
      showToast(`Test email sent to ${currentUser?.email} from ${res.fromEmail}.`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to send test email.', 'error');
    } finally {
      setIsSendingTest(false);
    }
  };

  const handleSaveCampaign = async (targetStatus: 'draft' | 'scheduled') => {
    if (!name.trim() || !subject.trim() || !senderId) {
      showToast('Campaign name, sender, and subject line are required.', 'error');
      return;
    }
    if (targetStatus === 'scheduled' && scheduleMode !== 'now' && !sendAtLocal) {
      showToast('Choose a send date and time before scheduling.', 'error');
      return;
    }
    setIsSavingCampaign(true);
    try {
      const res = await saveMarketingCampaignApi({
        id: editingCampaignId,
        name: name.trim(),
        senderId,
        templateId: templateId || undefined,
        contentMode,
        subject: subject.trim(),
        preheader: preheader.trim() || undefined,
        htmlBody,
        textBody,
        segmentFilter: { ...segmentFilter, verifiedOnly: true },
        schedule: {
          mode: scheduleMode,
          sendAt: scheduleMode !== 'now' && sendAtLocal ? new Date(sendAtLocal).toISOString() : undefined,
          intervalUnit: scheduleMode === 'recurring' ? intervalUnit : undefined,
          intervalValue: scheduleMode === 'recurring' ? Math.max(1, Number(intervalValue) || 1) : undefined,
          endAt: scheduleMode === 'recurring' && endAtLocal ? new Date(endAtLocal).toISOString() : undefined,
          maxRuns: scheduleMode === 'recurring' && Number(maxRuns) > 0 ? Number(maxRuns) : undefined,
        },
        status: targetStatus,
      });

      // If user clicked Launch Now, immediately materialize & kick off the first batch
      if (targetStatus === 'scheduled' && scheduleMode === 'now') {
        await runMarketingCampaignAction(res.campaign.id, 'launch_now');
      }

      logSuperAdminAction(
        'platform',
        'business',
        'marketing_campaign',
        editingCampaignId ? 'update' : 'create',
        `${targetStatus === 'scheduled' ? (scheduleMode === 'now' ? 'Launched' : 'Scheduled') : 'Saved draft'} marketing campaign "${res.campaign.name}"`,
        undefined,
        { campaignId: res.campaign.id, status: targetStatus, mode: scheduleMode }
      );
      showToast(
        targetStatus === 'scheduled'
          ? scheduleMode === 'now'
            ? 'Campaign queued and first batch dispatched.'
            : 'Campaign scheduled.'
          : 'Campaign draft saved.',
        'success'
      );
      resetComposer();
      await loadBootstrap(true);
      setSubTab('campaigns');
    } catch (err: any) {
      showToast(err?.message || 'Failed to save campaign.', 'error');
    } finally {
      setIsSavingCampaign(false);
    }
  };

  const handleCampaignAction = async (
    cmp: MarketingCampaign,
    action: 'pause' | 'resume' | 'cancel' | 'launch_now'
  ) => {
    setBusyCampaignId(cmp.id);
    try {
      await runMarketingCampaignAction(cmp.id, action);
      showToast(
        action === 'launch_now'
          ? `Campaign "${cmp.name}" queued for dispatch.`
          : action === 'pause'
          ? `Campaign "${cmp.name}" paused.`
          : action === 'resume'
          ? `Campaign "${cmp.name}" resumed.`
          : `Campaign "${cmp.name}" cancelled.`,
        'success'
      );
      await loadBootstrap(true);
    } catch (err: any) {
      showToast(err?.message || `Failed to ${action} campaign.`, 'error');
    } finally {
      setBusyCampaignId(null);
    }
  };

  const handleDeleteCampaign = async (cmp: MarketingCampaign) => {
    setBusyCampaignId(cmp.id);
    try {
      await deleteMarketingCampaignApi(cmp.id);
      showToast(`Deleted "${cmp.name}".`, 'success');
      await loadBootstrap(true);
    } catch (err: any) {
      showToast(err?.message || 'Failed to delete campaign.', 'error');
    } finally {
      setBusyCampaignId(null);
    }
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tplName.trim() || !subject.trim()) {
      showToast('Template name and subject are required.', 'error');
      return;
    }
    setIsSavingTemplate(true);
    try {
      await saveMarketingTemplate({
        id: editingTemplateId,
        name: tplName.trim(),
        category: tplCategory,
        subject: subject.trim(),
        preheader: preheader.trim() || undefined,
        htmlBody,
        textBody,
      });
      showToast('Template saved.', 'success');
      setIsTemplateModalOpen(false);
      setEditingTemplateId(undefined);
      setTplName('');
      await loadBootstrap(true);
    } catch (err: any) {
      showToast(err?.message || 'Failed to save template.', 'error');
    } finally {
      setIsSavingTemplate(false);
    }
  };

  const handleSaveSender = async (e: React.FormEvent) => {
    e.preventDefault();
    const local = senderEmailLocal.trim().toLowerCase().replace(/[^a-z0-9._+-]/g, '');
    if (!local) {
      showToast('Enter a sender address prefix (e.g. updates or hello).', 'error');
      return;
    }
    setIsSavingSender(true);
    try {
      await saveMarketingSender({
        displayName: senderDisplayName.trim() || 'SokoPoS',
        email: `${local}@${senderDomain}`,
        replyTo: senderReplyTo.trim() || undefined,
        isDefault: senderIsDefault,
        status: 'verified',
      });
      setSenderEmailLocal('');
      setSenderIsDefault(false);
      showToast(`Added sender ${local}@${senderDomain}.`, 'success');
      await loadBootstrap(true);
    } catch (err: any) {
      showToast(err?.message || 'Failed to add sender.', 'error');
    } finally {
      setIsSavingSender(false);
    }
  };

  const handleAddSuppression = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSuppressEmail.trim()) return;
    setIsAddingSuppression(true);
    try {
      await addMarketingSuppressionApi({
        email: newSuppressEmail.trim(),
        reason: newSuppressReason,
        note: newSuppressNote.trim() || undefined,
      });
      setNewSuppressEmail('');
      setNewSuppressNote('');
      showToast('Email added to suppression list.', 'success');
      await loadBootstrap(true);
    } catch (err: any) {
      showToast(err?.message || 'Failed to suppress email.', 'error');
    } finally {
      setIsAddingSuppression(false);
    }
  };

  const handleCopyWebhook = async () => {
    try {
      await navigator.clipboard.writeText(webhookFullUrl);
      setCopiedWebhook(true);
      setTimeout(() => setCopiedWebhook(false), 1800);
    } catch {
      showToast('Copy failed — please select the URL manually.', 'warning');
    }
  };

  const togglePlanFilter = (planId: string) => {
    setSegmentFilter((prev) => ({
      ...prev,
      plans: prev.plans.includes(planId)
        ? prev.plans.filter((p) => p !== planId)
        : [...prev.plans, planId],
    }));
  };

  const toggleStatusFilter = (statusVal: 'active' | 'suspended') => {
    setSegmentFilter((prev) => ({
      ...prev,
      statuses: prev.statuses.includes(statusVal)
        ? prev.statuses.filter((s) => s !== statusVal)
        : [...prev.statuses, statusVal],
    }));
  };

  if (loading && !data) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 flex items-center justify-center gap-2 text-sm text-slate-500 dark:text-slate-400">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>Loading marketing campaigns…</span>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <SettingsSectionHeader
        title="Marketing Campaigns"
        description="Verified-user email campaigns, templates, sender allowlist, and Resend delivery tracking."
        actions={
          <>
            <button
              type="button"
              onClick={() => void loadBootstrap(true, false)}
              disabled={refreshing}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => {
                resetComposer();
                setSubTab('composer');
              }}
              className="px-3 py-1.5 rounded-lg bg-[#132c54] dark:bg-blue-600 hover:bg-[#0e2140] dark:hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              New Campaign
            </button>
          </>
        }
      />

      {error && (
        <div className="bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 rounded-xl px-4 py-3 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Status strip */}
      {data && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Resend Key
            </div>
            <div className="mt-1 text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
              <span
                className={`w-2 h-2 rounded-full ${
                  data.resendConfigured ? 'bg-emerald-500' : 'bg-rose-500'
                }`}
              />
              <span>
                {!data.resendConfigured
                  ? 'Not Configured'
                  : data.keyMode === 'full_access'
                  ? 'Full Access'
                  : 'Sending Only'}
              </span>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Allowed Domain
            </div>
            <div className="mt-1 text-xs font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
              @{data.allowedDomains.join(', @')}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Webhook Tracking
            </div>
            <div className="mt-1 text-xs font-semibold flex items-center gap-1.5">
              <span
                className={`w-2 h-2 rounded-full ${
                  data.webhookConfigured ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
              <span className="text-slate-900 dark:text-slate-100">
                {data.webhookConfigured ? 'Verified (Svix)' : 'Pending Secret'}
              </span>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Batch Throttle
            </div>
            <div className="mt-1 text-xs font-mono font-semibold text-slate-900 dark:text-slate-100">
              {data.batchSize} / {data.batchIntervalSeconds}s
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Suppressions
            </div>
            <div className="mt-1 text-xs font-mono font-semibold text-slate-900 dark:text-slate-100">
              {data.suppressionCount.toLocaleString()} blocked
            </div>
          </div>
        </div>
      )}

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 dark:border-slate-800 pb-2">
        {(
          [
            { id: 'campaigns', label: 'Campaigns', icon: Mail, count: data?.campaigns.length },
            { id: 'composer', label: editingCampaignId ? 'Edit Campaign' : 'Compose', icon: Edit3 },
            { id: 'templates', label: 'Templates', icon: FileCode2, count: data?.templates.length },
            { id: 'senders', label: 'Senders & Webhook', icon: ShieldCheck },
            { id: 'logs', label: 'Suppressions & Logs', icon: Users, count: data?.suppressionCount },
          ] as Array<{ id: MarketingSubTab; label: string; icon: React.ComponentType<{ className?: string }>; count?: number }>
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer ${
                active
                  ? 'bg-[#132c54] dark:bg-blue-600 text-white shadow-2xs'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && (
                <span
                  className={`text-[10px] font-mono px-1.5 py-0.2 rounded ${
                    active ? 'bg-white/20 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <SubTabTransitionPanel transitionKey={`mkt-${subTab}`}>
        {/* ================= CAMPAIGNS LIST ================= */}
        {subTab === 'campaigns' && (
          <div className="space-y-3">
            {!data || data.campaigns.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-10 text-center">
                <Megaphone className="w-8 h-8 text-slate-400 mx-auto mb-2" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  No marketing campaigns yet
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
                  Draft a one-time announcement or recurring check-in targeting verified SokoPoS store owners.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    resetComposer();
                    setSubTab('composer');
                  }}
                  className="mt-4 px-4 py-2 rounded-lg bg-[#132c54] dark:bg-blue-600 text-white text-xs font-semibold cursor-pointer"
                >
                  Create First Campaign
                </button>
              </div>
            ) : (
              data.campaigns.map((cmp) => {
                const isBusy = busyCampaignId === cmp.id;
                const bounceRate =
                  cmp.stats?.totalSent > 0
                    ? ((cmp.stats.totalBounced / cmp.stats.totalSent) * 100).toFixed(1)
                    : '0.0';
                return (
                  <div
                    key={cmp.id}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3"
                  >
                    <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded border ${statusBadgeClasses(
                              cmp.status
                            )}`}
                          >
                            {cmp.status}
                          </span>
                          <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                            {cmp.name}
                          </h4>
                          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            {cmp.schedule?.mode === 'recurring'
                              ? `Every ${cmp.schedule.intervalValue || 1} ${cmp.schedule.intervalUnit || 'weeks'}`
                              : cmp.schedule?.mode === 'now'
                              ? 'One-time (immediate)'
                              : 'One-time'}
                          </span>
                        </div>
                        <div className="text-xs text-slate-600 dark:text-slate-300 truncate">
                          <span className="font-semibold">Subject:</span> {cmp.subject}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                          <span>From: {cmp.senderEmail}</span>
                          {cmp.nextRunAt && (
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              Next: {new Date(cmp.nextRunAt).toLocaleString()}
                            </span>
                          )}
                          <span>Runs: {cmp.runCount || 0}</span>
                        </div>
                        {cmp.pausedReason && (
                          <div className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 rounded-lg px-2.5 py-1 inline-block mt-1">
                            {cmp.pausedReason}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {(cmp.status === 'draft' || cmp.status === 'scheduled') && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleCampaignAction(cmp, 'launch_now')}
                            className="px-2.5 py-1.5 rounded-lg bg-[#132c54] dark:bg-blue-600 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <Send className="w-3 h-3" />
                            Launch Now
                          </button>
                        )}
                        {(cmp.status === 'sending' || cmp.status === 'scheduled') && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleCampaignAction(cmp, 'pause')}
                            className="px-2.5 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 text-[11px] font-semibold inline-flex items-center gap-1 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer disabled:opacity-50"
                          >
                            <Pause className="w-3 h-3" />
                            Pause
                          </button>
                        )}
                        {cmp.status === 'paused' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleCampaignAction(cmp, 'resume')}
                            className="px-2.5 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold inline-flex items-center gap-1 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer disabled:opacity-50"
                          >
                            <Play className="w-3 h-3" />
                            Resume
                          </button>
                        )}
                        {(cmp.status === 'sending' || cmp.status === 'paused' || cmp.status === 'scheduled') && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleCampaignAction(cmp, 'cancel')}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-[11px] font-semibold inline-flex items-center gap-1 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                          >
                            <Square className="w-3 h-3" />
                            Cancel
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => loadCampaignIntoComposer(cmp)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-semibold inline-flex items-center gap-1 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Edit3 className="w-3 h-3" />
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDeleteCampaign(cmp)}
                          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer disabled:opacity-50"
                          title="Delete campaign"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px]">
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block">Sent</span>
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {cmp.stats?.totalSent || 0}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block">Delivered</span>
                        <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                          {cmp.stats?.totalDelivered || 0}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block">Opened</span>
                        <span className="font-mono font-semibold text-blue-700 dark:text-blue-400">
                          {cmp.stats?.totalOpened || 0}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block">Clicked</span>
                        <span className="font-mono font-semibold text-indigo-700 dark:text-indigo-400">
                          {cmp.stats?.totalClicked || 0}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block">Bounced</span>
                        <span className="font-mono font-semibold text-rose-600 dark:text-rose-400">
                          {cmp.stats?.totalBounced || 0} ({bounceRate}%)
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block">Skipped</span>
                        <span className="font-mono font-semibold text-slate-600 dark:text-slate-300">
                          {cmp.stats?.totalSkipped || 0}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* ================= COMPOSER ================= */}
        {subTab === 'composer' && (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
            {/* Left column: Drafting, Segmentation & Schedule */}
            <div className="xl:col-span-7 space-y-4">
              {/* 1. Content & Sender */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                    1. Content &amp; Sender
                  </h3>
                  <div className="flex items-center gap-1.5">
                    <select
                      aria-label="Load template"
                      value={templateId}
                      onChange={(e) => {
                        const found = data?.templates.find((t) => t.id === e.target.value);
                        if (found) applyTemplateToComposer(found);
                      }}
                      className="text-[11px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-slate-700 dark:text-slate-200"
                    >
                      <option value="">Load template…</option>
                      {(data?.templates || []).map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTemplateId(undefined);
                        setTplName(name || subject || '');
                        setIsTemplateModalOpen(true);
                      }}
                      className="text-[11px] font-semibold px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Save as Template
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Campaign Name
                    </label>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. January Feature Update"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-[#132c54]/20"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Sender Identity (@sokoplus.co.ke)
                    </label>
                    <select
                      value={senderId}
                      onChange={(e) => setSenderId(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-[#132c54]/20"
                    >
                      {(data?.senders || [])
                        .filter((s) => s.status !== 'disabled')
                        .map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.displayName} &lt;{s.email}&gt;
                          </option>
                        ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Subject Line
                    </label>
                    <input
                      type="text"
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      placeholder="New updates ready for {{businessName}}"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-[#132c54]/20"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Preheader (Optional)
                    </label>
                    <input
                      type="text"
                      value={preheader}
                      onChange={(e) => setPreheader(e.target.value)}
                      placeholder="Short inbox preview text"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-[#132c54]/20"
                    />
                  </div>
                </div>

                {/* Mode toggle + Formatting toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() => setContentMode('rich')}
                      className={`px-2.5 py-1 cursor-pointer ${
                        contentMode === 'rich'
                          ? 'bg-[#132c54] dark:bg-blue-600 text-white'
                          : 'bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Rich HTML
                    </button>
                    <button
                      type="button"
                      onClick={() => setContentMode('plain')}
                      className={`px-2.5 py-1 cursor-pointer ${
                        contentMode === 'plain'
                          ? 'bg-[#132c54] dark:bg-blue-600 text-white'
                          : 'bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Plain Text
                    </button>
                  </div>

                  {contentMode === 'rich' && (
                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        onClick={() => insertSnippet('<h2 style="margin:0 0 12px;font-size:20px;color:#0f172a;">$SEL</h2>')}
                        className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                        title="Heading"
                      >
                        <Heading2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => insertSnippet('<strong>$SEL</strong>')}
                        className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                        title="Bold"
                      >
                        <Bold className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => insertSnippet('<em>$SEL</em>')}
                        className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                        title="Italic"
                      >
                        <Italic className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => insertSnippet('<ul style="margin:0 0 16px;padding-left:20px;">\n  <li>$SEL</li>\n</ul>')}
                        className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                        title="Bullet list"
                      >
                        <List className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          insertSnippet(
                            '<a href="https://sokoplus.co.ke" style="color:#132c54;text-decoration:underline;">$SEL</a>'
                          )
                        }
                        className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                        title="Insert link"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          insertSnippet(
                            '<p style="margin:18px 0 0;"><a href="https://sokoplus.co.ke" style="display:inline-block;background:#132c54;color:#ffffff;text-decoration:none;font-weight:600;padding:10px 18px;border-radius:8px;">Open SokoPoS</a></p>'
                          )
                        }
                        className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        + Button
                      </button>
                    </div>
                  )}
                </div>

                <textarea
                  ref={bodyTextareaRef}
                  rows={contentMode === 'rich' ? 9 : 8}
                  value={contentMode === 'rich' ? htmlBody : textBody}
                  onChange={(e) =>
                    contentMode === 'rich' ? setHtmlBody(e.target.value) : setTextBody(e.target.value)
                  }
                  placeholder={
                    contentMode === 'rich'
                      ? '<p>Write your HTML email body here…</p>'
                      : 'Write your plain-text message here…'
                  }
                  className={`w-full px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-[#132c54]/20 ${
                    contentMode === 'rich' ? 'font-mono leading-relaxed' : 'leading-relaxed'
                  }`}
                />

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mr-1">
                    Insert variable:
                  </span>
                  {MERGE_VARS.map((v) => (
                    <button
                      key={v.token}
                      type="button"
                      onClick={() => insertSnippet(v.token)}
                      className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 cursor-pointer"
                    >
                      {v.token}
                    </button>
                  ))}
                </div>
              </div>

              {/* 2. Recipient Segmentation */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                    2. Recipient Segmentation
                  </h3>
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70">
                    <ShieldCheck className="w-3 h-3" />
                    Verified System Users Only (Enforced)
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Time Onboarded
                    </label>
                    <select
                      value={segmentFilter.onboardedPreset}
                      onChange={(e) =>
                        setSegmentFilter((prev) => ({
                          ...prev,
                          onboardedPreset: e.target.value as MarketingOnboardedPreset,
                        }))
                      }
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                    >
                      <option value="all">All time</option>
                      <option value="last_7d">Joined last 7 days</option>
                      <option value="last_30d">Joined last 30 days</option>
                      <option value="last_90d">Joined last 90 days</option>
                      <option value="custom">Custom date range</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Activity Recency
                    </label>
                    <select
                      value={segmentFilter.activityFilter}
                      onChange={(e) =>
                        setSegmentFilter((prev) => ({
                          ...prev,
                          activityFilter: e.target.value as MarketingActivityFilter,
                        }))
                      }
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                    >
                      <option value="all">Any activity</option>
                      <option value="active_7d">Active in last 7 days</option>
                      <option value="active_30d">Active in last 30 days</option>
                      <option value="inactive_30d">Inactive &gt; 30 days</option>
                      <option value="inactive_60d">Inactive &gt; 60 days</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Per-User Cooldown (Days)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={90}
                      value={segmentFilter.cooldownDays}
                      onChange={(e) =>
                        setSegmentFilter((prev) => ({
                          ...prev,
                          cooldownDays: Math.max(0, Math.min(90, Number(e.target.value) || 0)),
                        }))
                      }
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>

                {segmentFilter.onboardedPreset === 'custom' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        Onboarded From
                      </label>
                      <input
                        type="date"
                        value={segmentFilter.onboardedFrom || ''}
                        onChange={(e) =>
                          setSegmentFilter((prev) => ({ ...prev, onboardedFrom: e.target.value }))
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        Onboarded To
                      </label>
                      <input
                        type="date"
                        value={segmentFilter.onboardedTo || ''}
                        onChange={(e) =>
                          setSegmentFilter((prev) => ({ ...prev, onboardedTo: e.target.value }))
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-4 pt-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Plans:</span>
                    {PLAN_OPTIONS.map((p) => {
                      const active = segmentFilter.plans.includes(p.id);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => togglePlanFilter(p.id)}
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded border cursor-pointer ${
                            active
                              ? 'bg-[#132c54] dark:bg-blue-600 text-white border-[#132c54] dark:border-blue-600'
                              : 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {p.label}
                        </button>
                      );
                    })}
                    {segmentFilter.plans.length === 0 && (
                      <span className="text-[10px] text-slate-400">(All)</span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Status:</span>
                    {(['active', 'suspended'] as const).map((st) => {
                      const active = segmentFilter.statuses.includes(st);
                      return (
                        <button
                          key={st}
                          type="button"
                          onClick={() => toggleStatusFilter(st)}
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded border capitalize cursor-pointer ${
                            active
                              ? 'bg-[#132c54] dark:bg-blue-600 text-white border-[#132c54] dark:border-blue-600'
                              : 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {st}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    disabled={isPreviewingAudience}
                    onClick={() => void handlePreviewAudience()}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {isPreviewingAudience ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Users className="w-3.5 h-3.5" />
                    )}
                    Preview Eligible Audience
                  </button>
                  {audiencePreview && (
                    <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                      {audiencePreview.eligibleCount} eligible · ~{audiencePreview.estimatedMinutes} min send time
                    </span>
                  )}
                </div>

                {audiencePreview && (
                  <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-2 text-[11px]">
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-slate-600 dark:text-slate-300">
                      <span>Scanned: <strong>{audiencePreview.totalBusinessesScanned}</strong></span>
                      <span>Unverified: <strong>{audiencePreview.excluded.unverified}</strong></span>
                      <span>Suppressed: <strong>{audiencePreview.excluded.suppressed}</strong></span>
                      <span>Cooldown: <strong>{audiencePreview.excluded.cooldown}</strong></span>
                      <span>Duplicates: <strong>{audiencePreview.excluded.duplicate}</strong></span>
                      <span>Segment Mismatch: <strong>{audiencePreview.excluded.segmentMismatch}</strong></span>
                    </div>
                    {audiencePreview.sampleRecipients.length > 0 && (
                      <div className="pt-1 border-t border-slate-200 dark:border-slate-800 space-y-1">
                        <div className="font-semibold text-slate-500 dark:text-slate-400">Sample recipients:</div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                          {audiencePreview.sampleRecipients.map((r, idx) => (
                            <div key={idx} className="font-mono text-[10px] text-slate-700 dark:text-slate-300 truncate">
                              {r.maskedEmail} · {r.businessName} ({r.planName})
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* 3. Schedule & Frequency */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                  <CalendarClock className="w-3.5 h-3.5" />
                  3. Schedule &amp; Frequency
                </h3>

                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { id: 'now', label: 'Send Now (Throttled)' },
                      { id: 'once', label: 'Schedule Once' },
                      { id: 'recurring', label: 'Recurring Campaign' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setScheduleMode(m.id)}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                        scheduleMode === m.id
                          ? 'bg-[#132c54] dark:bg-blue-600 text-white border-[#132c54] dark:border-blue-600'
                          : 'bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                {scheduleMode !== 'now' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        {scheduleMode === 'recurring' ? 'First Send Date & Time' : 'Send Date & Time'}
                      </label>
                      <input
                        type="datetime-local"
                        value={sendAtLocal}
                        onChange={(e) => setSendAtLocal(e.target.value)}
                        className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    {scheduleMode === 'recurring' && (
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                            Repeat Every
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={365}
                            value={intervalValue}
                            onChange={(e) => setIntervalValue(Math.max(1, Number(e.target.value) || 1))}
                            className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                            Unit
                          </label>
                          <select
                            value={intervalUnit}
                            onChange={(e) => setIntervalUnit(e.target.value as MarketingIntervalUnit)}
                            className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                          >
                            <option value="days">Days</option>
                            <option value="weeks">Weeks</option>
                            <option value="months">Months</option>
                          </select>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {scheduleMode === 'recurring' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        End Date (Optional)
                      </label>
                      <input
                        type="datetime-local"
                        value={endAtLocal}
                        onChange={(e) => setEndAtLocal(e.target.value)}
                        className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        Max Runs (Optional)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={500}
                        placeholder="Unlimited"
                        value={maxRuns}
                        onChange={(e) => setMaxRuns(e.target.value)}
                        className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Auto-pauses if bounce rate hits ≥ {data?.maxBounceRatePct ?? 3}% or complaints ≥ {data?.maxComplaintRatePct ?? 0.1}%.
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isSavingCampaign}
                      onClick={() => void handleSaveCampaign('draft')}
                      className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-60"
                    >
                      Save Draft
                    </button>
                    <button
                      type="button"
                      disabled={isSavingCampaign}
                      onClick={() => void handleSaveCampaign('scheduled')}
                      className="px-4 py-2 rounded-lg bg-[#132c54] dark:bg-blue-600 hover:bg-[#0e2140] dark:hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      {isSavingCampaign ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Send className="w-3.5 h-3.5" />
                      )}
                      {scheduleMode === 'now' ? 'Queue & Send Now' : 'Schedule Campaign'}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Right column: Sandboxed Preview & Test Send */}
            <div className="xl:col-span-5 xl:sticky xl:top-2 space-y-3">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100">Live Preview</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setPreviewDevice('desktop')}
                      className={`p-1.5 rounded cursor-pointer ${
                        previewDevice === 'desktop'
                          ? 'bg-slate-900 dark:bg-blue-600 text-white'
                          : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                      title="Desktop preview"
                    >
                      <Monitor className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewDevice('mobile')}
                      className={`p-1.5 rounded cursor-pointer ${
                        previewDevice === 'mobile'
                          ? 'bg-slate-900 dark:bg-blue-600 text-white'
                          : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                      title="Mobile preview"
                    >
                      <Smartphone className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[11px] space-y-0.5 text-slate-600 dark:text-slate-300">
                  <div className="truncate">
                    <span className="font-semibold">From:</span> {selectedSender?.displayName} &lt;{selectedSender?.email}&gt;
                  </div>
                  <div className="truncate">
                    <span className="font-semibold">Reply-To:</span> {selectedSender?.replyTo || data?.defaultReplyTo}
                  </div>
                  <div className="truncate">
                    <span className="font-semibold">Subject:</span> {subject || '(No subject)'}
                  </div>
                </div>

                <div className="p-3 bg-slate-100 dark:bg-slate-950 flex justify-center">
                  <iframe
                    title="Email preview"
                    sandbox=""
                    srcDoc={previewHtml}
                    className={`bg-white rounded-lg border border-slate-200 dark:border-slate-800 h-[440px] transition-all ${
                      previewDevice === 'mobile' ? 'w-[340px]' : 'w-full'
                    }`}
                  />
                </div>

                <div className="px-3.5 py-2.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    Test to: {currentUser?.email}
                  </span>
                  <button
                    type="button"
                    disabled={isSendingTest}
                    onClick={() => void handleSendTest()}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-[11px] font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-60"
                  >
                    {isSendingTest ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />}
                    Send Test
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ================= TEMPLATES ================= */}
        {subTab === 'templates' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {(data?.templates || []).map((tpl) => (
              <div
                key={tpl.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                      {tpl.category}
                    </span>
                    {tpl.isSystemDefault && (
                      <span className="text-[10px] text-slate-400">Starter</span>
                    )}
                  </div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">{tpl.name}</h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">{tpl.subject}</p>
                </div>
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => applyTemplateToComposer(tpl)}
                    className="px-3 py-1.5 rounded-lg bg-[#132c54] dark:bg-blue-600 text-white text-[11px] font-semibold cursor-pointer"
                  >
                    Use Template
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteMarketingTemplate(tpl.id).catch((err) =>
                        showToast(err?.message || 'Delete failed.', 'error')
                      );
                      await loadBootstrap(true);
                    }}
                    className="p-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                    title="Delete template"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* ================= SENDERS & WEBHOOK ================= */}
        {subTab === 'senders' && data && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Sender Allowlist</h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Allowed domains: <span className="font-mono">{data.allowedDomains.join(', ')}</span>
                    {data.keyMode === 'sending_only' && ' · Sending-only key (least privilege)'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void loadBootstrap(true, true)}
                  className="text-[11px] font-semibold px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Check Key
                </button>
              </div>

              <div className="space-y-2">
                {data.senders.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5 flex-wrap">
                        <span>{s.displayName}</span>
                        {s.isDefault && (
                          <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
                            Default
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono text-slate-600 dark:text-slate-300 truncate">
                        {s.email} · reply-to: {s.replyTo || data.defaultReplyTo}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {!s.isDefault && (
                        <button
                          type="button"
                          onClick={async () => {
                            await saveMarketingSender({
                              id: s.id,
                              displayName: s.displayName,
                              email: s.email,
                              replyTo: s.replyTo,
                              isDefault: true,
                              status: 'verified',
                            });
                            await loadBootstrap(true);
                          }}
                          className="text-[10px] font-semibold px-2 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-800 cursor-pointer"
                        >
                          Set Default
                        </button>
                      )}
                      {data.senders.length > 1 && (
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteMarketingSender(s.id);
                            await loadBootstrap(true);
                          }}
                          className="p-1.5 rounded text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                          title="Delete sender"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <form onSubmit={handleSaveSender} className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  Add Sender Address
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="Display name (e.g. SokoPoS News)"
                    value={senderDisplayName}
                    onChange={(e) => setSenderDisplayName(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                  />
                  <div className="flex items-center">
                    <input
                      type="text"
                      placeholder="updates"
                      value={senderEmailLocal}
                      onChange={(e) => setSenderEmailLocal(e.target.value)}
                      className="flex-1 min-w-0 px-2.5 py-1.5 rounded-l-lg border border-r-0 border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono text-slate-900 dark:text-slate-100"
                    />
                    <select
                      value={senderDomain}
                      onChange={(e) => setSenderDomain(e.target.value)}
                      className="px-2 py-1.5 rounded-r-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono text-slate-700 dark:text-slate-200"
                    >
                      {data.allowedDomains.map((d) => (
                        <option key={d} value={d}>
                          @{d}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <input
                  type="email"
                  placeholder={`Reply-To (default ${data.defaultReplyTo})`}
                  value={senderReplyTo}
                  onChange={(e) => setSenderReplyTo(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                />
                <div className="flex items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={senderIsDefault}
                      onChange={(e) => setSenderIsDefault(e.target.checked)}
                    />
                    Make default sender
                  </label>
                  <button
                    type="submit"
                    disabled={isSavingSender}
                    className="px-3 py-1.5 rounded-lg bg-[#132c54] dark:bg-blue-600 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                  >
                    {isSavingSender ? 'Saving…' : 'Add Sender'}
                  </button>
                </div>
              </form>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Resend Webhook Setup
                </h3>
                <span
                  className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${statusBadgeClasses(
                    data.webhookConfigured ? 'verified' : 'pending'
                  )}`}
                >
                  {data.webhookConfigured ? 'Secret Configured' : 'Needs Secret'}
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Keep <code className="font-mono">sokopos-production</code> on <strong>Sending access</strong> only.
                In Resend → <strong>Webhooks</strong>, add this single endpoint and store its signing secret in{' '}
                <code className="font-mono">RESEND_WEBHOOK_SECRET</code>.
              </p>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={webhookFullUrl}
                  className="flex-1 min-w-0 px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-[11px] font-mono text-slate-700 dark:text-slate-200"
                />
                <button
                  type="button"
                  onClick={() => void handleCopyWebhook()}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  {copiedWebhook ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedWebhook ? 'Copied' : 'Copy'}
                </button>
              </div>

              <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                <div className="font-bold text-slate-800 dark:text-slate-100">Subscribe to events:</div>
                <div className="font-mono text-[10px] leading-relaxed">
                  email.delivered · email.bounced · email.complained · email.opened · email.clicked
                </div>
                <div className="pt-1 text-slate-500 dark:text-slate-400">
                  Hard bounces and spam complaints auto-suppress recipients immediately; repeated soft bounces (3x)
                  cool down for 30 days. Campaigns auto-pause if bounce rate reaches {data.maxBounceRatePct}%.
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ================= LOGS & SUPPRESSIONS ================= */}
        {subTab === 'logs' && (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setLogsSection('runs')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                  logsSection === 'runs'
                    ? 'bg-slate-900 dark:bg-blue-600 text-white border-slate-900 dark:border-blue-600'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
              >
                Runs &amp; Send Jobs
              </button>
              <button
                type="button"
                onClick={() => setLogsSection('suppressions')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                  logsSection === 'suppressions'
                    ? 'bg-slate-900 dark:bg-blue-600 text-white border-slate-900 dark:border-blue-600'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
              >
                Suppression List ({data?.suppressionCount || 0})
              </button>
            </div>

            {logsSection === 'runs' ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <select
                      aria-label="Filter by run"
                      value={selectedRunFilter}
                      onChange={(e) => setSelectedRunFilter(e.target.value)}
                      className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200"
                    >
                      <option value="">All runs</option>
                      {(filteredRuns.length > 0 ? filteredRuns : data?.recentRuns || []).map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.campaignName} ({new Date(r.startedAt).toLocaleDateString()})
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Filter by job status"
                      value={selectedJobStatus}
                      onChange={(e) => setSelectedJobStatus(e.target.value)}
                      className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200"
                    >
                      <option value="all">All statuses</option>
                      <option value="pending">Pending</option>
                      <option value="sent">Sent</option>
                      <option value="delivered">Delivered</option>
                      <option value="bounced">Bounced</option>
                      <option value="complained">Complained</option>
                      <option value="skipped">Skipped</option>
                      <option value="failed">Failed</option>
                    </select>
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadJobs(selectedRunFilter, selectedJobStatus)}
                    className="text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isLoadingJobs ? 'animate-spin' : ''}`} />
                    Reload
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-950 text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <tr>
                        <th className="px-4 py-2.5">Recipient</th>
                        <th className="px-4 py-2.5">Store</th>
                        <th className="px-4 py-2.5">Status</th>
                        <th className="px-4 py-2.5">Attempts</th>
                        <th className="px-4 py-2.5">Updated</th>
                        <th className="px-4 py-2.5">Notes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {jobs.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                            No send jobs match this filter yet.
                          </td>
                        </tr>
                      ) : (
                        jobs.map((job) => (
                          <tr key={job.id}>
                            <td className="px-4 py-2.5 font-mono text-[11px] text-slate-800 dark:text-slate-200">
                              {job.email}
                            </td>
                            <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                              {job.businessName || '—'}
                            </td>
                            <td className="px-4 py-2.5">
                              <span
                                className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded border ${statusBadgeClasses(
                                  job.status
                                )}`}
                              >
                                {job.status}
                              </span>
                            </td>
                            <td className="px-4 py-2.5 font-mono text-slate-600 dark:text-slate-300">
                              {job.attempts}
                            </td>
                            <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                              {job.updatedAt ? new Date(job.updatedAt).toLocaleString() : '—'}
                            </td>
                            <td className="px-4 py-2.5 text-[11px] text-slate-500 dark:text-slate-400 max-w-[240px] truncate">
                              {job.lastError || job.skipReason || (job.clickedAt ? 'Clicked' : job.openedAt ? 'Opened' : '—')}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
                <form onSubmit={handleAddSuppression} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <input
                    type="email"
                    required
                    placeholder="user@example.com"
                    value={newSuppressEmail}
                    onChange={(e) => setNewSuppressEmail(e.target.value)}
                    className="sm:col-span-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                  />
                  <select
                    value={newSuppressReason}
                    onChange={(e) => setNewSuppressReason(e.target.value as MarketingSuppressionReason)}
                    className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
                  >
                    <option value="admin_block">Admin Block</option>
                    <option value="unsubscribe">Unsubscribe</option>
                    <option value="hard_bounce">Hard Bounce</option>
                    <option value="complaint">Complaint</option>
                  </select>
                  <button
                    type="submit"
                    disabled={isAddingSuppression}
                    className="px-3 py-2 rounded-lg bg-[#132c54] dark:bg-blue-600 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                  >
                    Suppress Email
                  </button>
                  <input
                    type="text"
                    placeholder="Optional note"
                    value={newSuppressNote}
                    onChange={(e) => setNewSuppressNote(e.target.value)}
                    className="sm:col-span-4 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-700 dark:text-slate-200"
                  />
                </form>

                <div className="divide-y divide-slate-100 dark:divide-slate-800 border-t border-slate-100 dark:border-slate-800">
                  {(data?.suppressions || []).length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-400">
                      Suppression list is empty.
                    </div>
                  ) : (
                    (data?.suppressions || []).map((s) => (
                      <div key={s.id} className="py-2.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono text-xs text-slate-900 dark:text-slate-100">{s.email}</span>
                            <span
                              className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded border ${statusBadgeClasses(
                                s.reason
                              )}`}
                            >
                              {s.reason.replace(/_/g, ' ')}
                            </span>
                          </div>
                          {s.note && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {s.note}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await removeMarketingSuppressionApi(s.id);
                            showToast(`Removed ${s.email} from suppressions.`, 'success');
                            await loadBootstrap(true);
                          }}
                          className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline shrink-0 cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </SubTabTransitionPanel>

      {/* Save as Template Modal */}
      <ModalOverlay
        isOpen={isTemplateModalOpen}
        onBackdropClick={() => setIsTemplateModalOpen(false)}
      >
        <form
          onSubmit={handleSaveTemplate}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl w-full max-w-md p-5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Save as Template</h3>
            <button
              type="button"
              onClick={() => setIsTemplateModalOpen(false)}
              className="p-1 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Template Name
            </label>
            <input
              type="text"
              required
              value={tplName}
              onChange={(e) => setTplName(e.target.value)}
              placeholder="e.g. Monthly Product Digest"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Category
            </label>
            <select
              value={tplCategory}
              onChange={(e) => setTplCategory(e.target.value as MarketingTemplate['category'])}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="announcement">Announcement</option>
              <option value="onboarding">Onboarding</option>
              <option value="retention">Retention</option>
              <option value="promotion">Promotion</option>
              <option value="general">General</option>
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setIsTemplateModalOpen(false)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSavingTemplate}
              className="px-3 py-1.5 rounded-lg bg-[#132c54] dark:bg-blue-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {isSavingTemplate ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
              Save Template
            </button>
          </div>
        </form>
      </ModalOverlay>
    </div>
  );
};
