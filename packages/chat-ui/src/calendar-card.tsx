import type { BotAvatarSet } from "@rakazo/contracts";
import { botColors } from "@rakazo/ui-tokens";
import { BotAvatar, Dialog, DialogContent, DialogTitle } from "@rakazo/ui-web";
import type { CSSProperties, FormEvent } from "react";
import { createContext, memo, useContext, useId, useMemo, useRef, useState } from "react";
import "./calendar-card.css";
import { StackedCalendarDayCard } from "./calendar-day-card";
import type { CalendarCardCopy, CalendarEventData } from "./calendar-event";
import {
  formatLocationDisplay,
  isCalendarEventRtl,
  resolveCalendarCopy,
  safeCalendarHttpUrl,
  sanitizeAccentColor,
} from "./calendar-event";
import { useMarkdownCopy } from "./markdown-copy";

export { StackedCalendarDayCard } from "./calendar-day-card";
export type { CalendarCardCopy, CalendarEventData } from "./calendar-event";
export {
  arabicCalendarCardCopy,
  calendarEventStartMinutes,
  englishCalendarCardCopy,
  formatLocationDisplay,
  isCalendarEventRtl,
  isCalendarFenceLanguage,
  parseCalendarEvent,
  parseCalendarFence,
  resolveCalendarCopy,
  safeCalendarHttpUrl,
  sanitizeAccentColor,
  sortCalendarEventsByTime,
} from "./calendar-event";

/** Server bot avatar metadata so CalendarCard reuses the exact avatar from chat/sidebar. */
export type CalendarAgentProfile = {
  id?: string;
  color?: string;
  avatarSet?: BotAvatarSet;
};

export const CalendarAgentAvatarsContext = createContext<
  Record<string, CalendarAgentProfile> | undefined
>(undefined);

export type CalendarCardProps = {
  /** Single event payload (keeps the existing single-event compact card). */
  event?: CalendarEventData;
  /** Multiple events for the same day. When length === 1, renders the single-event card; when >= 2, renders the Stacked Day Card. */
  events?: readonly CalendarEventData[];
  /** Explicit event/calendar color override (`#hex`, named token, or safe CSS color). */
  color?: string;
  /** Alias for `color`. */
  accentColor?: string;
  /** Map of agent name or id to its real server BotAvatar profile (`{ id, color, avatarSet }`). */
  agentProfiles?: Record<string, CalendarAgentProfile>;
  /** Initial view mode: compact chat preview or expanded event details. */
  mode?: "compact" | "details";
  /** How clicking the compact card reveals the details card. */
  detailsDisplay?: "dialog" | "inline";
  /** Override UI locale (defaults to active MarkdownCopy locale or auto-detected from content). */
  locale?: string;
  /** Override individual UI labels. */
  copy?: Partial<CalendarCardCopy>;
  /** Custom handler for the secondary "Edit" pill button. Falls back to inline editing. */
  onEdit?: (event: CalendarEventData) => void;
  /** Called whenever inline edits are saved. */
  onSave?: (updated: CalendarEventData) => void;
  /** Called when the primary "Open link" pill button is clicked. */
  onOpenLink?: (url: string, event: CalendarEventData) => void;
  /** Called when the primary "Remind 15 min before" pill button is toggled. */
  onRemind?: (event: CalendarEventData, active: boolean) => void;
  /** Called when the user closes the details view. */
  onClose?: () => void;
  className?: string;
};

function ClockIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

function CalendarIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="5" width="18" height="16" rx="3" />
      <path d="M8 3v4M16 3v4M3 10h18" />
    </svg>
  );
}

function LocationIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 21s7-5.6 7-11a7 7 0 1 0-14 0c0 5.4 7 11 7 11Z" />
      <circle cx="12" cy="10" r="2.5" />
    </svg>
  );
}

function LinkIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M10 13a5 5 0 0 0 7.1 0l2.1-2.1a5 5 0 0 0-7.1-7.1L10.8 5" />
      <path d="M14 11a5 5 0 0 0-7.1 0l-2.1 2.1a5 5 0 0 0 7.1 7.1l1.3-1.2" />
    </svg>
  );
}

function ExternalIcon() {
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
      <path d="M14 4h6v6M10 14 20 4M19 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5" />
    </svg>
  );
}

function BellIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 9a6 6 0 1 1 12 0c0 5 2 7 2 7H4s2-2 2-7Z" />
      <path d="M10 20a2 2 0 0 0 4 0" />
    </svg>
  );
}

function PencilIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m16 4 4 4L8 20H4v-4L16 4Z" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m5 12 4 4L19 6" />
    </svg>
  );
}

function ChevronIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}

function CloseIcon() {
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

function agentAvatarColor(name: string, fallback?: string): string {
  const key = name.trim().toLowerCase();
  if (key.includes("polaris")) return botColors[3];
  if (key.includes("atlas")) return botColors[2];
  if (key.includes("nexus")) return botColors[4];
  return sanitizeAccentColor(fallback) ?? botColors[3];
}

function resolveEventAccent(
  event: CalendarEventData,
  colorProp?: string,
  accentColorProp?: string,
): string | undefined {
  return (
    sanitizeAccentColor(accentColorProp) ??
    sanitizeAccentColor(colorProp) ??
    sanitizeAccentColor(event.accentColor) ??
    sanitizeAccentColor(event.color) ??
    sanitizeAccentColor(event.accent_color)
  );
}

function accentStyle(accent: string | undefined, agentColor?: string): CSSProperties | undefined {
  const safeAccent = sanitizeAccentColor(accent);
  const safeAgent = sanitizeAccentColor(agentColor);
  if (!safeAccent && !safeAgent) return undefined;
  const style: Record<string, string> = {};
  if (safeAccent) style["--rk-cal-accent"] = safeAccent;
  if (safeAgent) style["--rk-cal-agent"] = safeAgent;
  return style as CSSProperties;
}

function resolvePrimaryAgentColor(
  event: CalendarEventData,
  profiles: Record<string, CalendarAgentProfile> | undefined,
  fallbackAccent: string | undefined,
): string | undefined {
  const firstAgent = event.agents?.[0] ?? event.participants?.[0];
  if (!firstAgent) return fallbackAccent;
  const profile = lookupAgentProfile(firstAgent, profiles);
  return profile?.color ?? agentAvatarColor(firstAgent, fallbackAccent);
}

function lookupAgentProfile(
  name: string,
  profiles?: Record<string, CalendarAgentProfile>,
): CalendarAgentProfile | undefined {
  if (!profiles) return undefined;
  return profiles[name] ?? profiles[name.trim().toLowerCase()];
}

type DetailsBodyProps = {
  event: CalendarEventData;
  resolvedAccent: string | undefined;
  agentProfiles?: Record<string, CalendarAgentProfile>;
  copy: CalendarCardCopy;
  dir: "rtl" | "ltr";
  inDialog: boolean;
  reminded: boolean;
  onToggleRemind: () => void;
  onEdit?: (event: CalendarEventData) => void;
  onSave?: (updated: CalendarEventData) => void;
  onOpenLink?: (url: string, event: CalendarEventData) => void;
  onRemind?: (event: CalendarEventData, active: boolean) => void;
  hasRemindHandler: boolean;
  onClose?: () => void;
};

function CalendarEventDetails({
  event,
  resolvedAccent,
  agentProfiles,
  copy,
  dir,
  inDialog,
  reminded,
  onToggleRemind,
  onEdit,
  onSave,
  onOpenLink,
  hasRemindHandler,
  onClose,
}: DetailsBodyProps) {
  const idPrefix = useId();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(event);

  const safeUrl = safeCalendarHttpUrl(event.location_url);
  const linkedPeople = useMemo(() => {
    const combined = [...(event.agents ?? []), ...(event.participants ?? [])];
    return Array.from(new Set(combined));
  }, [event.agents, event.participants]);
  const showInlineReminder = Boolean(safeUrl && hasRemindHandler);
  const hasMeta = Boolean(event.reminder_label) || linkedPeople.length > 0 || showInlineReminder;
  const dateDisplay = event.date_label ?? `${event.day_number} ${event.month_label}`;

  function handleEditClick() {
    if (onEdit) {
      onEdit(event);
      return;
    }
    setDraft(event);
    setEditing(true);
  }

  function handleSaveSubmit(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault();
    const cleaned: CalendarEventData = {
      ...event,
      title: draft.title.trim() || event.title,
      description: draft.description?.trim() || undefined,
      time_range: draft.time_range.trim() || event.time_range,
      duration: draft.duration?.trim() || undefined,
      date_label: draft.date_label?.trim() || undefined,
      location_url: draft.location_url?.trim() || undefined,
    };
    onSave?.(cleaned);
    setEditing(false);
  }

  const TitleTag = inDialog ? DialogTitle : "div";

  return (
    <div
      className="rk-cal-scope rk-cal-details"
      dir={dir}
      style={accentStyle(resolvedAccent)}
      data-testid="calendar-card-details"
    >
      <div className="rk-cal-details-header">
        <div className="rk-cal-header-main">
          <span className="rk-cal-accent-bar" aria-hidden="true" />
          <div className="rk-cal-header-copy">
            <TitleTag className="rk-cal-details-title" dir="auto">
              {event.title}
            </TitleTag>
            {!editing && event.description ? (
              <p className="rk-cal-details-desc" dir="auto">
                {event.description}
              </p>
            ) : null}
          </div>
        </div>
        {onClose ? (
          <button
            type="button"
            className="rk-cal-close-btn"
            aria-label={copy.closeDetails}
            onClick={onClose}
          >
            <CloseIcon />
          </button>
        ) : null}
      </div>

      {editing ? (
        <form className="rk-cal-edit-form" onSubmit={handleSaveSubmit}>
          <label className="rk-cal-field" htmlFor={`${idPrefix}-title`}>
            <span className="rk-cal-field-label">{copy.titleField}</span>
            <input
              id={`${idPrefix}-title`}
              className="rk-cal-input"
              dir="auto"
              value={draft.title}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            />
          </label>
          <label className="rk-cal-field" htmlFor={`${idPrefix}-desc`}>
            <span className="rk-cal-field-label">{copy.descriptionField}</span>
            <input
              id={`${idPrefix}-desc`}
              className="rk-cal-input"
              dir="auto"
              value={draft.description ?? ""}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
            />
          </label>
          <div className="rk-cal-inline-grid">
            <label className="rk-cal-field" htmlFor={`${idPrefix}-time`}>
              <span className="rk-cal-field-label">{copy.timeField}</span>
              <input
                id={`${idPrefix}-time`}
                className="rk-cal-input"
                dir="ltr"
                value={draft.time_range}
                onChange={(e) => setDraft({ ...draft, time_range: e.target.value })}
              />
            </label>
            <label className="rk-cal-field" htmlFor={`${idPrefix}-duration`}>
              <span className="rk-cal-field-label">{copy.durationField}</span>
              <input
                id={`${idPrefix}-duration`}
                className="rk-cal-input"
                dir="auto"
                value={draft.duration ?? ""}
                onChange={(e) => setDraft({ ...draft, duration: e.target.value })}
              />
            </label>
          </div>
          <label className="rk-cal-field" htmlFor={`${idPrefix}-date`}>
            <span className="rk-cal-field-label">{copy.dateField}</span>
            <input
              id={`${idPrefix}-date`}
              className="rk-cal-input"
              dir="auto"
              value={draft.date_label ?? `${draft.day_number} ${draft.month_label}`}
              onChange={(e) => setDraft({ ...draft, date_label: e.target.value })}
            />
          </label>
          <label className="rk-cal-field" htmlFor={`${idPrefix}-loc`}>
            <span className="rk-cal-field-label">{copy.locationField}</span>
            <input
              id={`${idPrefix}-loc`}
              className="rk-cal-input"
              dir="auto"
              value={draft.location_url ?? ""}
              onChange={(e) => setDraft({ ...draft, location_url: e.target.value })}
            />
          </label>
          <div className="rk-cal-actions">
            <button
              type="button"
              className="rk-cal-btn rk-cal-btn-secondary"
              onClick={() => setEditing(false)}
            >
              {copy.cancel}
            </button>
            <button type="submit" className="rk-cal-btn rk-cal-btn-primary">
              <CheckIcon />
              <span>{copy.save}</span>
            </button>
          </div>
        </form>
      ) : (
        <>
          <div className="rk-cal-rows">
            <div className="rk-cal-row">
              <span className="rk-cal-row-icon" aria-hidden="true">
                <ClockIcon />
              </span>
              <div className="rk-cal-row-content">
                <span className="rk-cal-row-label">{copy.timeLabel}</span>
                <div className="rk-cal-row-primary">
                  <span className="rk-cal-row-time inline-block tabular-nums" dir="ltr">
                    {event.time_range}
                  </span>
                  {event.duration ? (
                    <>
                      <span className="rk-cal-meta-sep" aria-hidden="true" />
                      <span className="rk-cal-duration-text" dir="auto">
                        {event.duration}
                      </span>
                    </>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="rk-cal-row">
              <span className="rk-cal-row-icon" aria-hidden="true">
                <CalendarIcon />
              </span>
              <div className="rk-cal-row-content">
                <span className="rk-cal-row-label">{copy.dateLabel}</span>
                <span className="rk-cal-row-primary" dir="auto">
                  {dateDisplay}
                </span>
              </div>
            </div>

            {event.location_url ? (
              <div className="rk-cal-row">
                <span className="rk-cal-row-icon" aria-hidden="true">
                  {safeUrl ? <LinkIcon /> : <LocationIcon />}
                </span>
                <div className="rk-cal-row-content">
                  <span className="rk-cal-row-label">{copy.locationLabel}</span>
                  <div className="rk-cal-row-primary">
                    {safeUrl ? (
                      <a
                        className="rk-cal-location-link"
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        dir="auto"
                        onClick={() => onOpenLink?.(safeUrl, event)}
                      >
                        <span>{formatLocationDisplay(event.location_url)}</span>
                        <ExternalIcon />
                      </a>
                    ) : (
                      <span dir="auto">{event.location_url}</span>
                    )}
                  </div>
                </div>
              </div>
            ) : null}
          </div>

          {hasMeta ? (
            <div className="rk-cal-meta-section">
              {linkedPeople.length > 0 ? (
                <div className="rk-cal-meta-row">
                  <span className="rk-cal-owner-label">{copy.ownerLabel}</span>
                  <div className="rk-cal-agent-list">
                    {linkedPeople.map((person) => {
                      const profile = lookupAgentProfile(person, agentProfiles);
                      return (
                        <span key={person} className="rk-cal-agent-item" dir="auto">
                          <span className="rk-cal-agent-avatar" aria-hidden="true">
                            <BotAvatar
                              identity={profile?.id ?? person}
                              color={profile?.color ?? agentAvatarColor(person, resolvedAccent)}
                              avatarSet={profile?.avatarSet}
                              size={18}
                            />
                          </span>
                          <span>{person}</span>
                        </span>
                      );
                    })}
                  </div>
                </div>
              ) : null}
              {showInlineReminder ? (
                <button
                  type="button"
                  className="rk-cal-remind-toggle"
                  aria-pressed={reminded}
                  onClick={onToggleRemind}
                >
                  {reminded ? <CheckIcon /> : <BellIcon />}
                  <span>{reminded ? copy.reminded : copy.remind15}</span>
                </button>
              ) : event.reminder_label ? (
                <div className="rk-cal-meta-row">
                  <BellIcon />
                  <span className="rk-cal-sr-only">{copy.reminderHeading}</span>
                  <span dir="auto">{event.reminder_label}</span>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="rk-cal-actions">
            <button
              type="button"
              className="rk-cal-btn rk-cal-btn-secondary"
              onClick={handleEditClick}
            >
              <PencilIcon />
              <span>{copy.edit}</span>
            </button>

            {safeUrl ? (
              <a
                className="rk-cal-btn rk-cal-btn-primary"
                href={safeUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => onOpenLink?.(safeUrl, event)}
              >
                <ExternalIcon />
                <span>{copy.openLink}</span>
              </a>
            ) : (
              <button
                type="button"
                className="rk-cal-btn rk-cal-btn-primary"
                aria-pressed={reminded}
                onClick={onToggleRemind}
              >
                {reminded ? <CheckIcon /> : <BellIcon />}
                <span>{reminded ? copy.reminded : copy.remind15}</span>
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Interactive CalendarCard with two modes:
 * - Compact card (inside chat messages): square date badge, eyebrow + dotted event title, bold time, concise description.
 * - Event Details card (on click or standalone): accent bar header, dark icon-tile rows, optional reminder/agents section, two pill buttons.
 */
export const CalendarCard = memo(function CalendarCard({
  event: initialEvent,
  events,
  color,
  accentColor,
  agentProfiles: agentProfilesProp,
  mode = "compact",
  detailsDisplay = "dialog",
  locale,
  copy: copyOverride,
  onEdit,
  onSave,
  onOpenLink,
  onRemind,
  onClose,
  className,
}: CalendarCardProps) {
  const markdownCopy = useMarkdownCopy();
  const contextProfiles = useContext(CalendarAgentAvatarsContext);
  const agentProfiles = agentProfilesProp ?? contextProfiles;
  const [localEdit, setLocalEdit] = useState<{
    base: CalendarEventData;
    event: CalendarEventData;
  } | null>(null);
  const [open, setOpen] = useState(false);
  const [remindedIds, setRemindedIds] = useState<Record<string, boolean>>({});
  const triggerRef = useRef<HTMLButtonElement>(null);

  const singleSource = events && events.length === 1 ? events[0] : (initialEvent ?? events?.[0]);
  const event = singleSource && localEdit?.base === singleSource ? localEdit.event : singleSource;
  if (!event) return null;

  const isMultiDayCard = mode === "compact" && Boolean(events && events.length > 1);
  const resolvedAccent = resolveEventAccent(event, color, accentColor);
  const primaryAgentColor = resolvePrimaryAgentColor(event, agentProfiles, resolvedAccent);
  const activeLocale = locale ?? markdownCopy.locale;
  const rtl = isCalendarEventRtl(event, activeLocale);
  const dir = rtl ? "rtl" : "ltr";
  const copy = resolveCalendarCopy(event, activeLocale, copyOverride);
  const eyebrow = event.label ?? copy.defaultLabel;
  const eventKey = (item: CalendarEventData) =>
    `${item.day_number}:${item.time_range}:${item.title}`;
  const reminded = Boolean(remindedIds[eventKey(event)]);
  const hasRemindHandler = Boolean(onRemind);

  function handleSave(target: CalendarEventData, updated: CalendarEventData) {
    setLocalEdit({ base: target, event: updated });
    onSave?.(updated);
  }

  function handleToggleRemind(target: CalendarEventData) {
    const key = eventKey(target);
    const next = !remindedIds[key];
    setRemindedIds((prev) => ({ ...prev, [key]: next }));
    onRemind?.(target, next);
  }

  function handleCloseDetails() {
    setOpen(false);
    onClose?.();
  }

  if (isMultiDayCard && events) {
    return (
      <StackedCalendarDayCard
        events={events}
        agentColor={primaryAgentColor}
        fallbackAccent={resolvedAccent}
        dir={dir}
        copy={copy}
        className={className}
        renderEventDetails={(selectedItem, closeSelected) => {
          const itemEvent = localEdit?.base === selectedItem ? localEdit.event : selectedItem;
          return (
            <CalendarEventDetails
              event={itemEvent}
              resolvedAccent={resolveEventAccent(itemEvent, color, accentColor)}
              agentProfiles={agentProfiles}
              copy={copy}
              dir={dir}
              inDialog={true}
              reminded={Boolean(remindedIds[eventKey(itemEvent)])}
              onToggleRemind={() => handleToggleRemind(itemEvent)}
              hasRemindHandler={hasRemindHandler}
              onEdit={onEdit}
              onSave={(updated) => handleSave(selectedItem, updated)}
              onOpenLink={onOpenLink}
              onClose={() => {
                closeSelected();
                onClose?.();
              }}
            />
          );
        }}
      />
    );
  }

  if (mode === "details") {
    return (
      <div className={className}>
        <CalendarEventDetails
          event={event}
          resolvedAccent={resolvedAccent}
          agentProfiles={agentProfiles}
          copy={copy}
          dir={dir}
          inDialog={false}
          reminded={reminded}
          onToggleRemind={() => handleToggleRemind(event)}
          hasRemindHandler={hasRemindHandler}
          onEdit={onEdit}
          onSave={(updated) => handleSave(event, updated)}
          onOpenLink={onOpenLink}
          onClose={onClose}
        />
      </div>
    );
  }

  const compactButton = (
    <button
      ref={triggerRef}
      type="button"
      className="rk-cal-compact"
      dir={dir}
      style={accentStyle(resolvedAccent, primaryAgentColor)}
      aria-expanded={open}
      aria-label={`${eyebrow}: ${event.title}, ${event.day_number} ${event.month_label}, ${event.time_range}. ${copy.openDetails}`}
      data-testid="calendar-card-compact"
      onClick={() => setOpen((prev) => !prev)}
    >
      <div className="rk-cal-badge" aria-hidden="true">
        <span className="rk-cal-badge-month">{event.month_label}</span>
        <span className="rk-cal-badge-day">{event.day_number}</span>
      </div>

      <div className="rk-cal-compact-body">
        <span className="rk-cal-eyebrow">{eyebrow}</span>
        <div className="rk-cal-event-line">
          <span className="rk-cal-dot" aria-hidden="true" />
          <span className="rk-cal-event-title" dir="auto">
            {event.title}
          </span>
        </div>
        <span className="rk-cal-compact-time inline-block tabular-nums" dir="ltr">
          {event.time_range}
        </span>
        {event.description ? (
          <span className="rk-cal-compact-desc" dir="auto">
            {event.description}
          </span>
        ) : null}
      </div>

      <span className="rk-cal-compact-arrow" aria-hidden="true">
        <ChevronIcon />
      </span>
    </button>
  );

  if (detailsDisplay === "inline") {
    return (
      <div className={className ? `rk-cal-scope ${className}` : "rk-cal-scope"}>
        {open ? (
          <CalendarEventDetails
            event={event}
            resolvedAccent={resolvedAccent}
            agentProfiles={agentProfiles}
            copy={copy}
            dir={dir}
            inDialog={false}
            reminded={reminded}
            onToggleRemind={() => handleToggleRemind(event)}
            hasRemindHandler={hasRemindHandler}
            onEdit={onEdit}
            onSave={(updated) => handleSave(event, updated)}
            onOpenLink={onOpenLink}
            onClose={handleCloseDetails}
          />
        ) : (
          compactButton
        )}
      </div>
    );
  }

  return (
    <div className={className ? `rk-cal-scope ${className}` : "rk-cal-scope"}>
      {compactButton}
      <Dialog open={open} onOpenChange={(next) => (next ? setOpen(true) : handleCloseDetails())}>
        <DialogContent
          showCloseButton={false}
          finalFocus={triggerRef}
          overlayClassName="bg-black/60 backdrop-blur-sm"
          className="rk-cal-scope rk-cal-dialog"
        >
          <CalendarEventDetails
            event={event}
            resolvedAccent={resolvedAccent}
            agentProfiles={agentProfiles}
            copy={copy}
            dir={dir}
            inDialog={true}
            reminded={reminded}
            onToggleRemind={() => handleToggleRemind(event)}
            hasRemindHandler={hasRemindHandler}
            onEdit={onEdit}
            onSave={(updated) => handleSave(event, updated)}
            onOpenLink={onOpenLink}
            onClose={handleCloseDetails}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
});
