import React, { useState } from 'react';
import { ArrowRight, Check, ChevronDown, Download, Loader2 } from 'lucide-react';
import { PublicSiteHeader } from './common/PublicSiteHeader';
import { AppFooter } from './common/AppFooter';
import { WhatsAppFloatingButton } from './landing/WhatsAppFloatingButton';
import { scrollToTop } from '../utils/scrollUtils';
import { generateHowItWorksPdfAsync } from '../utils/howItWorksPdfGenerator';
import {
  HOW_IT_WORKS_CLOSING_CTA,
  HOW_IT_WORKS_HERO,
  HOW_IT_WORKS_MINI_FAQS,
  HOW_IT_WORKS_STEPS,
} from '../data/howItWorksContent';
import { LegalTab } from '../data/legalContent';
import {
  Step1AddProductsVisual,
  Step2ConnectMpesaDigitaxVisual,
  Step3SellPrintReceiptVisual,
  Step4SyncAutomaticallyVisual,
} from './how-it-works/HowItWorksScenes';

interface HowItWorksPageViewProps {
  isLoggedIn: boolean;
  onBackHome: () => void;
  onNavigateSection: (sectionId: string) => void;
  onNavigatePricing: () => void;
  onNavigateLegal: (tab: LegalTab) => void;
  onLaunchDemo?: () => void;
  onCreateAccount: () => void;
  onAuthAction: () => void;
}

const STEP_VISUALS = [
  <Step1AddProductsVisual key="step-1-visual" />,
  <Step2ConnectMpesaDigitaxVisual key="step-2-visual" />,
  <Step3SellPrintReceiptVisual key="step-3-visual" />,
  <Step4SyncAutomaticallyVisual key="step-4-visual" />,
] as const;

export const HowItWorksPageView: React.FC<HowItWorksPageViewProps> = ({
  isLoggedIn,
  onBackHome,
  onNavigateSection,
  onNavigatePricing,
  onNavigateLegal,
  onCreateAccount,
  onAuthAction,
}) => {
  const [openFaqId, setOpenFaqId] = useState<string | null>(HOW_IT_WORKS_MINI_FAQS[0]?.id ?? null);
  const [pdfState, setPdfState] = useState<'idle' | 'generating' | 'done' | 'error'>('idle');

  const toggleFaq = (id: string) => {
    setOpenFaqId((prev) => (prev === id ? null : id));
  };

  const handleDownloadGuidePdf = async () => {
    if (pdfState === 'generating') return;
    setPdfState('generating');
    try {
      const { blob, fileName } = await generateHowItWorksPdfAsync();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(url), 10000);
      setPdfState('done');
      window.setTimeout(() => {
        setPdfState((prev) => (prev === 'done' ? 'idle' : prev));
      }, 2800);
    } catch (err) {
      console.error('Failed to generate How It Works PDF guide:', err);
      setPdfState('error');
    }
  };

  return (
    <div
      id="how-it-works-page"
      className="min-h-screen w-full flex flex-col bg-[#f4f7f6] text-[#090d16] selection:bg-[#15803d] selection:text-white"
      style={{
        fontFamily: '"Bricolage Grotesque", system-ui, -apple-system, "Segoe UI", sans-serif',
      }}
    >
      <PublicSiteHeader
        currentPage="how-it-works"
        isLoggedIn={isLoggedIn}
        onBrandClick={onBackHome}
        onNavigateSection={onNavigateSection}
        onNavigateHowItWorks={() => scrollToTop(true)}
        onNavigatePricing={onNavigatePricing}
        onAuthAction={onAuthAction}
        loginButtonId="how-it-works-login-btn"
        terminalButtonId="how-it-works-terminal-btn"
      />

      <main className="flex-1 w-full max-w-[1160px] mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-10 pb-14">
        {/* Section Headline & Subhead + Printable Guide Download */}
        <section className="rounded-3xl border border-[#e2e8f0] bg-white px-6 py-9 sm:px-12 sm:py-11 mb-10 sm:mb-12 shadow-xs">
          <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-6">
            <div className="max-w-2xl">
              <h1 className="text-[clamp(1.95rem,4vw,3.1rem)] font-extrabold tracking-[-0.03em] leading-[1.08] text-[#090d16] text-balance mb-3">
                {HOW_IT_WORKS_HERO.title}
              </h1>
              <p className="text-base sm:text-lg text-[#475569] leading-relaxed">
                {HOW_IT_WORKS_HERO.subtitle}
              </p>
            </div>

            <div className="shrink-0 flex flex-col items-start lg:items-end gap-1.5">
              <button
                type="button"
                id="hiw-download-guide-pdf"
                onClick={handleDownloadGuidePdf}
                disabled={pdfState === 'generating'}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-full border border-[#cbd5e1] bg-white hover:bg-[#f8fafc] hover:border-[#94a3b8] text-[#090d16] text-sm font-bold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-70 disabled:cursor-wait"
              >
                {pdfState === 'generating' ? (
                  <>
                    <Loader2 className="w-4 h-4 shrink-0 animate-spin text-[#15803d]" />
                    <span>Preparing PDF…</span>
                  </>
                ) : pdfState === 'done' ? (
                  <>
                    <Check className="w-4 h-4 shrink-0 text-[#15803d]" />
                    <span>Guide Downloaded</span>
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4 shrink-0 text-[#15803d]" />
                    <span>Download Printable Guide (PDF)</span>
                  </>
                )}
              </button>
              {pdfState === 'error' && (
                <p role="status" className="text-xs font-medium text-[#b91c1c]">
                  Could not create PDF. Please try again.
                </p>
              )}
            </div>
          </div>
        </section>

        {/* Clean 2x2 Desktop Card Grid / Vertical Stack on Mobile */}
        <section aria-label="How SokoPoS works in four steps" className="mb-14 sm:mb-16">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6">
            {HOW_IT_WORKS_STEPS.map((step, idx) => (
              <article
                key={step.number}
                id={`setup-step-${step.number}`}
                className="rounded-3xl border border-[#e2e8f0] bg-white p-5 sm:p-6 flex flex-col gap-4"
              >
                <div className="flex items-center justify-between px-1">
                  <span className="text-xs font-extrabold text-[#15803d] tabular-nums">
                    {step.label}
                  </span>
                </div>

                {/* Hybrid Cartoon + Mini UI Visual */}
                {STEP_VISUALS[idx]}

                {/* One Bold Line + Optional Micro-Caption */}
                <div className="px-1 pt-1">
                  <h2 className="text-base sm:text-[17px] leading-snug text-[#090d16] font-normal">
                    <strong className="font-extrabold">{step.boldLead}</strong>{' '}
                    <span className="text-[#334155]">{step.shortLine}</span>
                  </h2>
                  <p className="text-xs sm:text-sm text-[#64748b] mt-1.5">{step.caption}</p>
                </div>
              </article>
            ))}
          </div>
        </section>

        {/* Short Collapsible Mini-FAQ */}
        <section id="hiw-faq" aria-labelledby="hiw-faq-heading" className="mb-14 sm:mb-16">
          <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2 mb-5">
            <div>
              <h2
                id="hiw-faq-heading"
                className="text-2xl sm:text-3xl font-extrabold tracking-[-0.025em] text-[#090d16]"
              >
                Quick answers
              </h2>
            </div>
            <a
              href="/faq"
              onClick={(e) => {
                e.preventDefault();
                onNavigateLegal('faq');
              }}
              className="text-sm font-bold text-[#15803d] hover:text-[#166534] underline underline-offset-4 whitespace-nowrap shrink-0"
            >
              See all FAQs &rarr;
            </a>
          </div>

          <div className="rounded-2xl border border-[#e2e8f0] bg-white divide-y divide-[#e2e8f0] overflow-hidden">
            {HOW_IT_WORKS_MINI_FAQS.map((faq) => {
              const isOpen = openFaqId === faq.id;
              const panelId = `hiw-faq-panel-${faq.id}`;
              const triggerId = `hiw-faq-trigger-${faq.id}`;
              return (
                <div key={faq.id} id={`hiw-faq-${faq.id}`}>
                  <button
                    id={triggerId}
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    onClick={() => toggleFaq(faq.id)}
                    className="w-full min-h-[56px] px-5 sm:px-6 py-4 flex items-center justify-between gap-4 text-left hover:bg-[#f8fafc] transition-colors cursor-pointer"
                  >
                    <span className="text-sm sm:text-base font-bold text-[#090d16] leading-snug">
                      {faq.question}
                    </span>
                    <ChevronDown
                      className={`w-5 h-5 text-[#475569] shrink-0 transition-transform duration-200 ${
                        isOpen ? 'rotate-180 text-[#15803d]' : ''
                      }`}
                    />
                  </button>
                  <div
                    id={panelId}
                    role="region"
                    aria-labelledby={triggerId}
                    hidden={!isOpen}
                    className="px-5 sm:px-6 pb-5 pt-0 text-sm sm:text-[15px] text-[#475569] leading-relaxed max-w-[68ch]"
                  >
                    {faq.answer}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Closing CTA */}
        <section className="rounded-3xl border border-[#e2e8f0] bg-white px-6 py-10 sm:px-10 sm:py-12 text-center shadow-xs">
          <h2 className="text-2xl sm:text-3xl font-extrabold tracking-[-0.025em] text-[#090d16] text-balance mb-6">
            {HOW_IT_WORKS_CLOSING_CTA.lead}
          </h2>
          <div className="flex flex-col items-center gap-4">
            <button
              type="button"
              id="hiw-cta-get-started"
              onClick={onCreateAccount}
              className="inline-flex items-center justify-center gap-2 min-h-[48px] px-8 py-3 rounded-full bg-[#15803d] hover:bg-[#166534] active:bg-[#14532d] text-white text-sm font-bold transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>{HOW_IT_WORKS_CLOSING_CTA.buttonLabel}</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
            <a
              href="/pricing"
              onClick={(e) => {
                e.preventDefault();
                onNavigatePricing();
              }}
              className="inline-flex items-center text-sm font-bold text-[#15803d] hover:text-[#166534] underline underline-offset-4 transition-colors"
            >
              {HOW_IT_WORKS_CLOSING_CTA.pricingLinkLabel} &rarr;
            </a>
          </div>
        </section>
      </main>

      <WhatsAppFloatingButton phoneNumber="+254740463021" />

      <AppFooter
        onBackToLogin={onBackHome}
        onNavigateHowItWorks={() => scrollToTop(true)}
        onNavigatePricing={onNavigatePricing}
        onNavigateLegal={onNavigateLegal}
        activePage="how-it-works"
        idPrefix="hiw-footer"
        theme="light"
      />
    </div>
  );
};
