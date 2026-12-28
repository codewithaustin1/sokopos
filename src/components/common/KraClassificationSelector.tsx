import React, { useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import {
  DEFAULT_KRA_ITEM_CLASS_CODE,
  KRA_ITEM_CLASSIFICATIONS,
  getKraItemClassLabel,
  getKraItemClassification,
  isValidKraItemClassCode,
  searchKraItemClassifications,
} from '../../utils/etimsFiscalMapper';

interface KraClassificationSelectorProps {
  value: string;
  onChange: (nextCode: string) => void;
  autoLabel?: string;
  searchLabel?: string;
  codeLabel?: string;
  darkSupported?: boolean;
}

export const KraClassificationSelector: React.FC<KraClassificationSelectorProps> = ({
  value,
  onChange,
  autoLabel = `Auto (Category Rule / ${DEFAULT_KRA_ITEM_CLASS_CODE})`,
  searchLabel = 'Classification (search all 1,000 KRA codes)',
  codeLabel = 'KRA Code (optional)',
  darkSupported = false,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const closeTimeoutRef = useRef<number | null>(null);

  const selectedEntry = useMemo(() => getKraItemClassification(value), [value]);
  const selectedLabel = useMemo(
    () => selectedEntry?.name || getKraItemClassLabel(value),
    [selectedEntry, value]
  );

  const matches = useMemo(
    () => searchKraItemClassifications(searchQuery, 60),
    [searchQuery]
  );

  const isSearching = searchQuery.trim().length > 0;
  const trimmedValue = value.trim();
  const hasInvalidManualValue = Boolean(trimmedValue && !isValidKraItemClassCode(trimmedValue));

  const labelClass = darkSupported
    ? 'block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1'
    : 'block text-[11px] font-semibold text-slate-600 mb-1';

  const inputClass = darkSupported
    ? 'w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500'
    : 'w-full bg-white border border-slate-300 rounded-lg py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500';

  const dropdownClass = darkSupported
    ? 'absolute z-30 left-0 right-0 mt-1 max-h-60 overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-xl divide-y divide-slate-100 dark:divide-slate-800'
    : 'absolute z-30 left-0 right-0 mt-1 max-h-60 overflow-y-auto bg-white border border-slate-200 rounded-lg shadow-xl divide-y divide-slate-100';

  const handleOpen = () => {
    if (closeTimeoutRef.current) {
      window.clearTimeout(closeTimeoutRef.current);
      closeTimeoutRef.current = null;
    }
    setIsOpen(true);
  };

  const handleBlur = () => {
    closeTimeoutRef.current = window.setTimeout(() => {
      setIsOpen(false);
    }, 150);
  };

  const handlePick = (code: string) => {
    if (closeTimeoutRef.current) {
      window.clearTimeout(closeTimeoutRef.current);
      closeTimeoutRef.current = null;
    }
    onChange(code);
    setSearchQuery('');
    setIsOpen(false);
  };

  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-1 sm:grid-cols-[1fr_144px] gap-2.5">
        <div className="relative">
          <label className={labelClass}>{searchLabel}</label>
          <div className="relative">
            <Search
              className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onFocus={handleOpen}
              onBlur={handleBlur}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                handleOpen();
              }}
              placeholder={
                trimmedValue
                  ? selectedLabel
                    ? `${trimmedValue} · ${selectedLabel}`
                    : `Custom code · ${trimmedValue}`
                  : 'Search e.g. bread, milk, medicine, cement, 99012013...'
              }
              className={`${inputClass} pl-8 ${trimmedValue || searchQuery ? 'pr-7' : 'pr-2.5'}`}
            />
            {(trimmedValue || searchQuery) && (
              <button
                type="button"
                aria-label="Clear KRA classification"
                onMouseDown={(e) => {
                  e.preventDefault();
                  if (searchQuery) {
                    setSearchQuery('');
                  } else {
                    handlePick('');
                  }
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {isOpen && (
            <div className={dropdownClass}>
              <div
                className={`px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide sticky top-0 z-10 ${
                  darkSupported
                    ? 'bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                    : 'bg-slate-50 text-slate-500'
                }`}
              >
                {isSearching
                  ? `Showing ${matches.length} match${matches.length === 1 ? '' : 'es'} across ${KRA_ITEM_CLASSIFICATIONS.length.toLocaleString()} KRA codes`
                  : `Popular presets · Search all ${KRA_ITEM_CLASSIFICATIONS.length.toLocaleString()} KRA codes`}
              </div>

              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  handlePick('');
                }}
                className={`w-full text-left px-3 py-2 text-xs cursor-pointer ${
                  darkSupported
                    ? 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                {autoLabel}
              </button>

              {matches.length === 0 ? (
                <div
                  className={`px-3 py-2.5 text-xs ${
                    darkSupported ? 'text-slate-500 dark:text-slate-400' : 'text-slate-500'
                  }`}
                >
                  No catalog entry matched &ldquo;{searchQuery.trim()}&rdquo;. Enter an 8-digit KRA code directly.
                </div>
              ) : (
                matches.map((entry) => {
                  const isSelected = trimmedValue === entry.code;
                  return (
                    <button
                      key={entry.code}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handlePick(entry.code);
                      }}
                      className={`w-full text-left px-3 py-2 text-xs cursor-pointer flex items-start justify-between gap-2.5 ${
                        isSelected
                          ? darkSupported
                            ? 'bg-blue-50/80 dark:bg-blue-950/50 font-semibold text-blue-800 dark:text-blue-200'
                            : 'bg-blue-50/80 font-semibold text-blue-800'
                          : darkSupported
                          ? 'text-slate-800 dark:text-slate-100 hover:bg-blue-50 dark:hover:bg-slate-800'
                          : 'text-slate-800 hover:bg-blue-50'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="leading-snug line-clamp-2">{entry.name}</div>
                        <div
                          className={`text-[10px] mt-0.5 truncate ${
                            darkSupported
                              ? 'text-slate-500 dark:text-slate-400'
                              : 'text-slate-500'
                          }`}
                        >
                          {entry.mainCategory} · L{entry.level}
                        </div>
                      </div>
                      <span
                        className={`font-mono tabular-nums text-[11px] shrink-0 pt-0.5 ${
                          darkSupported
                            ? 'text-slate-500 dark:text-slate-400'
                            : 'text-slate-500'
                        }`}
                      >
                        {entry.code}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>

        <div>
          <label className={labelClass}>{codeLabel}</label>
          <input
            type="text"
            inputMode="numeric"
            maxLength={10}
            value={value}
            onChange={(e) => onChange(e.target.value.replace(/[^\d]/g, '').slice(0, 10))}
            placeholder="e.g. 99012013"
            className={`${inputClass} px-2.5 font-mono tabular-nums font-semibold`}
          />
        </div>
      </div>

      {trimmedValue && (
        <div
          className={`text-[11px] flex items-center justify-between gap-2 ${
            hasInvalidManualValue
              ? 'text-rose-600 dark:text-rose-400'
              : darkSupported
              ? 'text-slate-500 dark:text-slate-400'
              : 'text-slate-500'
          }`}
        >
          <span className="truncate">
            {hasInvalidManualValue
              ? 'Enter a valid 8-digit KRA code (e.g. 99012013).'
              : selectedEntry
              ? `${selectedEntry.name} (${selectedEntry.mainCategory} · L${selectedEntry.level})`
              : selectedLabel
              ? selectedLabel
              : `Custom KRA classification code (${trimmedValue})`}
          </span>
        </div>
      )}
    </div>
  );
};
