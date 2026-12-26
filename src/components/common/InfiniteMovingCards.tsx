import React, { useMemo, useState } from 'react';

export interface PartnerItem {
  id: string;
  name: string;
  logoUrl?: string;
  r2ObjectKey?: string | null;
  title?: string;
  quote?: string;
}

export const DEFAULT_PARTNERS: PartnerItem[] = [
  {
    id: 'p1',
    name: 'Naivas Supermarket',
    title: 'Retail Chain Partner',
    logoUrl: 'https://images.unsplash.com/photo-1578916171728-46686eac8d58?w=360&h=360&fit=crop',
  },
  {
    id: 'p2',
    name: 'Quickmart Retail',
    title: 'Supermarket Chain',
    logoUrl: 'https://images.unsplash.com/photo-1542838132-92c53300491e?w=360&h=360&fit=crop',
  },
  {
    id: 'p3',
    name: 'Chandaria Industries',
    title: 'FMCG Manufacturer',
    logoUrl: 'https://images.unsplash.com/photo-1586528116311-ad8dd3c8310d?w=360&h=360&fit=crop',
  },
  {
    id: 'p4',
    name: 'Carrefour Kenya',
    title: 'Hypermarket Partner',
    logoUrl: 'https://images.unsplash.com/photo-1607613009820-a29f7bb81c04?w=360&h=360&fit=crop',
  },
  {
    id: 'p5',
    name: 'Twiga Foods',
    title: 'Agri-Tech Distribution',
    logoUrl: 'https://images.unsplash.com/photo-1509440159596-0249088772ff?w=360&h=360&fit=crop',
  },
  {
    id: 'p6',
    name: 'M-Pesa Safaricom',
    title: 'Payment Integration',
    logoUrl: 'https://images.unsplash.com/photo-1559526324-4b87b5e36e44?w=360&h=360&fit=crop',
  },
];

interface InfiniteMovingCardsProps {
  items: PartnerItem[];
  direction?: 'left' | 'right';
  speed?: 'fast' | 'normal' | 'slow';
  pauseOnHover?: boolean;
  className?: string;
}

const getPartnerInitials = (name: string): string => {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return name.trim().substring(0, 2).toUpperCase() || 'PT';
};

export const InfiniteMovingCards: React.FC<InfiniteMovingCardsProps> = ({
  items,
  direction = 'left',
  speed = 'normal',
  pauseOnHover = true,
  className = '',
}) => {
  const [failedLogos, setFailedLogos] = useState<Record<string, boolean>>({});

  const baseItems = useMemo(() => {
    const valid = (items || []).filter((item) => item && item.name && item.name.trim().length > 0);
    if (valid.length === 0) return [];
    const repeated: PartnerItem[] = [];
    const minCount = 8;
    while (repeated.length < minCount) {
      repeated.push(...valid);
    }
    return repeated;
  }, [items]);

  if (baseItems.length === 0) {
    return null;
  }

  const duration = speed === 'fast' ? '22s' : speed === 'normal' ? '42s' : '80s';
  const animationDirection = direction === 'left' ? 'forwards' : 'reverse';

  const renderCard = (item: PartnerItem, keySuffix: string) => {
    const failKey = `${item.id}:${item.logoUrl || ''}`;
    const showLogo = Boolean(item.logoUrl && !failedLogos[failKey]);
    return (
      <div
        key={`${item.id}-${keySuffix}`}
        title={item.title ? `${item.name} — ${item.title}` : item.name}
        className="w-[144px] sm:w-[168px] lg:w-[184px] aspect-square relative rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 sm:p-4 shadow-xs flex flex-col items-center justify-between gap-2.5 text-center shrink-0 transition-all duration-200 hover:shadow-md hover:border-slate-300 dark:hover:border-slate-700 hover:-translate-y-0.5"
      >
        <div className="flex-1 w-full min-h-0 flex items-center justify-center">
          {showLogo ? (
            <img
              src={item.logoUrl}
              alt={item.name}
              loading="lazy"
              className="w-full h-full object-contain rounded-xl"
              onError={() => {
                setFailedLogos((prev) => (prev[failKey] ? prev : { ...prev, [failKey]: true }));
              }}
            />
          ) : (
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200/80 dark:border-blue-800/80 text-blue-600 dark:text-blue-400 font-black text-xl sm:text-2xl flex items-center justify-center">
              {getPartnerInitials(item.name)}
            </div>
          )}
        </div>
        <h3 className="w-full font-sans font-semibold text-[11px] sm:text-xs text-slate-700 dark:text-slate-200 leading-tight truncate shrink-0">
          {item.name}
        </h3>
      </div>
    );
  };

  return (
    <div
      style={
        {
          '--animation-duration': duration,
          '--animation-direction': animationDirection,
        } as React.CSSProperties
      }
      className={`relative z-20 mx-auto max-w-7xl overflow-hidden [mask-image:linear-gradient(to_right,transparent,white_6%,white_94%,transparent)] sm:[mask-image:linear-gradient(to_right,transparent,white_10%,white_90%,transparent)] ${className}`}
    >
      <div
        className={`flex min-w-max shrink-0 gap-6 py-4 w-max flex-nowrap animate-scroll motion-reduce:animate-none ${
          pauseOnHover ? 'hover:[animation-play-state:paused]' : ''
        }`}
      >
        <div className="flex shrink-0 gap-6 flex-nowrap">
          {baseItems.map((item, idx) => renderCard(item, `a-${idx}`))}
        </div>
        <div className="flex shrink-0 gap-6 flex-nowrap" aria-hidden="true">
          {baseItems.map((item, idx) => renderCard(item, `b-${idx}`))}
        </div>
      </div>
    </div>
  );
};
