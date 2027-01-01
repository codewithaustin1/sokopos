import React, { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Plus,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Store,
  WifiOff,
  RotateCcw,
  KeyRound,
} from 'lucide-react';
import { PublicSiteHeader } from './common/PublicSiteHeader';
import { AppFooter } from './common/AppFooter';
import { WhatsAppFloatingButton } from './landing/WhatsAppFloatingButton';
import { scrollToTop } from '../utils/scrollUtils';
import {
  HOW_IT_WORKS_DAY_ONE_READY,
  HOW_IT_WORKS_HERO,
  HOW_IT_WORKS_MINI_FAQS,
  HOW_IT_WORKS_OPTIONAL_ADDONS,
  HOW_IT_WORKS_RESILIENCE_ITEMS,
  HOW_IT_WORKS_SETUP_STEPS,
  HOW_IT_WORKS_SHIFT_STAGES,
} from '../data/howItWorksContent';
import { LegalTab } from '../data/legalContent';

interface HowItWorksPageViewProps {
  isLoggedIn: boolean;
  onBackHome: () => void;
  onNavigateSection: (sectionId: string) => void;
  onNavigatePricing: () => void;
  onNavigateLegal: (tab: LegalTab) => void;
  onLaunchDemo: () => void;
  onCreateAccount: () => void;
  onAuthAction: () => void;
}

const RESILIENCE_ICONS = [WifiOff, Smartphone, RotateCcw, KeyRound] as const;

export const HowItWorksPageView: React.FC<HowItWorksPageViewProps> = ({
  isLoggedIn,
  onBackHome,
  onNavigateSection,
  onNavigatePricing,
  onNavigateLegal,
  onLaunchDemo,
  onCreateAccount,
  onAuthAction,
}) => {
  const [openFaqId, setOpenFaqId] = useState<string | null>(HOW_IT_WORKS_MINI_FAQS[0]?.id ?? null);

  const toggleFaq = (id: string) => {
    setOpenFaqId((prev) => (prev === id ? null : id));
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
        {/* Compact Editorial Hero */}
        <section className="rounded-3xl border border-[#e2e8f0] bg-white px-6 py-9 sm:px-12 sm:py-12 mb-12 sm:mb-16 shadow-xs">
          <div className="max-w-3xl">
            <h1 className="text-[clamp(1.95rem,4vw,3.15rem)] font-extrabold tracking-[-0.03em] leading-[1.08] text-[#090d16] text-balance mb-4">
              {HOW_IT_WORKS_HERO.title}
            </h1>
            <p className="text-base sm:text-lg text-[#475569] leading-relaxed max-w-[60ch] mb-7">
              {HOW_IT_WORKS_HERO.subtitle}
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onLaunchDemo}
                className="inline-flex items-center justify-center gap-2 min-h-[46px] px-6 py-2.5 rounded-full bg-[#15803d] hover:bg-[#166534] active:bg-[#14532d] text-white text-sm font-bold transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>Try in Test Mode</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
              <button
                type="button"
                onClick={onCreateAccount}
                className="inline-flex items-center justify-center gap-2 min-h-[46px] px-6 py-2.5 rounded-full bg-white hover:bg-[#f8fafc] border border-[#090d16] text-[#090d16] text-sm font-bold transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>Create free shop account</span>
              </button>
              <a
                href="/pricing"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigatePricing();
                }}
                className="inline-flex items-center min-h-[44px] px-2 text-sm font-bold text-[#15803d] hover:text-[#166534] underline underline-offset-4 transition-colors whitespace-nowrap"
              >
                Compare plans &amp; pricing &rarr;
              </a>
            </div>
          </div>
        </section>

        {/* 01. Your First 15 Minutes */}
        <section aria-labelledby="hiw-setup-heading" className="mb-14 sm:mb-20">
          <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2 mb-6">
            <div>
              <h2
                id="hiw-setup-heading"
                className="text-2xl sm:text-3xl font-extrabold tracking-[-0.025em] text-[#090d16]"
              >
                01. Your first 15 minutes
              </h2>
              <p className="text-sm sm:text-base text-[#475569] mt-1">
                Four straightforward steps from signup to ringing up your first receipt.
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#15803d] tabular-nums shrink-0">
              <Clock3 className="w-4 h-4 shrink-0" />
              About 15 min total
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
            {HOW_IT_WORKS_SETUP_STEPS.map((step) => (
              <article
                key={step.number}
                id={`setup-step-${step.number}`}
                className="rounded-2xl border border-[#e2e8f0] bg-white p-6 sm:p-7 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between gap-4 mb-3">
                    <span className="text-sm font-extrabold text-[#15803d] tabular-nums">
                      Step {step.number}
                    </span>
                    <span className="text-xs font-semibold text-[#475569] tabular-nums">
                      ~{step.duration}
                    </span>
                  </div>
                  <h3 className="text-xl font-extrabold tracking-[-0.015em] text-[#090d16] mb-2">
                    {step.title}
                  </h3>
                  <p className="text-sm sm:text-[15px] text-[#475569] leading-relaxed mb-4">
                    {step.summary}
                  </p>
                </div>
                <ul className="space-y-2 pt-3 border-t border-[#e2e8f0]">
                  {step.details.map((detail) => (
                    <li
                      key={detail}
                      className="flex items-start gap-2.5 text-sm text-[#334155] leading-snug"
                    >
                      <CheckCircle2 className="w-4 h-4 text-[#15803d] shrink-0 mt-0.5" />
                      <span>{detail}</span>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </section>

        {/* 02. A Normal Day at the Counter */}
        <section aria-labelledby="hiw-shift-heading" className="mb-14 sm:mb-20">
          <div className="mb-6">
            <h2
              id="hiw-shift-heading"
              className="text-2xl sm:text-3xl font-extrabold tracking-[-0.025em] text-[#090d16]"
            >
              02. A normal day at the counter
            </h2>
            <p className="text-sm sm:text-base text-[#475569] mt-1">
              From unlocking the drawer at dawn to locking up with balanced books at night.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-5">
            {HOW_IT_WORKS_SHIFT_STAGES.map((stage, idx) => (
              <article
                key={stage.stage}
                className="rounded-2xl border border-[#e2e8f0] bg-white p-6 flex flex-col"
              >
                <div className="flex items-center justify-between gap-2 mb-3">
                  <span className="text-xs font-extrabold uppercase tracking-[0.06em] text-[#15803d]">
                    {stage.stage}
                  </span>
                  <span className="text-xs font-semibold text-[#64748b] tabular-nums">
                    0{idx + 1} · {stage.timeHint}
                  </span>
                </div>
                <h3 className="text-lg sm:text-xl font-extrabold tracking-[-0.015em] text-[#090d16] mb-2">
                  {stage.title}
                </h3>
                <p className="text-sm text-[#475569] leading-relaxed mb-4">
                  {stage.summary}
                </p>
                <ul className="space-y-2 mt-auto pt-3 border-t border-[#e2e8f0]">
                  {stage.highlights.map((item) => (
                    <li
                      key={item}
                      className="flex items-start gap-2.5 text-sm text-[#334155] leading-snug"
                    >
                      <CheckCircle2 className="w-4 h-4 text-[#15803d] shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </section>

        {/* 03. When Things Go Wrong */}
        <section
          aria-labelledby="hiw-resilience-heading"
          className="rounded-3xl border border-[#e2e8f0] bg-white p-6 sm:p-10 mb-14 sm:mb-20"
        >
          <div className="max-w-2xl mb-6">
            <h2
              id="hiw-resilience-heading"
              className="text-2xl sm:text-3xl font-extrabold tracking-[-0.025em] text-[#090d16]"
            >
              03. When things go wrong
            </h2>
            <p className="text-sm sm:text-base text-[#475569] mt-1 leading-relaxed">
              Network drops, direct Till transfers, and honest mistakes happen in every busy shop. Here is how SokoPoS keeps your counter moving.
            </p>
          </div>

          <div className="divide-y divide-[#e2e8f0]">
            {HOW_IT_WORKS_RESILIENCE_ITEMS.map((item, idx) => {
              const Icon = RESILIENCE_ICONS[idx] ?? ShieldCheck;
              return (
                <article
                  key={item.scenario}
                  className="py-5 first:pt-2 last:pb-0 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-start"
                >
                  <div className="md:col-span-4 flex items-start gap-3">
                    <div className="w-9 h-9 rounded-xl bg-[#f0fdf4] border border-[#bbf7d0] flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4 text-[#15803d]" />
                    </div>
                    <h3 className="text-base font-extrabold text-[#090d16] leading-snug pt-1">
                      {item.scenario}
                    </h3>
                  </div>
                  <div className="md:col-span-8 space-y-1.5 pl-12 md:pl-0">
                    <p className="text-sm sm:text-[15px] text-[#475569] leading-relaxed">
                      {item.answer}
                    </p>
                    <p className="text-sm font-semibold text-[#15803d]">
                      {item.outcome}
                    </p>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* 04. What You Need on Day One */}
        <section aria-labelledby="hiw-ready-heading" className="mb-14 sm:mb-20">
          <div className="mb-6">
            <h2
              id="hiw-ready-heading"
              className="text-2xl sm:text-3xl font-extrabold tracking-[-0.025em] text-[#090d16]"
            >
              04. What you need on day one
            </h2>
            <p className="text-sm sm:text-base text-[#475569] mt-1">
              Start with what is already on your counter, then add extras only when your shop needs them.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
            <div className="rounded-2xl border border-[#e2e8f0] bg-white p-6 sm:p-7">
              <div className="flex items-center gap-2.5 mb-4">
                <Store className="w-5 h-5 text-[#15803d] shrink-0" />
                <h3 className="text-lg font-extrabold text-[#090d16]">Ready on day one</h3>
              </div>
              <ul className="space-y-3.5">
                {HOW_IT_WORKS_DAY_ONE_READY.map((item) => (
                  <li key={item.label} className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#15803d] shrink-0 mt-1" />
                    <div>
                      <p className="text-sm font-bold text-[#090d16]">{item.label}</p>
                      <p className="text-sm text-[#475569] leading-snug mt-0.5">{item.detail}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-2xl border border-[#e2e8f0] bg-white p-6 sm:p-7">
              <div className="flex items-center gap-2.5 mb-4">
                <Sparkles className="w-5 h-5 text-[#475569] shrink-0" />
                <h3 className="text-lg font-extrabold text-[#090d16]">Optional later</h3>
              </div>
              <ul className="space-y-3.5">
                {HOW_IT_WORKS_OPTIONAL_ADDONS.map((item) => (
                  <li key={item.label} className="flex items-start gap-2.5">
                    <Plus className="w-4 h-4 text-[#475569] shrink-0 mt-1" />
                    <div>
                      <p className="text-sm font-bold text-[#090d16]">{item.label}</p>
                      <p className="text-sm text-[#475569] leading-snug mt-0.5">{item.detail}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* Short Collapsible Mini-FAQ */}
        <section id="hiw-faq" aria-labelledby="hiw-faq-heading" className="mb-14 sm:mb-20">
          <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2 mb-5">
            <div>
              <h2
                id="hiw-faq-heading"
                className="text-2xl sm:text-3xl font-extrabold tracking-[-0.025em] text-[#090d16]"
              >
                Quick answers before you start
              </h2>
              <p className="text-sm sm:text-base text-[#475569] mt-1">
                Common questions shop owners ask before switching from books or an old till.
              </p>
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

        {/* Closing Conversion Block */}
        <section className="rounded-3xl border border-[#e2e8f0] bg-white px-6 py-10 sm:px-10 sm:py-12 text-center shadow-xs">
          <h2 className="text-2xl sm:text-3xl font-extrabold tracking-[-0.025em] text-[#090d16] text-balance mb-3">
            Ready to try SokoPoS on your counter?
          </h2>
          <p className="text-sm sm:text-base text-[#475569] max-w-[52ch] mx-auto leading-relaxed mb-7">
            Ring up a sample sale right now in Test Mode, or create a free shop account and move at your own pace.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 mb-5">
            <button
              type="button"
              id="hiw-cta-test-mode"
              onClick={onLaunchDemo}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[48px] px-7 py-3 rounded-full bg-[#15803d] hover:bg-[#166534] active:bg-[#14532d] text-white text-sm font-bold transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>Try in Test Mode</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
            <button
              type="button"
              id="hiw-cta-create-account"
              onClick={onCreateAccount}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[48px] px-7 py-3 rounded-full bg-white hover:bg-[#f8fafc] border border-[#090d16] text-[#090d16] text-sm font-bold transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>Create free shop account</span>
            </button>
          </div>
          <a
            href="/pricing"
            onClick={(e) => {
              e.preventDefault();
              onNavigatePricing();
            }}
            className="inline-flex items-center text-sm font-bold text-[#15803d] hover:text-[#166534] underline underline-offset-4 transition-colors"
          >
            Compare plans &amp; pricing &rarr;
          </a>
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
