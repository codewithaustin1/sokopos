import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  Copy,
  Info,
  Search,
  X,
} from 'lucide-react';
import {
  KRA_ITEM_CLASSIFICATIONS,
  type KraItemClassificationEntry,
} from '../data/kraItemClassifications';
import { KRA_LOOKUP_FAQS } from '../utils/seoConfig';
import { PublicSiteHeader } from './common/PublicSiteHeader';
import { AppFooter } from './common/AppFooter';
import { WhatsAppFloatingButton } from './landing/WhatsAppFloatingButton';
import { scrollToTop } from '../utils/scrollUtils';

export interface KraEtimsCodeLookupPageViewProps {
  isLoggedIn: boolean;
  onBackHome: () => void;
  onNavigateSection: (sectionId: string) => void;
  onNavigateHowItWorks: () => void;
  onNavigatePricing: () => void;
  onNavigateLegal: (tab: 'terms' | 'privacy' | 'faq' | 'ownership' | 'compliance') => void;
  onCreateAccount: () => void;
  onAuthAction: () => void;
}

const PAGE_SIZE = 40;

const LEVEL_LABELS: Record<KraItemClassificationEntry['level'], string> = {
  1: 'Segment',
  2: 'Family',
  3: 'Class',
  4: 'Commodity',
};

export const KraEtimsCodeLookupPageView: React.FC<KraEtimsCodeLookupPageViewProps> = ({
  isLoggedIn,
  onBackHome,
  onNavigateSection,
  onNavigateHowItWorks,
  onNavigatePricing,
  onNavigateLegal,
  onCreateAccount,
  onAuthAction,
}) => {
  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [openFaqId, setOpenFaqId] = useState<string | null>(KRA_LOOKUP_FAQS[0].id);

  useEffect(() => {
    scrollToTop(false);
  }, []);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const item of KRA_ITEM_CLASSIFICATIONS) {
      if (item.mainCategory) set.add(item.mainCategory);
    }
    return ['All', ...Array.from(set).sort((a, b) => a.localeCompare(b))];
  }, []);

  const filteredItems = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    const tokens = normalizedQuery ? normalizedQuery.split(/\s+/).filter(Boolean) : [];

    return KRA_ITEM_CLASSIFICATIONS.filter((item) => {
      if (selectedCategory !== 'All' && item.mainCategory !== selectedCategory) {
        return false;
      }
      if (tokens.length === 0) return true;
      const haystack = `${item.code} ${item.name} ${item.mainCategory}`.toLowerCase();
      return tokens.every((tok) => haystack.includes(tok));
    });
  }, [query, selectedCategory]);

  const visibleItems = useMemo(
    () => filteredItems.slice(0, visibleCount),
    [filteredItems, visibleCount]
  );

  const handleQueryChange = (value: string) => {
    setQuery(value);
    setVisibleCount(PAGE_SIZE);
  };

  const handleCategoryChange = (value: string) => {
    setSelectedCategory(value);
    setVisibleCount(PAGE_SIZE);
  };

  const handleCopyCode = async (code: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = code;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopiedCode(code);
      window.setTimeout(() => {
        setCopiedCode((prev) => (prev === code ? null : prev));
      }, 1800);
    } catch {
      // Clipboard API blocked; leave selectable monospace code visible.
    }
  };

  return (
    <div
      id="kra-etims-lookup-page"
      className="min-h-screen w-full flex flex-col bg-[#f4f7f6] text-[#090d16] selection:bg-[#15803d] selection:text-white"
      style={{
        fontFamily: '"Figtree", system-ui, -apple-system, "Segoe UI", sans-serif',
      }}
    >
      <PublicSiteHeader
        currentPage="landing"
        isLoggedIn={isLoggedIn}
        onBrandClick={onBackHome}
        onNavigateSection={onNavigateSection}
        onNavigateHowItWorks={onNavigateHowItWorks}
        onNavigatePricing={onNavigatePricing}
        onAuthAction={onAuthAction}
        loginButtonId="etims-lookup-login-btn"
        terminalButtonId="etims-lookup-terminal-btn"
      />

      <main className="flex-1 w-full max-w-[1160px] mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-10 pb-14 space-y-8">
        {/* Hero */}
        <section className="rounded-3xl border border-[#e2e8f0] bg-white px-6 py-8 sm:px-10 sm:py-10 shadow-xs">
          <div className="max-w-3xl">
            <h1
              className="text-[clamp(1.85rem,4vw,2.9rem)] font-extrabold tracking-[-0.03em] leading-[1.08] text-[#090d16] text-balance mb-3"
              style={{ fontFamily: '"Bricolage Grotesque", system-ui, sans-serif' }}
            >
              KRA eTIMS 8-Digit Item Code Lookup
            </h1>
            <p className="text-base sm:text-lg text-[#475569] leading-relaxed">
              Search and copy from {KRA_ITEM_CLASSIFICATIONS.length.toLocaleString()} official KRA eTIMS classification codes used across Kenyan supermarkets, agrovets, hardware stores, wholesalers, and pharmacies. Free and instant—no sign-in required.
            </p>
          </div>

          {/* Search & Category Controls */}
          <div className="mt-6 grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-7 relative">
              <Search
                className="w-4 h-4 text-[#64748b] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="etims-code-search-input"
                type="search"
                value={query}
                onChange={(e) => handleQueryChange(e.target.value)}
                placeholder="Search item name or 8-digit code (e.g. cement, feed, 10120000)"
                aria-label="Search KRA eTIMS item code or description"
                className="w-full min-h-[46px] pl-10 pr-10 rounded-xl border border-[#cbd5e1] bg-[#f8fafc] focus:bg-white focus:border-[#15803d] focus:ring-2 focus:ring-[#15803d]/20 outline-none text-sm text-[#090d16] placeholder:text-[#64748b] transition"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => handleQueryChange('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-[#64748b] hover:text-[#090d16] hover:bg-[#e2e8f0]/60 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="md:col-span-5">
              <select
                id="etims-category-select"
                value={selectedCategory}
                onChange={(e) => handleCategoryChange(e.target.value)}
                aria-label="Filter by main category"
                className="w-full min-h-[46px] px-3.5 rounded-xl border border-[#cbd5e1] bg-[#f8fafc] focus:bg-white focus:border-[#15803d] focus:ring-2 focus:ring-[#15803d]/20 outline-none text-sm text-[#090d16] cursor-pointer transition"
              >
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat === 'All' ? 'All Categories' : cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748b]">
            <span className="tabular-nums font-medium">
              Showing {visibleItems.length.toLocaleString()} of{' '}
              {filteredItems.length.toLocaleString()} matching{' '}
              {filteredItems.length === 1 ? 'code' : 'codes'}
            </span>
            {(query || selectedCategory !== 'All') && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setSelectedCategory('All');
                  setVisibleCount(PAGE_SIZE);
                }}
                className="font-semibold text-[#15803d] hover:underline cursor-pointer"
              >
                Reset filters
              </button>
            )}
          </div>
        </section>

        {/* Results Table (Desktop) & Cards (Mobile) */}
        <section className="rounded-3xl border border-[#e2e8f0] bg-white overflow-hidden shadow-xs">
          {filteredItems.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <p className="text-base font-bold text-[#090d16]">No matching item codes found</p>
              <p className="text-sm text-[#64748b] mt-1">
                Try a broader keyword (for example, “food”, “fuel”, “metal”, or “animal”) or switch the category filter to All Categories.
              </p>
            </div>
          ) : (
            <>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#f8fafc] border-b border-[#e2e8f0] text-[11px] font-bold uppercase tracking-wider text-[#64748b]">
                      <th className="py-3.5 px-5 w-40">8-Digit Code</th>
                      <th className="py-3.5 px-5">Item Classification</th>
                      <th className="py-3.5 px-5">Main Category</th>
                      <th className="py-3.5 px-5 w-28">Level</th>
                      <th className="py-3.5 px-5 w-32 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#f1f5f9] text-sm">
                    {visibleItems.map((item) => {
                      const isCopied = copiedCode === item.code;
                      return (
                        <tr
                          key={item.code}
                          className="hover:bg-[#f8fafc] transition-colors"
                        >
                          <td className="py-3.5 px-5 font-mono font-bold text-[#090d16] tabular-nums select-all whitespace-nowrap">
                            {item.code}
                          </td>
                          <td className="py-3.5 px-5 font-semibold text-[#0f172a]">
                            {item.name}
                          </td>
                          <td className="py-3.5 px-5 text-[#475569]">
                            {item.mainCategory}
                          </td>
                          <td className="py-3.5 px-5 text-xs font-medium text-[#64748b]">
                            {LEVEL_LABELS[item.level]}
                          </td>
                          <td className="py-3.5 px-5 text-right">
                            <button
                              type="button"
                              onClick={() => void handleCopyCode(item.code)}
                              className={`inline-flex items-center justify-center gap-1.5 min-h-[34px] px-3 rounded-lg text-xs font-bold border transition cursor-pointer whitespace-nowrap ${
                                isCopied
                                  ? 'border-[#15803d] bg-[#ecfdf5] text-[#15803d]'
                                  : 'border-[#cbd5e1] bg-white text-[#0f172a] hover:border-[#94a3b8] hover:bg-[#f8fafc]'
                              }`}
                            >
                              {isCopied ? (
                                <>
                                  <Check className="w-3.5 h-3.5" />
                                  <span>Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="md:hidden divide-y divide-[#e2e8f0]">
                {visibleItems.map((item) => {
                  const isCopied = copiedCode === item.code;
                  return (
                    <div key={item.code} className="p-4 flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-bold text-sm text-[#090d16] tabular-nums select-all">
                            {item.code}
                          </span>
                          <span className="text-[11px] font-semibold text-[#64748b]">
                            {LEVEL_LABELS[item.level]}
                          </span>
                        </div>
                        <p className="text-sm font-semibold text-[#0f172a] leading-snug">
                          {item.name}
                        </p>
                        <p className="text-xs text-[#64748b] truncate">
                          {item.mainCategory}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCopyCode(item.code)}
                        aria-label={`Copy code ${item.code}`}
                        className={`inline-flex items-center justify-center gap-1 min-h-[38px] px-3 rounded-lg text-xs font-bold border shrink-0 transition cursor-pointer ${
                          isCopied
                            ? 'border-[#15803d] bg-[#ecfdf5] text-[#15803d]'
                            : 'border-[#cbd5e1] bg-white text-[#0f172a]'
                        }`}
                      >
                        {isCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{isCopied ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  );
                })}
              </div>

              {visibleItems.length < filteredItems.length && (
                <div className="p-5 bg-[#f8fafc] border-t border-[#e2e8f0] text-center">
                  <button
                    type="button"
                    onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                    className="inline-flex items-center justify-center min-h-[42px] px-6 rounded-full border border-[#cbd5e1] bg-white hover:bg-[#f1f5f9] text-sm font-bold text-[#090d16] transition cursor-pointer"
                  >
                    Show {Math.min(PAGE_SIZE, filteredItems.length - visibleItems.length)} more codes
                  </button>
                </div>
              )}
            </>
          )}
        </section>

        {/* Educational disclaimer */}
        <div className="rounded-2xl border border-[#cbd5e1]/80 bg-white px-5 py-4 flex items-start gap-3 text-xs sm:text-sm text-[#475569] leading-relaxed">
          <Info className="w-4 h-4 text-[#15803d] shrink-0 mt-0.5" aria-hidden="true" />
          <p>
            <strong className="text-[#090d16]">Educational reference only.</strong> This tool lists the 1,000-entry KRA eTIMS classification catalog for quick lookup. Always verify final item codes and VAT status inside your official KRA eTIMS portal or Digitax account before issuing live tax invoices.
          </p>
        </div>

        {/* Subtle conversion banner + Start Free button */}
        <section className="rounded-3xl border border-[#e2e8f0] bg-white px-6 py-8 sm:px-10 sm:py-9 flex flex-col sm:flex-row sm:items-center justify-between gap-5 shadow-xs">
          <div className="max-w-xl">
            <h2
              className="text-xl sm:text-2xl font-extrabold tracking-[-0.02em] text-[#090d16]"
              style={{ fontFamily: '"Bricolage Grotesque", system-ui, sans-serif' }}
            >
              Found your codes? Load them into SokoPoS.
            </h2>
            <p className="text-sm sm:text-[15px] text-[#475569] mt-1 leading-relaxed">
              Match M-Pesa payments, track stock across branches, and switch on optional KRA eTIMS invoicing only when you are ready.
            </p>
          </div>
          <button
            type="button"
            id="etims-lookup-cta-start-free"
            onClick={onCreateAccount}
            className="inline-flex items-center justify-center gap-2 min-h-[46px] px-7 py-3 rounded-full bg-[#15803d] hover:bg-[#166534] active:bg-[#14532d] text-white text-sm font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>Start Free</span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>
        </section>

        {/* Mini FAQ (synced verbatim with FAQPage JSON-LD) */}
        <section className="space-y-3">
          <h2
            className="text-xl sm:text-2xl font-extrabold tracking-[-0.02em] text-[#090d16]"
            style={{ fontFamily: '"Bricolage Grotesque", system-ui, sans-serif' }}
          >
            Frequently Asked Questions
          </h2>
          <div className="rounded-2xl border border-[#e2e8f0] bg-white divide-y divide-[#e2e8f0] overflow-hidden">
            {KRA_LOOKUP_FAQS.map((faq) => {
              const isOpen = openFaqId === faq.id;
              return (
                <div key={faq.id}>
                  <button
                    type="button"
                    onClick={() => setOpenFaqId(isOpen ? null : faq.id)}
                    aria-expanded={isOpen}
                    className="w-full px-5 sm:px-6 py-4 flex items-center justify-between gap-4 text-left cursor-pointer hover:bg-[#f8fafc] transition-colors"
                  >
                    <span className="text-sm sm:text-[15px] font-bold text-[#090d16]">
                      {faq.question}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-[#64748b] shrink-0 transition-transform ${
                        isOpen ? 'rotate-180 text-[#15803d]' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="px-5 sm:px-6 pb-4 text-sm text-[#475569] leading-relaxed">
                      {faq.answer}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </main>

      <WhatsAppFloatingButton phoneNumber="+254740463021" />

      <AppFooter
        onBackToLogin={onBackHome}
        onNavigateHowItWorks={onNavigateHowItWorks}
        onNavigatePricing={onNavigatePricing}
        onNavigateLegal={onNavigateLegal}
        activePage="etims-lookup"
        idPrefix="etims-lookup-footer"
        theme="light"
      />
    </div>
  );
};
