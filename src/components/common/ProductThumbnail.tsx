import React, { useMemo } from 'react';
import { useCachedProductPhoto } from '../../hooks/useCachedProductPhoto';

export type ProductThumbnailSize = 'xs' | 'sm' | 'md' | 'lg' | 'card';

interface ProductThumbnailProps {
  name: string;
  category?: string | null;
  categoryColor?: string | null;
  imageUrl?: string | null;
  size?: ProductThumbnailSize;
  className?: string;
}

interface MonogramPalette {
  bgClass: string;
  textClass: string;
  borderClass: string;
}

const CATEGORY_MONOGRAM_PALETTES: MonogramPalette[] = [
  {
    bgClass: 'bg-blue-50 dark:bg-blue-950/60',
    textClass: 'text-blue-700 dark:text-blue-300',
    borderClass: 'border-blue-200/80 dark:border-blue-800/70',
  },
  {
    bgClass: 'bg-emerald-50 dark:bg-emerald-950/60',
    textClass: 'text-emerald-700 dark:text-emerald-300',
    borderClass: 'border-emerald-200/80 dark:border-emerald-800/70',
  },
  {
    bgClass: 'bg-amber-50 dark:bg-amber-950/60',
    textClass: 'text-amber-800 dark:text-amber-300',
    borderClass: 'border-amber-200/80 dark:border-amber-800/70',
  },
  {
    bgClass: 'bg-indigo-50 dark:bg-indigo-950/60',
    textClass: 'text-indigo-700 dark:text-indigo-300',
    borderClass: 'border-indigo-200/80 dark:border-indigo-800/70',
  },
  {
    bgClass: 'bg-rose-50 dark:bg-rose-950/60',
    textClass: 'text-rose-700 dark:text-rose-300',
    borderClass: 'border-rose-200/80 dark:border-rose-800/70',
  },
  {
    bgClass: 'bg-teal-50 dark:bg-teal-950/60',
    textClass: 'text-teal-700 dark:text-teal-300',
    borderClass: 'border-teal-200/80 dark:border-teal-800/70',
  },
  {
    bgClass: 'bg-slate-100 dark:bg-slate-800',
    textClass: 'text-slate-700 dark:text-slate-200',
    borderClass: 'border-slate-200 dark:border-slate-700',
  },
];

function hashCategoryName(cat: string): number {
  let h = 0;
  for (let i = 0; i < cat.length; i += 1) {
    h = (h * 31 + cat.charCodeAt(i)) >>> 0;
  }
  return h;
}

function getNamedColorPalette(colorHint?: string | null, categoryName?: string | null): MonogramPalette {
  const hint = String(colorHint || '').toLowerCase();
  if (hint.includes('emerald') || hint.includes('green')) return CATEGORY_MONOGRAM_PALETTES[1];
  if (hint.includes('amber') || hint.includes('yellow') || hint.includes('orange')) return CATEGORY_MONOGRAM_PALETTES[2];
  if (hint.includes('indigo') || hint.includes('purple') || hint.includes('violet')) return CATEGORY_MONOGRAM_PALETTES[3];
  if (hint.includes('rose') || hint.includes('red') || hint.includes('pink')) return CATEGORY_MONOGRAM_PALETTES[4];
  if (hint.includes('teal') || hint.includes('cyan') || hint.includes('sky')) return CATEGORY_MONOGRAM_PALETTES[5];
  if (hint.includes('blue')) return CATEGORY_MONOGRAM_PALETTES[0];

  const cleanCat = String(categoryName || 'General').trim();
  if (!cleanCat || cleanCat.toLowerCase() === 'all' || cleanCat.toLowerCase() === 'all items') {
    return CATEGORY_MONOGRAM_PALETTES[6];
  }
  return CATEGORY_MONOGRAM_PALETTES[hashCategoryName(cleanCat.toLowerCase()) % CATEGORY_MONOGRAM_PALETTES.length];
}

export function buildProductMonogram(name: string, category?: string | null): string {
  const cleaned = String(name || '')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  if (words.length === 1 && words[0].length >= 2) {
    return words[0].slice(0, 2).toUpperCase();
  }
  if (words.length === 1) {
    return words[0][0].toUpperCase();
  }
  const catClean = String(category || 'SK').trim();
  return (catClean.slice(0, 2) || 'SK').toUpperCase();
}

const SIZE_CLASSES: Record<ProductThumbnailSize, string> = {
  xs: 'w-9 h-9 rounded-lg text-[11px]',
  sm: 'w-10 h-10 rounded-lg text-xs',
  md: 'w-12 h-12 rounded-xl text-xs',
  lg: 'w-20 h-20 rounded-xl text-xl',
  card: 'w-full aspect-square rounded-lg text-lg sm:text-xl',
};

export const ProductThumbnail: React.FC<ProductThumbnailProps> = ({
  name,
  category,
  categoryColor,
  imageUrl,
  size = 'sm',
  className = '',
}) => {
  const { src, isLoading, handleImageError } = useCachedProductPhoto(imageUrl);

  const monogram = useMemo(() => buildProductMonogram(name, category), [name, category]);
  const palette = useMemo(
    () => getNamedColorPalette(categoryColor, category),
    [categoryColor, category]
  );

  const sizeClass = SIZE_CLASSES[size];

  if (src) {
    return (
      <div
        className={`relative shrink-0 overflow-hidden border border-slate-200/90 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-800 ${sizeClass} ${className}`}
      >
        <img
          src={src}
          alt={name}
          referrerPolicy="no-referrer"
          loading="lazy"
          decoding="async"
          onError={handleImageError}
          className="w-full h-full object-cover"
        />
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`relative shrink-0 overflow-hidden border flex flex-col items-center justify-center select-none ${
        isLoading ? 'opacity-85' : ''
      } ${palette.bgClass} ${palette.borderClass} ${sizeClass} ${className}`}
    >
      <span className={`font-display font-bold tracking-tight leading-none ${palette.textClass}`}>
        {monogram}
      </span>
      {size === 'card' && category && category !== 'All' && category !== 'All Items' && (
        <span className="mt-1 px-2 text-[10px] font-medium text-slate-500 dark:text-slate-400 truncate max-w-full">
          {category}
        </span>
      )}
    </div>
  );
};
