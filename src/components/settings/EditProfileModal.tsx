import React, { useEffect, useRef, useState } from 'react';
import { Loader2, UserCog, X, AlertCircle, KeyRound } from 'lucide-react';
import { usePos } from '../../context/PosContext';
import { ModalOverlay } from '../common/MotionPrimitives';
import { AvatarPersonalizationPicker } from '../common/AvatarPersonalizationPicker';
import { DEFAULT_AVATAR_COLOR, normalizeAvatarColorClass, sanitizeDisplayName } from '../../utils/avatarConfig';
import { deleteR2Object } from '../../lib/r2StorageService';
import { auth } from '../../lib/firebase';
import { isSuperAdminEmail } from '../../data/initialData';
import { PasskeyManagerPanel } from '../common/PasskeyManagerPanel';
import { OwnerPinModal } from './OwnerPinModal';

interface EditProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const EditProfileModal: React.FC<EditProfileModalProps> = ({ isOpen, onClose }) => {
  const {
    currentUser,
    currentBusiness,
    currentCashier,
    systemUsers,
    isDemoSession,
    isSuperAdmin,
    updateOwnProfile,
    isOwnerPinEligible,
    hasOwnerPin,
    ownerPinUpdatedAt,
    ownerPinHasPasskey,
    markOwnerPinConfigured,
    showToast,
  } = usePos();

  // Resolve matching Cashier record if one exists for this user
  const matchedCashier = React.useMemo(() => {
    if (!currentUser) return undefined;
    if (currentUser.authProvider === 'credentials') {
      return (
        systemUsers.find(
          (u) =>
            u.id === currentUser.id ||
            (currentUser.username && u.username?.toLowerCase() === currentUser.username.toLowerCase())
        ) || (currentCashier.id === currentUser.id ? currentCashier : undefined)
      );
    }
    if (currentUser.role === 'business_owner' && currentBusiness?.id) {
      const ownerId = `user-owner-${currentBusiness.id}`;
      return (
        systemUsers.find((u) => u.id === ownerId) ||
        systemUsers.find((u) => u.role === 'business_owner')
      );
    }
    return undefined;
  }, [currentUser, currentBusiness?.id, systemUsers, currentCashier]);

  const subjectId =
    currentUser?.role === 'super_admin'
      ? `uid-${currentUser.firebaseUid || currentUser.id}`
      : matchedCashier?.id ||
        (currentUser?.firebaseUid ? `uid-${currentUser.firebaseUid}` : currentUser?.id || 'profile');

  const initialDisplayName =
    currentUser?.displayName ?? matchedCashier?.displayName ?? '';
  const initialAvatarColor = normalizeAvatarColorClass(
    currentUser?.avatarColor || matchedCashier?.avatarColor,
    isSuperAdmin && !isDemoSession ? 'bg-slate-800' : DEFAULT_AVATAR_COLOR
  );
  // Only store custom R2 avatarUrl in customAvatarUrl state; Google photoURL stays fallback when custom is cleared
  const currentCustomUrl =
    matchedCashier?.avatarUrl ||
    (currentUser?.avatarR2Key ? currentUser.avatarUrl || '' : '') ||
    (currentUser?.avatarUrl && !currentUser.avatarUrl.includes('googleusercontent.com')
      ? currentUser.avatarUrl
      : '');
  const currentCustomKey = currentUser?.avatarR2Key || matchedCashier?.avatarR2Key || '';
  const firebasePhotoUrl =
    auth.currentUser?.photoURL && auth.currentUser.photoURL.startsWith('https://')
      ? auth.currentUser.photoURL
      : undefined;
  const googleFallbackUrl =
    firebasePhotoUrl ||
    (currentUser?.avatarUrl && currentUser.avatarUrl.includes('googleusercontent.com')
      ? currentUser.avatarUrl
      : undefined);

  const [displayName, setDisplayName] = useState(initialDisplayName);
  const [avatarColor, setAvatarColor] = useState(initialAvatarColor);
  const [avatarUrl, setAvatarUrl] = useState(currentCustomUrl);
  const [avatarR2Key, setAvatarR2Key] = useState(currentCustomKey);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isOwnerPinModalOpen, setIsOwnerPinModalOpen] = useState(false);

  const initialKeyRef = useRef(currentCustomKey);
  const didSaveRef = useRef(false);

  useEffect(() => {
    if (!isOpen) return;
    didSaveRef.current = false;
    initialKeyRef.current = currentCustomKey;
    setDisplayName(initialDisplayName);
    setAvatarColor(initialAvatarColor);
    setAvatarUrl(currentCustomUrl);
    setAvatarR2Key(currentCustomKey);
    setIsUploadingPhoto(false);
    setIsSaving(false);
    setErrorMsg(null);
  }, [isOpen, initialDisplayName, initialAvatarColor, currentCustomUrl, currentCustomKey]);

  const handleDismiss = () => {
    if (isSaving || isUploadingPhoto) return;
    const bizId = currentUser?.businessId || currentBusiness?.id;
    // Clean up an unsaved R2 upload if user cancels
    if (!didSaveRef.current && avatarR2Key && avatarR2Key !== initialKeyRef.current && bizId) {
      void deleteR2Object({
        scope: 'avatar',
        businessId: bizId,
        subjectId,
        objectKey: avatarR2Key,
      });
    }
    onClose();
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving && !isUploadingPhoto) {
        e.preventDefault();
        handleDismiss();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (!currentUser) return null;

  const targetBizId = currentUser.businessId || currentBusiness?.id || null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving || isUploadingPhoto) return;
    setErrorMsg(null);
    setIsSaving(true);
    try {
      const cleanDisplay = sanitizeDisplayName(displayName);
      const ok = await updateOwnProfile({
        displayName: cleanDisplay,
        avatarColor: normalizeAvatarColorClass(avatarColor),
        avatarUrl: avatarUrl.trim(),
        avatarR2Key: avatarR2Key.trim(),
      });
      if (ok) {
        didSaveRef.current = true;
        // Clean up previous saved R2 avatar object if it was replaced or removed
        if (
          initialKeyRef.current &&
          initialKeyRef.current !== avatarR2Key.trim() &&
          targetBizId &&
          !isDemoSession
        ) {
          void deleteR2Object({
            scope: 'avatar',
            businessId: targetBizId,
            subjectId,
            objectKey: initialKeyRef.current,
          });
        }
        onClose();
      } else {
        setErrorMsg('Failed to save profile changes. Please try again.');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to save profile changes.');
    } finally {
      setIsSaving(false);
    }
  };

  const roleLabel =
    currentUser.role === 'super_admin'
      ? isDemoSession
        ? 'Store Manager'
        : 'Platform Support'
      : currentUser.role.replace('_', ' ');

  const displayEmail = isSuperAdminEmail(currentUser.email)
    ? 'support@sokopos.co.ke'
    : currentUser.email;

  return (
    <>
      <ModalOverlay
        isOpen={isOpen}
        id="edit-profile-modal-backdrop"
        ariaLabelledBy="edit-profile-modal-title"
        onBackdropClick={handleDismiss}
      >
      <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xl p-5 sm:p-6 my-auto">
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
              <UserCog className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3
                id="edit-profile-modal-title"
                className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100 leading-tight"
              >
                Edit Your Profile
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                {currentUser.name} · <span className="capitalize">{roleLabel}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleDismiss}
            disabled={isSaving || isUploadingPhoto}
            aria-label="Close edit profile dialog"
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer shrink-0 disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-2.5 text-xs text-rose-700 dark:text-rose-300"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Read-only Official Identity */}
          <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/40 text-xs">
            <div className="min-w-0">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Official Receipt &amp; Audit Name</div>
              <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">{currentUser.name}</div>
            </div>
            <div className="text-right min-w-0">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Account</div>
              <div className="font-mono text-[11px] text-slate-700 dark:text-slate-300 truncate max-w-[160px]">
                {currentUser.username || displayEmail}
              </div>
            </div>
          </div>

          <AvatarPersonalizationPicker
            officialName={currentUser.name}
            displayName={displayName}
            onDisplayNameChange={setDisplayName}
            avatarColor={avatarColor}
            onAvatarColorChange={setAvatarColor}
            avatarUrl={avatarUrl}
            avatarR2Key={avatarR2Key}
            fallbackPhotoUrl={googleFallbackUrl}
            businessId={targetBizId}
            subjectId={subjectId}
            isDemoMode={isDemoSession}
            allowPhotoUpload={!isDemoSession}
            onAvatarUploaded={({ publicUrl, objectKey }) => {
              setAvatarUrl(publicUrl);
              setAvatarR2Key(objectKey);
            }}
            onAvatarRemoved={() => {
              setAvatarUrl('');
              setAvatarR2Key('');
            }}
            onUploadStateChange={setIsUploadingPhoto}
            disabled={isSaving}
          />

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-4 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={handleDismiss}
              disabled={isSaving || isUploadingPhoto}
              className="min-h-[44px] sm:min-h-[38px] px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg transition cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              id="btn-save-own-profile"
              type="submit"
              disabled={isSaving || isUploadingPhoto}
              className="min-h-[44px] sm:min-h-[38px] px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg transition inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{isUploadingPhoto ? 'Uploading Photo...' : 'Save Profile'}</span>
            </button>
          </div>
        </form>

        {isOwnerPinEligible && (
          <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 p-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-[#132c54] text-white flex items-center justify-center shrink-0">
                  <KeyRound className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Personal Register PIN
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {hasOwnerPin
                      ? ownerPinUpdatedAt
                        ? `Configured · Updated ${new Date(ownerPinUpdatedAt).toLocaleDateString()}`
                        : 'Configured'
                      : 'Not set yet — create your private 4-digit PIN'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                id="btn-manage-owner-pin"
                onClick={() => setIsOwnerPinModalOpen(true)}
                className="min-h-[38px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 shrink-0 cursor-pointer transition"
              >
                {hasOwnerPin ? 'Reset PIN' : 'Set PIN'}
              </button>
            </div>
          </div>
        )}

        {!isDemoSession && currentUser.authProvider !== 'credentials' && (
          <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800">
            <PasskeyManagerPanel compact isDemoMode={isDemoSession} />
          </div>
        )}

      </div>
    </ModalOverlay>

    {isOwnerPinEligible && (
      <OwnerPinModal
        isOpen={isOwnerPinModalOpen}
        mode={hasOwnerPin ? 'reset' : 'setup'}
        businessId={targetBizId || undefined}
        userEmail={currentUser.email}
        roleLabel={currentUser.role === 'super_admin' ? 'Super Admin' : 'Store Owner'}
        hasPasskeyHint={ownerPinHasPasskey}
        onClose={() => setIsOwnerPinModalOpen(false)}
        onSuccess={({ updatedAt, emailWarning }) => {
          markOwnerPinConfigured(updatedAt);
          showToast(
            emailWarning || (hasOwnerPin ? 'Personal PIN reset successfully.' : 'Personal PIN saved.'),
            emailWarning ? 'warning' : 'success'
          );
        }}
      />
    )}
    </>
  );
};
