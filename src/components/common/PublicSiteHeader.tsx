import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Monitor } from 'lucide-react';
import { AppLogo } from './AppLogo';
import { MobileHeaderNav } from './MobileHeaderNav';
import { PWAInstallButton } from '../PWAInstallButton';

interface PublicSiteHeaderProps {
  currentPage: 'landing' | 'pricing' | 'how-it-works';
  isLoggedIn: boolean;
  onBrandClick: () => void;
  onNavigateSection: (sectionId: string) => void;
  onNavigateHowItWorks?: () => void;
  onNavigatePricing: () => void;
  onAuthAction: () => void;
  loginButtonId?: string;
  terminalButtonId?: string;
}

const SECTION_NAV_ITEMS: { id: string; label: string }[] = [
  { id: 'solutions', label: 'Solutions' },
  { id: 'payments', label: 'Platform' },
  { id: 'hardware', label: 'Hardware' },
];

export const PublicSiteHeader: React.FC<PublicSiteHeaderProps> = ({
  currentPage,
  isLoggedIn,
  onBrandClick,
  onNavigateSection,
  onNavigateHowItWorks,
  onNavigatePricing,
  onAuthAction,
  loginButtonId = 'top-nav-login-btn',
  terminalButtonId = 'top-nav-pos-terminal-btn',
}) => {
  const isPricingActive = currentPage === 'pricing';
  const isHowItWorksActive = currentPage === 'how-it-works';
  const isFixed = !isLoggedIn;

  const handleHowItWorksClick = () => {
    if (onNavigateHowItWorks) {
      onNavigateHowItWorks();
    } else if (typeof window !== 'undefined') {
      window.history.pushState(null, '', '/how-it-works');
      window.dispatchEvent(new Event('sokopos-route-change'));
    }
  };
  const headerRef = useRef<HTMLElement>(null);
  const [headerHeight, setHeaderHeight] = useState<number>(69);

  useEffect(() => {
    if (!isFixed) return;
    const el = headerRef.current;
    if (!el) return;

    const updateHeight = () => {
      const nextHeight = Math.ceil(el.getBoundingClientRect().height);
      if (nextHeight > 0) {
        setHeaderHeight(nextHeight);
      }
    };

    updateHeight();

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(updateHeight);
      observer.observe(el);
      return () => observer.disconnect();
    }

    window.addEventListener('resize', updateHeight);
    return () => window.removeEventListener('resize', updateHeight);
  }, [isFixed]);

  return (
    <>
      <header
        ref={headerRef}
        className={`px-4 sm:px-8 py-3.5 border-b border-[#e2e8f0] bg-[#f4f7f6]/95 backdrop-blur-md shadow-xs flex items-center justify-between gap-4 sm:gap-8 shrink-0 transition-colors ${
          isFixed ? 'fixed top-0 left-0 right-0 z-30 w-full' : 'sticky top-0 z-30'
        }`}
      >
        {/* Brand */}
        <AppLogo theme="light" size="md" onClick={onBrandClick} />

        {/* Quick Nav Anchors for Desktop Visitors */}
        <nav
          aria-label="Primary navigation"
          className="hidden lg:flex items-center gap-7 text-sm font-bold tracking-tight text-[#090d16]"
        >
          {SECTION_NAV_ITEMS.map((item) => (
            <a
              key={item.id}
              href={`#${item.id}`}
              onClick={(e) => {
                e.preventDefault();
                onNavigateSection(item.id);
              }}
              className="relative py-1 text-[#090d16] hover:text-[#28a745] transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#28a745] after:content-[''] after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:rounded-full after:bg-[#28a745] after:origin-left after:scale-x-0 hover:after:scale-x-100 focus-visible:after:scale-x-100 after:transition-transform after:duration-150 motion-reduce:after:transition-none"
            >
              {item.label}
            </a>
          ))}

          <a
            href="/how-it-works"
            aria-current={isHowItWorksActive ? 'page' : undefined}
            onClick={(e) => {
              e.preventDefault();
              handleHowItWorksClick();
            }}
            className={`relative py-1 transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#28a745] after:content-[''] after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:rounded-full after:bg-[#28a745] after:origin-left after:transition-transform after:duration-150 motion-reduce:after:transition-none ${
              isHowItWorksActive
                ? 'text-[#28a745] after:scale-x-100'
                : 'text-[#090d16] hover:text-[#28a745] after:scale-x-0 hover:after:scale-x-100 focus-visible:after:scale-x-100'
            }`}
          >
            How It Works
          </a>

          <a
            href="/pricing"
            aria-current={isPricingActive ? 'page' : undefined}
            onClick={(e) => {
              e.preventDefault();
              onNavigatePricing();
            }}
            className={`relative py-1 transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#28a745] after:content-[''] after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:rounded-full after:bg-[#28a745] after:origin-left after:transition-transform after:duration-150 motion-reduce:after:transition-none ${
              isPricingActive
                ? 'text-[#28a745] after:scale-x-100'
                : 'text-[#090d16] hover:text-[#28a745] after:scale-x-0 hover:after:scale-x-100 focus-visible:after:scale-x-100'
            }`}
          >
            Pricing
          </a>
        </nav>

        {/* Action Buttons & Mobile Hamburger Menu */}
        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
          <PWAInstallButton variant="compact" className="hidden sm:inline-flex" />

          {isLoggedIn && (
            <button
              type="button"
              id={terminalButtonId}
              onClick={onAuthAction}
              className="px-3.5 py-2 min-h-[40px] rounded-xl bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-md shadow-emerald-500/20 transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <Monitor className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Open Till</span>
              <span className="sm:hidden">Till</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            </button>
          )}

          {/* Mobile Hamburger Menu */}
          <MobileHeaderNav
            onNavigateSection={onNavigateSection}
            onNavigateHowItWorks={handleHowItWorksClick}
            onNavigatePricing={onNavigatePricing}
            onAuthAction={onAuthAction}
            isLoggedIn={isLoggedIn}
            currentPage={currentPage}
            theme="light"
          />
        </div>
      </header>

      {isFixed && (
        <div
          aria-hidden="true"
          style={{ height: headerHeight }}
          className="w-full shrink-0"
        />
      )}
    </>
  );
};
