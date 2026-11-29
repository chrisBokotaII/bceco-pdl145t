import React from 'react';

interface Props {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  eyebrow?: string;
}

/** Consistent page title row for coordinator & agent screens. */
export const PageHeader: React.FC<Props> = ({ title, subtitle, actions, eyebrow }) => (
  <header className="ui-page-header">
    <div className="min-w-0">
      {eyebrow ? <p className="ui-section-label mb-1">{eyebrow}</p> : null}
      <h1 className="ui-page-title">{title}</h1>
      {subtitle ? <p className="ui-page-subtitle">{subtitle}</p> : null}
    </div>
    {actions ? <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div> : null}
  </header>
);
