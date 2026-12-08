import React, { useMemo } from 'react';
import { readMessagingPreferences } from '../../domain/messagingPreferences';

/**
 * Official BCECO logo as a subtle centered watermark behind message bubbles only.
 * WebP preferred; PNG fallback for older browsers. Never stretch/crop.
 */
export const ChatWallpaper: React.FC = () => {
  const visible = useMemo(() => readMessagingPreferences().wallpaperVisible, []);
  if (!visible) return null;
  return (
    <div
      className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden"
      aria-hidden
    >
      <picture>
        <source srcSet="/assets/bceco-chat-background.webp" type="image/webp" />
        <img
          src="/assets/bceco-chat-background.png"
          alt=""
          width={738}
          height={210}
          decoding="async"
          fetchPriority="low"
          className="w-[min(78%,440px)] max-h-[52%] h-auto object-contain select-none opacity-[0.11] mix-blend-multiply dark:opacity-[0.18] dark:mix-blend-soft-light"
          draggable={false}
        />
      </picture>
    </div>
  );
};
