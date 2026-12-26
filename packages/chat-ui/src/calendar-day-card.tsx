import { Dialog, DialogContent, DialogTitle } from "@rakazo/ui-web";
import type { CSSProperties, ReactNode } from "react";
import { memo, useMemo, useRef, useState } from "react";
import type { CalendarCardCopy, CalendarEventData } from "./calendar-event";
import { sanitizeAccentColor, sortCalendarEventsByTime } from "./calendar-event";

function dotStyle(color: string | undefined): CSSProperties | undefined {
  const safe = sanitizeAccentColor(color);
  return safe ? ({ "--rk-cal-dot-color": safe } as CSSProperties) : undefined;
}

function CloseGlyph() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}

function resolveItemColor(event: CalendarEventData): string | undefined {
  return (
    sanitizeAccentColor(event.accentColor) ??
    sanitizeAccentColor(event.color) ??
    sanitizeAccentColor(event.accent_color)
  );
}

/**
 * Stacked Day Card for 2+ events on the same day:
 * - One date badge (colored by the selected agent)
 * - Chronological divider-free vertical list of events (colored dot + title + LTR time + optional description)
 * - When > 3 events, shows first 2 + quiet `+ X مواعيد أخرى اليوم` trigger that opens the day details modal
 */
export const StackedCalendarDayCard = memo(function StackedCalendarDayCard({
  events,
  agentColor,
  fallbackAccent,
  dir,
  copy,
  className,
  renderEventDetails,
}: {
  events: readonly CalendarEventData[];
  agentColor?: string;
  fallbackAccent?: string;
  dir: "rtl" | "ltr";
  copy: CalendarCardCopy;
  className?: string;
  renderEventDetails: (event: CalendarEventData, onClose: () => void) => ReactNode;
}) {
  const sorted = useMemo(() => sortCalendarEventsByTime(events), [events]);
  const [selectedEvent, setSelectedEvent] = useState<CalendarEventData | null>(null);
  const [dayModalOpen, setDayModalOpen] = useState(false);
  const moreRef = useRef<HTMLButtonElement>(null);

  const first = sorted[0];
  if (!first) return null;

  const hasOverflow = sorted.length > 3;
  const visible = hasOverflow ? sorted.slice(0, 2) : sorted;
  const remainingCount = sorted.length - visible.length;

  const scopeStyle: CSSProperties = {};
  const safeAccent = sanitizeAccentColor(fallbackAccent);
  const safeAgent = sanitizeAccentColor(agentColor);
  if (safeAccent) (scopeStyle as Record<string, string>)["--rk-cal-accent"] = safeAccent;
  if (safeAgent) (scopeStyle as Record<string, string>)["--rk-cal-agent"] = safeAgent;

  const dateSubtitle = first.date_label ?? `${first.day_number} ${first.month_label}`;

  function openEvent(event: CalendarEventData) {
    setDayModalOpen(false);
    setSelectedEvent(event);
  }

  function renderRow(event: CalendarEventData, key: string) {
    const itemColor = resolveItemColor(event) ?? safeAccent;
    return (
      <button
        key={key}
        type="button"
        className="rk-cal-day-row"
        data-testid="calendar-day-event-row"
        onClick={() => openEvent(event)}
      >
        <div className="rk-cal-day-row-head">
          <div className="rk-cal-day-row-main">
            <span className="rk-cal-day-dot" style={dotStyle(itemColor)} aria-hidden="true" />
            <span className="rk-cal-day-row-title" dir="auto">
              {event.title}
            </span>
          </div>
          <span className="rk-cal-day-time inline-block tabular-nums" dir="ltr">
            {event.time_range}
          </span>
        </div>
        {event.description ? (
          <span className="rk-cal-day-row-desc" dir="auto">
            {event.description}
          </span>
        ) : null}
      </button>
    );
  }

  return (
    <div className={className ? `rk-cal-scope ${className}` : "rk-cal-scope"} style={scopeStyle}>
      <div className="rk-cal-day-card" dir={dir} data-testid="calendar-day-card">
        <div className="rk-cal-badge" aria-hidden="true">
          <span className="rk-cal-badge-month">{first.month_label}</span>
          <span className="rk-cal-badge-day">{first.day_number}</span>
        </div>

        <div className="rk-cal-day-list">
          {visible.map((event, index) =>
            renderRow(event, `${event.title}-${event.time_range}-${index}`),
          )}
          {hasOverflow ? (
            <button
              ref={moreRef}
              type="button"
              className="rk-cal-day-more"
              data-testid="calendar-day-more-btn"
              onClick={() => setDayModalOpen(true)}
            >
              {copy.moreTodayLabel(remainingCount)}
            </button>
          ) : null}
        </div>
      </div>

      {/* Full day schedule modal */}
      <Dialog open={dayModalOpen} onOpenChange={setDayModalOpen}>
        <DialogContent
          showCloseButton={false}
          finalFocus={moreRef}
          overlayClassName="bg-black/60 backdrop-blur-sm"
          className="rk-cal-scope rk-cal-dialog"
        >
          <div
            className="rk-cal-details"
            dir={dir}
            style={scopeStyle}
            data-testid="calendar-day-modal"
          >
            <div className="rk-cal-day-modal-head">
              <div className="rk-cal-day-modal-title">
                <div className="rk-cal-badge" aria-hidden="true">
                  <span className="rk-cal-badge-month">{first.month_label}</span>
                  <span className="rk-cal-badge-day">{first.day_number}</span>
                </div>
                <div className="rk-cal-day-modal-meta">
                  <DialogTitle className="rk-cal-details-title" dir="auto">
                    {copy.dayDetailsLabel}
                  </DialogTitle>
                  <span className="rk-cal-day-modal-subtitle" dir="auto">
                    {dateSubtitle}
                  </span>
                </div>
              </div>
              <button
                type="button"
                className="rk-cal-close-btn"
                aria-label={copy.closeDetails}
                onClick={() => setDayModalOpen(false)}
              >
                <CloseGlyph />
              </button>
            </div>

            <div className="rk-cal-day-list">
              {sorted.map((event, index) =>
                renderRow(event, `modal-${event.title}-${event.time_range}-${index}`),
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Selected event details modal */}
      <Dialog
        open={Boolean(selectedEvent)}
        onOpenChange={(open) => {
          if (!open) setSelectedEvent(null);
        }}
      >
        <DialogContent
          showCloseButton={false}
          overlayClassName="bg-black/60 backdrop-blur-sm"
          className="rk-cal-scope rk-cal-dialog"
        >
          {selectedEvent ? renderEventDetails(selectedEvent, () => setSelectedEvent(null)) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
});
