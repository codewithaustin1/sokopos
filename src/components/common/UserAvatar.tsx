import React, { useEffect, useState } from 'react';
import { deriveInitials, normalizeAvatarColorClass } from '../../utils/avatarConfig';

export type UserAvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

interface UserAvatarProps {
  name: string;
  displayName?: string | null;
  initials?: string | null;
  avatarUrl?: string | null;
  avatarColor?: string | null;
  size?: UserAvatarSize;
  roundedClassName?: string;
  className?: string;
}

const SIZE_CLASSES: Record<UserAvatarSize, string> = {
  xs: 'w-7 h-7 text-[11px]',
  sm: 'w-8 h-8 text-xs',
  md: 'w-9 h-9 text-xs',
  lg: 'w-10 h-10 text-sm',
  xl: 'w-14 h-14 sm:w-16 sm:h-16 text-xl sm:text-2xl',
};

export const UserAvatar: React.FC<UserAvatarProps> = React.memo(
  ({
    name,
    displayName,
    initials,
    avatarUrl,
    avatarColor,
    size = 'md',
    roundedClassName = 'rounded-lg',
    className = '',
  }) => {
    const cleanUrl = typeof avatarUrl === 'string' ? avatarUrl.trim() : '';
    const [imgFailed, setImgFailed] = useState(false);

    useEffect(() => {
      setImgFailed(false);
    }, [cleanUrl]);

    const effectiveLabel = (displayName && displayName.trim()) || name || 'User';
    const resolvedInitials =
      (initials && initials.trim()) || deriveInitials(effectiveLabel, 'U');
    const resolvedColor = normalizeAvatarColorClass(avatarColor);
    const sizeClass = SIZE_CLASSES[size];
    const showImage = Boolean(cleanUrl && cleanUrl.startsWith('https://') && !imgFailed);

    return (
      <span
        aria-hidden="true"
        className={`relative inline-flex items-center justify-center overflow-hidden font-bold text-white select-none shrink-0 ${sizeClass} ${roundedClassName} ${
          showImage ? 'bg-slate-200 dark:bg-slate-800' : `keep-blue ${resolvedColor}`
        } ${className}`}
      >
        {showImage ? (
          <img
            src={cleanUrl}
            alt={effectiveLabel}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <span>{resolvedInitials}</span>
        )}
      </span>
    );
  }
);

UserAvatar.displayName = 'UserAvatar';
