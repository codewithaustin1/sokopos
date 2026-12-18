import React, { useRef, useState } from 'react';
import { Camera, Check, Loader2, Trash2, AlertCircle } from 'lucide-react';
import {
  AVATAR_COLOR_PALETTE,
  compressAvatarToWebpBlob,
  deriveInitials,
  MAX_AVATAR_DISPLAY_NAME_LENGTH,
  normalizeAvatarColorClass,
} from '../../utils/avatarConfig';
import { deleteR2Object, uploadUserAvatarToR2 } from '../../lib/r2StorageService';
import { UserAvatar } from './UserAvatar';

interface AvatarPersonalizationPickerProps {
  officialName: string;
  displayName: string;
  onDisplayNameChange: (value: string) => void;
  avatarColor: string;
  onAvatarColorChange: (colorClass: string) => void;
  avatarUrl: string;
  avatarR2Key: string;
  fallbackPhotoUrl?: string;
  businessId: string | null | undefined;
  subjectId: string;
  isDemoMode?: boolean;
  allowPhotoUpload?: boolean;
  showDisplayNameField?: boolean;
  compact?: boolean;
  disabled?: boolean;
  onAvatarUploaded: (result: { publicUrl: string; objectKey: string }) => void;
  onAvatarRemoved: () => void;
  onUploadStateChange?: (uploading: boolean) => void;
}

export const AvatarPersonalizationPicker: React.FC<AvatarPersonalizationPickerProps> = ({
  officialName,
  displayName,
  onDisplayNameChange,
  avatarColor,
  onAvatarColorChange,
  avatarUrl,
  avatarR2Key,
  fallbackPhotoUrl,
  businessId,
  subjectId,
  isDemoMode = false,
  allowPhotoUpload = true,
  showDisplayNameField = true,
  compact = false,
  disabled = false,
  onAvatarUploaded,
  onAvatarRemoved,
  onUploadStateChange,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  // Track temporary R2 keys uploaded inside this unsaved editing session
  const sessionTempR2KeyRef = useRef<string | null>(null);

  const effectivePreviewUrl = avatarUrl || fallbackPhotoUrl || '';
  const resolvedColor = normalizeAvatarColorClass(avatarColor);
  const previewName = displayName.trim() || officialName.trim() || 'User';
  const previewInitials = deriveInitials(previewName, 'U');

  const canUploadCloud =
    allowPhotoUpload &&
    !isDemoMode &&
    Boolean(businessId && businessId !== 'biz-demo') &&
    Boolean(subjectId);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || disabled || !canUploadCloud || !businessId) return;

    setUploadError(null);
    setIsUploading(true);
    setUploadPct(10);
    onUploadStateChange?.(true);

    try {
      const processed = await compressAvatarToWebpBlob(file, 256);
      setUploadPct(30);
      const uploaded = await uploadUserAvatarToR2({
        businessId,
        subjectId,
        blob: processed.blob,
        fileName: processed.fileName,
        contentType: processed.contentType,
        previousObjectKey: sessionTempR2KeyRef.current,
        onProgress: (pct) => setUploadPct(pct),
      });
      sessionTempR2KeyRef.current = uploaded.objectKey;
      onAvatarUploaded({ publicUrl: uploaded.publicUrl, objectKey: uploaded.objectKey });
    } catch (err: any) {
      setUploadError(err?.message || 'Could not upload profile photo. Please try again.');
    } finally {
      setIsUploading(false);
      setUploadPct(0);
      onUploadStateChange?.(false);
    }
  };

  const handleRemoveCustomPhoto = () => {
    setUploadError(null);
    if (sessionTempR2KeyRef.current && businessId) {
      const keyToDelete = sessionTempR2KeyRef.current;
      sessionTempR2KeyRef.current = null;
      void deleteR2Object({
        scope: 'avatar',
        businessId,
        subjectId,
        objectKey: keyToDelete,
      });
    }
    onAvatarRemoved();
  };

  const hasCustomPhoto = Boolean(avatarUrl && avatarUrl.trim());
  const hasGoogleFallback = Boolean(!hasCustomPhoto && fallbackPhotoUrl);

  return (
    <div
      className={`rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 ${
        compact ? 'p-3.5 space-y-3' : 'p-4 space-y-4'
      }`}
    >
      {/* Live Avatar Preview & Photo Actions */}
      <div className="flex items-center gap-3.5">
        <div className="relative shrink-0">
          <UserAvatar
            name={officialName}
            displayName={displayName}
            initials={previewInitials}
            avatarUrl={effectivePreviewUrl}
            avatarColor={resolvedColor}
            size={compact ? 'lg' : 'xl'}
            roundedClassName="rounded-xl"
            className="border-2 border-white dark:border-slate-800 shadow-xs"
          />
          {isUploading && (
            <div className="absolute inset-0 rounded-xl bg-slate-900/60 flex flex-col items-center justify-center text-white">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span className="text-[10px] font-semibold tabular-nums mt-0.5">{uploadPct}%</span>
            </div>
          )}
        </div>

        <div className="flex-1 min-w-0 space-y-1.5">
          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
            {previewName}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {allowPhotoUpload && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleFileChange}
                  disabled={disabled || isUploading || !canUploadCloud}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={disabled || isUploading || !canUploadCloud}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-blue-600"
                >
                  <Camera className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                  <span>{hasCustomPhoto ? 'Change Photo' : 'Upload Photo'}</span>
                </button>
              </>
            )}

            {hasCustomPhoto && (
              <button
                type="button"
                onClick={handleRemoveCustomPhoto}
                disabled={disabled || isUploading}
                className="min-h-[36px] px-2.5 py-1.5 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-white dark:bg-slate-900 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-medium text-rose-600 dark:text-rose-400 inline-flex items-center gap-1 transition cursor-pointer disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-blue-600"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Remove Photo</span>
              </button>
            )}
          </div>

          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
            {isDemoMode
              ? 'Cloud photo upload is disabled in live demo sandbox. Accent color and display name still apply locally.'
              : !canUploadCloud && allowPhotoUpload
              ? 'Save this account first or select a live store to upload a custom photo.'
              : hasGoogleFallback
              ? 'Using your Google account photo. Upload a square photo to override it.'
              : 'PNG, JPEG, or WebP · automatically cropped to 256×256.'}
          </p>
        </div>
      </div>

      {uploadError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{uploadError}</span>
        </div>
      )}

      {/* Preferred Display Name */}
      {showDisplayNameField && (
        <div>
          <div className="flex items-center justify-between mb-1">
            <label
              htmlFor={`avatar-display-name-${subjectId}`}
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Preferred Display Name
            </label>
            <span className="text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
              {displayName.length}/{MAX_AVATAR_DISPLAY_NAME_LENGTH}
            </span>
          </div>
          <input
            id={`avatar-display-name-${subjectId}`}
            type="text"
            maxLength={MAX_AVATAR_DISPLAY_NAME_LENGTH}
            value={displayName}
            disabled={disabled}
            onChange={(e) => onDisplayNameChange(e.target.value)}
            placeholder={officialName || 'Optional display alias'}
            className="w-full min-h-[40px] px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60"
          />
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            Shown in the header, lock screen, and roster. Printed receipts keep the official name.
          </p>
        </div>
      )}

      {/* Avatar Badge Color Swatches */}
      <div>
        <div className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
          Badge Accent Color
        </div>
        <div
          role="radiogroup"
          aria-label="Avatar badge accent color"
          className="flex flex-wrap items-center gap-2"
        >
          {AVATAR_COLOR_PALETTE.map((swatch) => {
            const isSelected = resolvedColor === swatch.className;
            return (
              <button
                key={swatch.className}
                type="button"
                role="radio"
                aria-checked={isSelected}
                aria-label={swatch.label}
                title={swatch.label}
                disabled={disabled}
                onClick={() => onAvatarColorChange(swatch.className)}
                className={`keep-blue w-9 h-9 rounded-lg ${swatch.className} text-white flex items-center justify-center transition cursor-pointer disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                  isSelected
                    ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-white dark:ring-offset-slate-950 scale-105'
                    : 'opacity-85 hover:opacity-100 hover:scale-105'
                }`}
              >
                {isSelected && <Check className="w-4 h-4 stroke-[2.5]" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* Hidden tracking reference note */}
      {avatarR2Key && <span className="sr-only">Stored object: {avatarR2Key}</span>}
    </div>
  );
};
