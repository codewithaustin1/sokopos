import React from 'react';
import { AppLogo } from './AppLogo';
import { usePos } from '../../context/PosContext';
import { scrollToTop } from '../../utils/scrollUtils';

export interface AppFooterProps {
  onBackToLogin?: () => void;
  onNavigateHowItWorks?: () => void;
  onNavigatePricing?: () => void;
  onNavigatePartners?: () => void;
  onNavigateLegal?: (tab: 'terms' | 'privacy' | 'faq' | 'ownership' | 'compliance') => void;
  onNavigateEtimsLookup?: () => void;
  activePage?: 'pricing' | 'how-it-works' | 'etims-lookup' | 'terms' | 'privacy' | 'faq' | 'ownership' | 'compliance' | 'landing';
  idPrefix?: string;
  className?: string;
  loginBgGraphic?: string | null;
  theme?: 'dark' | 'light';
}

export const AppFooter: React.FC<AppFooterProps> = ({
  onBackToLogin,
  onNavigateHowItWorks,
  onNavigatePricing,
  onNavigatePartners,
  onNavigateLegal,
  onNavigateEtimsLookup,
  activePage,
  idPrefix = 'footer',
  className = '',
  loginBgGraphic: propLoginBgGraphic,
  theme = 'dark',
}) => {
  const { loginBgGraphic: contextLoginBgGraphic, t, setIsAffiliateModalOpen } = usePos();
  const loginBgGraphic = propLoginBgGraphic ?? contextLoginBgGraphic;

  const handleHowItWorksClick = () => {
    if (activePage === 'how-it-works') {
      scrollToTop(true);
    } else if (onNavigateHowItWorks) {
      onNavigateHowItWorks();
    } else {
      window.history.pushState(null, '', '/how-it-works');
      window.dispatchEvent(new Event('sokopos-route-change'));
      scrollToTop(true);
    }
  };

  const handlePricingClick = () => {
    if (activePage === 'pricing') {
      scrollToTop(true);
    } else if (onNavigatePricing) {
      onNavigatePricing();
    } else {
      window.history.pushState(null, '', '/pricing');
      window.dispatchEvent(new Event('sokopos-route-change'));
      scrollToTop(true);
    }
  };

  const handleEtimsLookupClick = () => {
    if (activePage === 'etims-lookup') {
      scrollToTop(true);
    } else if (onNavigateEtimsLookup) {
      onNavigateEtimsLookup();
    } else {
      window.history.pushState(null, '', '/tools/kra-etims-code-lookup');
      window.dispatchEvent(new Event('sokopos-route-change'));
      scrollToTop(true);
    }
  };

  const handleLegalClick = (tab: 'terms' | 'privacy' | 'faq' | 'ownership' | 'compliance') => {
    if (onNavigateLegal) {
      onNavigateLegal(tab);
    } else {
      window.history.pushState(null, '', `/${tab}`);
      window.dispatchEvent(new Event('sokopos-route-change'));
      scrollToTop(true);
    }
  };

  const handleLogoClick = () => {
    if (onBackToLogin) {
      onBackToLogin();
    } else {
      window.history.pushState(null, '', '/');
      window.dispatchEvent(new Event('sokopos-route-change'));
      scrollToTop(true);
    }
  };

  const isLight = theme === 'light';

  return (
    <footer
      className={`px-6 pt-6 pb-24 sm:pb-7 border-t text-center text-xs shrink-0 relative z-10 transition-colors ${
        isLight
          ? 'border-[#d9e1e6] bg-[#f4f7f6] text-[#4c5a6b]'
          : loginBgGraphic
          ? 'border-white/10 bg-[#0F1613]/70 backdrop-blur-md text-[#9FB2A7]'
          : 'border-[#2B3A32] bg-[#0F1613] text-[#9FB2A7]'
      } ${className}`}
    >
      <div className="max-w-5xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 text-[11px] sm:pr-72">
        {/* Brand Logo & Copyright statement */}
        <div className={`flex items-center gap-2.5 flex-wrap justify-center ${isLight ? 'text-[#4c5a6b]' : 'text-[#9FB2A7]'}`}>
          <AppLogo theme={theme} size="sm" onClick={handleLogoClick} />
          <span className={`hidden sm:inline ${isLight ? 'text-[#d9e1e6]' : 'text-[#2B3A32]'}`}>•</span>
          <span>{t('footer_copyright', '© 2026 Sokoplus Horizon · SokoPoS™ · All rights reserved')}</span>
        </div>

        {/* Legal & Pricing Navigation Links (Crawlable <a href> clean paths) */}
        <div className="flex items-center gap-2.5 sm:gap-4 flex-wrap justify-center font-medium">
          <a
            href="/how-it-works"
            id={`${idPrefix}-how-it-works-btn`}
            onClick={(e) => {
              e.preventDefault();
              handleHowItWorksClick();
            }}
            className={`transition cursor-pointer ${
              activePage === 'how-it-works'
                ? isLight ? 'text-[#15803d] font-bold' : 'text-[#4CC38A] font-bold'
                : isLight ? 'text-[#4c5a6b] hover:text-[#15803d]' : 'text-[#9FB2A7] hover:text-[#4CC38A]'
            }`}
          >
            {t('footer_how_it_works', 'How It Works')}
          </a>
          <span className={isLight ? 'text-[#d9e1e6]' : 'text-[#2B3A32]'}>•</span>
          <a
            href="/pricing"
            id={`${idPrefix}-pricing-btn`}
            onClick={(e) => {
              e.preventDefault();
              handlePricingClick();
            }}
            className={`transition cursor-pointer ${
              activePage === 'pricing'
                ? isLight ? 'text-[#1565d8] font-bold' : 'text-[#4CC38A] font-bold'
                : isLight ? 'text-[#4c5a6b] hover:text-[#1565d8]' : 'text-[#9FB2A7] hover:text-[#4CC38A]'
            }`}
          >
            {t('footer_pricing', 'Pricing')}
          </a>
          <span className={isLight ? 'text-[#d9e1e6]' : 'text-[#2B3A32]'}>•</span>
          <a
            href="/tools/kra-etims-code-lookup"
            id={`${idPrefix}-etims-lookup-btn`}
            onClick={(e) => {
              e.preventDefault();
              handleEtimsLookupClick();
            }}
            className={`transition cursor-pointer ${
              activePage === 'etims-lookup'
                ? isLight ? 'text-[#15803d] font-bold' : 'text-[#4CC38A] font-bold'
                : isLight ? 'text-[#4c5a6b] hover:text-[#15803d]' : 'text-[#9FB2A7] hover:text-[#4CC38A]'
            }`}
          >
            {t('footer_etims_lookup', 'eTIMS Code Lookup')}
          </a>
          <span className={isLight ? 'text-[#d9e1e6]' : 'text-[#2B3A32]'}>•</span>
          <button
            type="button"
            id={`${idPrefix}-partners-btn`}
            onClick={() => {
              if (onNavigatePartners) {
                onNavigatePartners();
              } else {
                setIsAffiliateModalOpen(true);
              }
            }}
            className={`transition cursor-pointer ${
              isLight ? 'text-[#4c5a6b] hover:text-[#1565d8]' : 'text-[#9FB2A7] hover:text-[#4CC38A]'
            }`}
          >
            {t('footer_partners', 'Partner Program')}
          </button>
          <span className={isLight ? 'text-[#d9e1e6]' : 'text-[#2B3A32]'}>•</span>
          <a
            href="/terms"
            id={`${idPrefix}-terms-btn`}
            onClick={(e) => {
              e.preventDefault();
              handleLegalClick('terms');
            }}
            className={`transition cursor-pointer ${
              activePage === 'terms'
                ? isLight ? 'text-[#1565d8] font-bold' : 'text-[#4CC38A] font-bold'
                : isLight ? 'text-[#4c5a6b] hover:text-[#1565d8]' : 'text-[#9FB2A7] hover:text-[#4CC38A]'
            }`}
          >
            {t('footer_terms', 'Terms of Service')}
          </a>
          <span className={isLight ? 'text-[#d9e1e6]' : 'text-[#2B3A32]'}>•</span>
          <a
            href="/privacy"
            id={`${idPrefix}-privacy-btn`}
            onClick={(e) => {
              e.preventDefault();
              handleLegalClick('privacy');
            }}
            className={`transition cursor-pointer ${
              activePage === 'privacy'
                ? isLight ? 'text-[#1565d8] font-bold' : 'text-[#4CC38A] font-bold'
                : isLight ? 'text-[#4c5a6b] hover:text-[#1565d8]' : 'text-[#9FB2A7] hover:text-[#4CC38A]'
            }`}
          >
            {t('footer_privacy', 'Privacy Policy')}
          </a>
          <span className={isLight ? 'text-[#d9e1e6]' : 'text-[#2B3A32]'}>•</span>
          <a
            href="/faq"
            id={`${idPrefix}-faq-btn`}
            onClick={(e) => {
              e.preventDefault();
              handleLegalClick('faq');
            }}
            className={`transition cursor-pointer ${
              activePage === 'faq'
                ? isLight ? 'text-[#1565d8] font-bold' : 'text-[#4CC38A] font-bold'
                : isLight ? 'text-[#4c5a6b] hover:text-[#1565d8]' : 'text-[#9FB2A7] hover:text-[#4CC38A]'
            }`}
          >
            {t('footer_faqs', 'FAQs')}
          </a>
          <span className={isLight ? 'text-[#d9e1e6]' : 'text-[#2B3A32]'}>•</span>
          <a
            href="/ownership"
            id={`${idPrefix}-legal-notice-btn`}
            onClick={(e) => {
              e.preventDefault();
              handleLegalClick('ownership');
            }}
            className={`transition cursor-pointer ${
              activePage === 'ownership'
                ? isLight ? 'text-[#1565d8] font-bold' : 'text-[#4CC38A] font-bold'
                : isLight ? 'text-[#4c5a6b] hover:text-[#1565d8]' : 'text-[#9FB2A7] hover:text-[#4CC38A]'
            }`}
          >
            {t('footer_legal_ip', 'Legal & IP')}
          </a>
          <span className={isLight ? 'text-[#d9e1e6]' : 'text-[#2B3A32]'}>•</span>
          <button
            type="button"
            id={`${idPrefix}-scroll-to-top-btn`}
            onClick={() => scrollToTop(true)}
            className={`transition cursor-pointer font-medium ${
              isLight ? 'text-[#4c5a6b] hover:text-[#1565d8]' : 'text-[#9FB2A7] hover:text-[#4CC38A]'
            }`}
            aria-label="Scroll to top of page"
          >
            {t('footer_scroll_top', 'Scroll to Top ↑')}
          </button>
        </div>
      </div>
    </footer>
  );
};
