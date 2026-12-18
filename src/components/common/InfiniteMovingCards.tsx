import React, { useEffect, useState, useRef } from 'react';

export interface PartnerItem {
  id: string;
  name: string;
  logoUrl?: string;
  title?: string;
  quote?: string;
}

export const DEFAULT_PARTNERS: PartnerItem[] = [
  { id: 'p1', name: 'Naivas Supermarket', title: 'Retail Chain Partner', logoUrl: 'https://images.unsplash.com/photo-1578916171728-46686eac8d58?w=100&h=100&fit=crop' },
  { id: 'p2', name: 'Quickmart Retail', title: 'Supermarket Chain', logoUrl: 'https://images.unsplash.com/photo-1542838132-92c53300491e?w=100&h=100&fit=crop' },
  { id: 'p3', name: 'Chandaria Industries', title: 'FMCG Manufacturer', logoUrl: 'https://images.unsplash.com/photo-1586528116311-ad8dd3c8310d?w=100&h=100&fit=crop' },
  { id: 'p4', name: 'Carrefour Kenya', title: 'Hypermarket Partner', logoUrl: 'https://images.unsplash.com/photo-1607613009820-a29f7bb81c04?w=100&h=100&fit=crop' },
  { id: 'p5', name: 'Twiga Foods', title: 'Agri-Tech Distribution', logoUrl: 'https://images.unsplash.com/photo-1509440159596-0249088772ff?w=100&h=100&fit=crop' },
  { id: 'p6', name: 'M-Pesa Safaricom', title: 'Payment Integration', logoUrl: 'https://images.unsplash.com/photo-1559526324-4b87b5e36e44?w=100&h=100&fit=crop' },
];

interface InfiniteMovingCardsProps {
  items: PartnerItem[];
  direction?: 'left' | 'right';
  speed?: 'fast' | 'normal' | 'slow';
  pauseOnHover?: boolean;
  className?: string;
}

export const InfiniteMovingCards: React.FC<InfiniteMovingCardsProps> = ({
  items,
  direction = 'left',
  speed = 'normal',
  pauseOnHover = true,
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [start, setStart] = useState(false);

  useEffect(() => {
    if (containerRef.current && scrollerRef.current) {
      const scrollerContent = Array.from(scrollerRef.current.children);
      scrollerContent.forEach((item) => {
        const duplicatedItem = item.cloneNode(true);
        if (scrollerRef.current) {
          scrollerRef.current.appendChild(duplicatedItem);
        }
      });

      if (containerRef.current) {
        containerRef.current.style.setProperty(
          '--animation-direction',
          direction === 'left' ? 'forwards' : 'reverse'
        );
        const duration = speed === 'fast' ? '20s' : speed === 'normal' ? '40s' : '80s';
        containerRef.current.style.setProperty('--animation-duration', duration);
      }
      setStart(true);
    }
  }, [direction, speed]);

  return (
    <div
      ref={containerRef}
      className={`relative z-20 max-w-7xl overflow-hidden [mask-image:linear-gradient(to_right,transparent,white_10%,white_90%,transparent)] ${className}`}
    >
      <div
        ref={scrollerRef}
        className={`flex min-w-full shrink-0 gap-6 py-4 w-max flex-nowrap ${
          start ? 'animate-scroll' : ''
        } ${pauseOnHover ? 'hover:[animation-play-state:paused]' : ''}`}
      >
        {items.map((item, idx) => (
          <div
            key={`${item.id}-${idx}`}
            className="w-[240px] sm:w-[280px] max-w-full relative rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-5 shadow-sm flex items-center gap-4 shrink-0 transition hover:shadow-md"
          >
            {item.logoUrl ? (
              <img
                src={item.logoUrl}
                alt={item.name}
                className="w-11 h-11 object-contain rounded-xl shrink-0 bg-slate-50 dark:bg-slate-800 p-1.5 border border-slate-100 dark:border-slate-700"
                onError={(e) => {
                  (e.target as HTMLElement).style.display = 'none';
                }}
              />
            ) : (
              <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-400 font-black text-sm flex items-center justify-center shrink-0">
                {item.name.substring(0, 2).toUpperCase()}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <h4 className="font-bold text-xs sm:text-sm text-slate-900 dark:text-slate-100 truncate">
                {item.name}
              </h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {item.title || item.quote || 'Trusted Partner'}
              </p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
