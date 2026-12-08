import React, { useEffect, useState } from 'react';
import { UserRound } from 'lucide-react';
import { useApp } from '../../context/AppContext';

interface Props {
  url?: string | null;
  className?: string;
  iconClassName?: string;
  alt?: string;
}

function needsAuthenticatedFetch(url: string): boolean {
  return url.startsWith('/api/') || url.includes('/account/avatar') || url.includes('/account/profile-image');
}

/**
 * Renders a profile image. API proxy URLs are fetched with the session Bearer
 * token and shown via object URL — <img src> cannot send Authorization headers.
 */
export const ProfileAvatar: React.FC<Props> = ({
  url,
  className = 'w-full h-full object-cover',
  iconClassName = 'w-4 h-4',
  alt = '',
}) => {
  const { sessionToken, currentUser } = useApp();
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    if (!url || url.startsWith('data:') || url.startsWith('blob:') || !needsAuthenticatedFetch(url)) {
      setObjectUrl(null);
      return;
    }
    if (!sessionToken) {
      setObjectUrl(null);
      setFailed(true);
      return;
    }

    let cancelled = false;
    let created: string | null = null;
    const controller = new AbortController();

    const run = async () => {
      try {
        const parsed = new URL(url, window.location.origin);
        const userId = parsed.searchParams.get('userId') || currentUser?.id || '';
        const path = parsed.pathname.includes('profile-image')
          ? '/api/v1/account/profile-image'
          : '/api/v1/account/avatar';
        const requestUrl = userId
          ? `${path}?userId=${encodeURIComponent(userId)}`
          : path;
        const res = await fetch(requestUrl, {
          headers: { Authorization: `Bearer ${sessionToken}` },
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`avatar ${res.status}`);
        const blob = await res.blob();
        if (cancelled) return;
        created = URL.createObjectURL(blob);
        setObjectUrl(created);
      } catch {
        if (!cancelled) {
          setObjectUrl(null);
          setFailed(true);
        }
      }
    };

    void run();
    return () => {
      cancelled = true;
      controller.abort();
      if (created) URL.revokeObjectURL(created);
    };
  }, [url, sessionToken, currentUser?.id]);

  const displaySrc =
    url && (url.startsWith('data:') || url.startsWith('blob:') || !needsAuthenticatedFetch(url))
      ? url
      : objectUrl;

  if (displaySrc && !failed) {
    return <img src={displaySrc} alt={alt} className={className} />;
  }

  return <UserRound className={iconClassName} aria-hidden />;
};
