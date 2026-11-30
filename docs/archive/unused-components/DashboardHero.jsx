import { useMemo } from 'react';
import { getSpecialDay, readPreviewDate } from '../../../src/lib/theme/specialDays.js';

export default function DashboardHero({ dateText, name, summary, children }) {
  const special = useMemo(() => getSpecialDay(readPreviewDate() || new Date()), []);
  const theme = special.kind === 'today' ? special.day : null;
  const calm = theme?.mood === 'calm';
  const [bigEmoji, ...decor] = theme?.emoji ?? [];

  return (
    <section
      className={`dashboard-hero${theme ? ' is-themed' : ''}${calm ? ' is-calm' : ''}`}
      style={
        theme
          ? { background: `linear-gradient(120deg, ${theme.from} 0%, ${theme.to} 100%)` }
          : undefined
      }
    >
      <span className="hero-circle hero-circle-1" />
      <span className="hero-circle hero-circle-2" />

      {theme && !calm && decor.length > 0 && (
        <div className="hero-decor" aria-hidden="true">
          {decor.map((e, i) => (
            <span key={i} style={{ '--i': i }}>{e}</span>
          ))}
        </div>
      )}

      <div className="hero-copy">
        <div className="hero-date">{dateText}</div>
        <h2>
          {bigEmoji && <span className="hero-emoji">{bigEmoji}</span>}
          สวัสดี คุณ{name}
        </h2>

        {theme && (
          <div className="hero-summary">
            {theme.name} · {theme.line}
          </div>
        )}

        {special.kind === 'soon' && (
          <span className="hero-soon">
            อีก {special.daysLeft} วัน {special.day.name}
          </span>
        )}

        {summary}
      </div>

      <div className="hero-actions">{children}</div>
    </section>
  );
}