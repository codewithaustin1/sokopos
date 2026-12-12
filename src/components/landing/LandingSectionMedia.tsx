import React from 'react';
import { usePos } from '../../context/PosContext';
import { SectionMediaSlotId } from '../../types';
import { getBuiltinSectionDefinition } from '../../config/landingSectionRegistry';
import { AdaptiveMediaField, AdaptiveMediaFieldProps } from './HeroMediaField';

interface LandingSectionMediaProps
  extends Omit<AdaptiveMediaFieldProps, 'mediaUrl' | 'mediaName' | 'mediaFormat'> {
  slotId: SectionMediaSlotId;
}

/**
 * Convenience wrapper for connecting any existing or future landing page section
 * directly to a Super Admin-managed `section_*` media slot.
 */
export const LandingSectionMedia: React.FC<LandingSectionMediaProps> = ({
  slotId,
  alt,
  ...rest
}) => {
  const { sectionMedia } = usePos();
  const entry = sectionMedia[slotId];
  const builtinDef = getBuiltinSectionDefinition(slotId);

  return (
    <AdaptiveMediaField
      mediaUrl={entry?.url}
      mediaName={entry?.name}
      mediaFormat={entry?.format}
      alt={alt || builtinDef?.defaultAlt || entry?.label || 'SokoPoS section visual'}
      {...rest}
    />
  );
};
