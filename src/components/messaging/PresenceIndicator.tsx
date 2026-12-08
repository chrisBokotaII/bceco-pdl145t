import React from 'react';
import { Mic } from 'lucide-react';
import type { MessagingPresenceState, UserRole } from '../../types/domain';

interface Props {
  state: MessagingPresenceState;
  peerRole: UserRole;
}

function TypingDots() {
  return (
    <span className="inline-flex items-center gap-1 ml-1" aria-hidden>
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="w-1.5 h-1.5 rounded-full bg-current opacity-70 animate-bounce"
          style={{ animationDelay: `${i * 120}ms` }}
        />
      ))}
    </span>
  );
}

export const PresenceIndicator: React.FC<Props> = ({ state, peerRole }) => {
  if (state === 'idle') return null;

  const agent = peerRole === 'AGENT_TERRAIN';
  if (state === 'recording') {
    const label = agent
      ? 'Agent est en train d’enregistrer un message vocal…'
      : 'Le Coordonnateur enregistre un message vocal…';
    return (
      <div
        className="flex items-center gap-2 px-3 py-1.5 text-xs text-app-secondary"
        role="status"
        aria-live="polite"
      >
        <span className="relative flex h-2.5 w-2.5">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-60" />
          <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500" />
        </span>
        <Mic className="w-3.5 h-3.5 text-rose-500" aria-hidden />
        <span>{label}</span>
      </div>
    );
  }

  const label = agent
    ? 'Agent est en train d’écrire…'
    : 'Le Coordonnateur est en train d’écrire…';
  return (
    <div
      className="flex items-center gap-1 px-3 py-1.5 text-xs text-app-secondary"
      role="status"
      aria-live="polite"
    >
      <span>{label}</span>
      <TypingDots />
    </div>
  );
};
