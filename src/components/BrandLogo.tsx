import React from 'react';

export const APP_LOGO_SRC = '/assets/aistudio/alphadesk-logo_a17e2544.png';

export interface BrandLogoProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  /** Forces a crisp white frame even outside dark mode (e.g. on always-dark containers). */
  forceWhiteFrame?: boolean;
  className?: string;
  alt?: string;
}

const SIZE_CLASSES: Record<NonNullable<BrandLogoProps['size']>, string> = {
  xs: 'w-7 h-7 p-1 rounded-lg',
  sm: 'w-9 h-9 p-1.5 rounded-xl',
  md: 'w-10 h-10 p-1.5 rounded-xl',
  lg: 'w-12 h-12 p-2 rounded-2xl',
  xl: 'w-14 h-14 p-2 rounded-2xl',
};

export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 'sm',
  forceWhiteFrame = false,
  className = '',
  alt = 'لوگوی آلفادسک',
}) => {
  const frameClasses = forceWhiteFrame
    ? 'bg-white border border-white/90 shadow-md shadow-black/25'
    : 'bg-white/95 border border-slate-200/80 shadow-sm dark:bg-white dark:border-white/90 dark:shadow-lg dark:shadow-black/35';

  return (
    <div
      className={`inline-flex items-center justify-center flex-shrink-0 overflow-hidden select-none ${SIZE_CLASSES[size]} ${frameClasses} ${className}`}
    >
      <img
        src={APP_LOGO_SRC}
        alt={alt}
        draggable={false}
        className="w-full h-full object-contain select-none"
      />
    </div>
  );
};
