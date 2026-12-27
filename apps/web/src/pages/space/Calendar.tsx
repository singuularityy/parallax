import { Trans, useLingui } from "@lingui/react/macro";
import type { CalendarEntry, CalendarEntryStatus } from "@rakazo/contracts";
import {
  addDaysLocal,
  ClientError,
  entryLastDay,
  followStream,
  localDateKey,
  monthGridDays,
  startOfDayLocal,
  textDirectionForLocale,
} from "@rakazo/core";
import {
  Badge,
  Button,
  buttonVariants,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldGroup,
  FieldLabel,
  Input,
  OptionSelect,
  SectionHeading,
  Spinner,
  Switch,
  Textarea,
  ToggleGroup,
  ToggleGroupItem,
  toast,
} from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ExternalLink, Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { EventCalendar } from "../../components/event-calendar";
import { IconTooltip } from "../../components/IconTooltip";
import type { CalendarAgentProfile } from "../../components/messages/CalendarCard";
import { CalendarCard } from "../../components/messages/CalendarCard";
import { Notice } from "../../components/Notice";
import { WindowChrome } from "../../components/WindowChrome";
import { desktopBridge } from "../../lib/platform/desktop";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { spaceChanged } from "../../lib/query/space-changes";
import { errorText } from "../../lib/query/user-error";
import { useWorkspaceApps } from "../../lib/use-lab";
import { useAppRail } from "../shell/app-rail";
import type { CalendarFilterMode } from "./calendar-helpers";
import { calendarEntryColor, filterCalendarEntries, toCalendarCardEvent } from "./calendar-helpers";

function toLocalDateTimeInput(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${localDateKey(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function toLocalDateInput(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return localDateKey(date);
}

function parseLocalInputToIso(value: string, allDay: boolean): string | null {
  if (!value) return null;
  const date = allDay ? new Date(`${value}T00:00:00`) : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function parseEndInputToIso(value: string, allDay: boolean): string | null {
  const iso = parseLocalInputToIso(value, allDay);
  return iso && allDay ? addDaysLocal(new Date(iso), 1).toISOString() : iso;
}

const INITIAL_RANGE = (() => {
  const days = monthGridDays(startOfDayLocal(new Date()));
  return {
    from: days[0]!.toISOString(),
    to: addDaysLocal(days[days.length - 1]!, 1).toISOString(),
  };
})();

export function CalendarPage() {
  const { t, i18n } = useLingui();
  const locale = i18n.locale || "en";
  const direction = textDirectionForLocale(locale);
  const viewLabels: Record<string, string> = {
    dayGridMonth: t`Monthly`,
    dayGridWeek: t`Weekly`,
    listWeek: t`List`,
  };
  const statusLabels: Record<CalendarEntryStatus, string> = {
    planned: t`Planned`,
    done: t`Done`,
    cancelled: t`Cancelled`,
  };
  const entryLabels = {
    allDay: t`All day`,
    routine: t`Routine`,
    meeting: t`Meeting`,
    entry: t`Entry`,
  };
  const rail = useAppRail();
  const workspaceApps = useWorkspaceApps();
  const collectionsEnabled = workspaceApps.some((app) => app.id === "collections");
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();

  const [filter, setFilter] = useState<CalendarFilterMode>("sessions");
  const [range, setRange] = useState(INITIAL_RANGE);
  const [selectedEntry, setSelectedEntry] = useState<CalendarEntry | null>(null);
  const [editingEntry, setEditingEntry] = useState<CalendarEntry | null>(null);
  const [creating, setCreating] = useState(false);
  const [draftRange, setDraftRange] = useState<{
    startIso: string;
    endIso?: string;
    allDay: boolean;
  } | null>(null);

  const rangeQuery = useQuery({
    ...queries.calendar.range.queryOptions({
      input: { from: range.from, to: range.to },
    }),
    refetchOnWindowFocus: "always",
  });
  const botsQuery = useQuery(queries.bots.list.queryOptions());
  const bots = botsQuery.data ?? [];

  useEffect(
    () =>
      followStream(
        (signal) => queries.notifications.subscribe.call(undefined, { signal }),
        (frame) => {
          if (
            frame.type === "collections" ||
            frame.type === "routines" ||
            frame.type === "meetings" ||
            frame.type === "meetingCalendar"
          ) {
            void spaceChanged(frame.type, queryClient);
          }
        },
      ),
    [queryClient, queries],
  );

  const entries = rangeQuery.data ?? [];
  const filteredEntries = useMemo(() => filterCalendarEntries(entries, filter), [entries, filter]);

  const moveEntry = useSave({
    save: async (
      input: { recordId: string; startsAt: string; endsAt: string | null; allDay: boolean },
      client,
    ) => {
      await client.calendar.updateEntry(input);
    },
    failed: t`Could not update entry`,
    onSaved: () => {
      toast.success(t`Saved`);
      void rangeQuery.refetch();
    },
  });

  const calendarEvents = useMemo(
    () =>
      filteredEntries.map((entry) => ({
        id: entry.id,
        title: entry.title,
        start: entry.startsAt,
        end: entry.endsAt ?? undefined,
        allDay: entry.allDay,
        editable: entry.editable && Boolean(entry.recordId),
        color: calendarEntryColor(entry),
        extendedProps: { entry },
      })),
    [filteredEntries],
  );

  const activeEntry = selectedEntry
    ? (entries.find((item) => item.id === selectedEntry.id) ?? selectedEntry)
    : null;
  const activeBotName = activeEntry?.botId
    ? bots.find((bot) => bot.id === activeEntry.botId)?.name
    : undefined;
  const agentProfiles = useMemo(() => {
    const map: Record<string, CalendarAgentProfile> = {};
    for (const bot of bots) {
      const profile: CalendarAgentProfile = {
        id: bot.id,
        color: bot.color,
        avatarSet: bot.avatarSet,
      };
      map[bot.id] = profile;
      map[bot.name] = profile;
      map[bot.name.trim().toLowerCase()] = profile;
    }
    return map;
  }, [bots]);

  return (
    <div
      className="rk-monarch-calendar flex h-full min-w-0 flex-col overflow-hidden text-foreground"
      dir={direction}
    >
      <header className="app-drag flex flex-wrap items-center gap-2 border-b px-3 py-3 sm:gap-3 sm:px-4">
        {desktopBridge() ? <WindowChrome besideRail={rail} /> : null}
        <div className="flex min-w-fit flex-1 items-center gap-1.5">
          <IconTooltip label={t`Back`}>
            <Link
              to="/app"
              aria-label={t`Back`}
              className={buttonVariants({
                variant: "ghost",
                size: "icon",
                className: `app-no-drag text-muted-foreground ${rail ? "md:hidden" : ""}`,
              })}
            >
              <ChevronLeft className="rtl:rotate-180" />
            </Link>
          </IconTooltip>
          <SectionHeading as="h2" variant="title">
            <Trans>Calendar</Trans>
          </SectionHeading>
        </div>

        <div className="app-no-drag flex flex-wrap items-center gap-2">
          <ToggleGroup
            variant="segmented"
            size="sm"
            spacing={1}
            aria-label={t`Filter`}
            value={[filter]}
            onValueChange={(values) => {
              const next = values[0];
              if (next === "all" || next === "sessions" || next === "routines") {
                setFilter(next);
              }
            }}
          >
            <ToggleGroupItem value="all">
              <Trans>All</Trans>
            </ToggleGroupItem>
            <ToggleGroupItem value="sessions">
              <Trans>Personal</Trans>
            </ToggleGroupItem>
            <ToggleGroupItem value="routines">
              <Trans>Routines</Trans>
            </ToggleGroupItem>
          </ToggleGroup>

          <Button
            size="sm"
            onClick={() => {
              setDraftRange(null);
              setCreating(true);
            }}
          >
            <Plus data-icon="inline-start" aria-hidden="true" />
            <Trans>New</Trans>
          </Button>
        </div>
      </header>

      <main className="flex min-h-0 flex-1 flex-col overflow-hidden p-3 sm:p-4">
        {rangeQuery.error ? (
          <div className="mb-3">
            <Notice tone="error">{errorText(rangeQuery.error)}</Notice>
          </div>
        ) : null}

        {rangeQuery.isPending ? (
          <div className="flex flex-1 items-center justify-center py-12">
            <Spinner />
          </div>
        ) : (
          <EventCalendar
            className="min-h-0 flex-1"
            height="100%"
            availableViews={["dayGridMonth", "dayGridWeek", "listWeek"]}
            viewLabels={viewLabels}
            todayLabel={t`Today`}
            editable
            selectable
            nowIndicator
            navLinks
            direction={direction}
            locale={locale}
            events={calendarEvents}
            datesSet={(arg) => {
              const nextFrom = arg.start.toISOString();
              const nextTo = arg.end.toISOString();
              setRange((current) =>
                current.from === nextFrom && current.to === nextTo
                  ? current
                  : { from: nextFrom, to: nextTo },
              );
            }}
            select={(info) => {
              setDraftRange({
                startIso: info.start.toISOString(),
                endIso: info.end.toISOString(),
                allDay: info.allDay,
              });
              setCreating(true);
            }}
            eventClick={(info) => {
              const entry = info.event.extendedProps.entry as CalendarEntry | undefined;
              if (entry) setSelectedEntry(entry);
            }}
            eventDrop={(info) => {
              const entry = info.event.extendedProps.entry as CalendarEntry | undefined;
              if (!entry?.editable || !entry.recordId || !info.event.start) {
                info.revert();
                return;
              }
              moveEntry.run({
                recordId: entry.recordId,
                startsAt: info.event.start.toISOString(),
                endsAt: info.event.end ? info.event.end.toISOString() : null,
                allDay: info.event.allDay,
              });
            }}
            eventResize={(info) => {
              const entry = info.event.extendedProps.entry as CalendarEntry | undefined;
              if (!entry?.editable || !entry.recordId || !info.event.start) {
                info.revert();
                return;
              }
              moveEntry.run({
                recordId: entry.recordId,
                startsAt: info.event.start.toISOString(),
                endsAt: info.event.end ? info.event.end.toISOString() : null,
                allDay: info.event.allDay,
              });
            }}
          />
        )}
      </main>

      <CreateCalendarEntryDialog
        open={creating}
        initialRange={draftRange}
        onOpenChange={(open) => {
          setCreating(open);
          if (!open) setDraftRange(null);
        }}
        onSaved={() => void rangeQuery.refetch()}
      />

      {/* Centered Event Details Modal */}
      <Dialog
        open={Boolean(activeEntry)}
        onOpenChange={(open) => {
          if (!open) setSelectedEntry(null);
        }}
      >
        <DialogContent
          showCloseButton={false}
          overlayClassName="bg-black/60 backdrop-blur-sm"
          className="rk-cal-scope rk-cal-dialog max-w-md w-full border-0 bg-transparent p-0 shadow-none"
        >
          <DialogHeader className="sr-only">
            <DialogTitle>{activeEntry?.title ?? t`Details`}</DialogTitle>
          </DialogHeader>
          {activeEntry ? (
            <div className="flex flex-col gap-3">
              <CalendarCard
                mode="details"
                locale={locale}
                copy={{
                  edit: t`Edit`,
                  closeDetails: t`Close`,
                  timeLabel: t`Time`,
                  dateLabel: t`Date`,
                  openLink: t`Open link`,
                  save: t`Save`,
                  cancel: t`Cancel`,
                }}
                accentColor={calendarEntryColor(activeEntry)}
                agentProfiles={agentProfiles}
                event={toCalendarCardEvent(activeEntry, i18n, activeBotName, entryLabels)}
                onClose={() => setSelectedEntry(null)}
                onEdit={() => {
                  if (activeEntry.editable && activeEntry.recordId) {
                    setEditingEntry(activeEntry);
                  } else {
                    toast.info(t`This entry cannot be edited here.`);
                  }
                }}
                onRemind={(_event, active) => {
                  toast.success(active ? t`Reminder set` : t`Reminder removed`);
                }}
              />
              {activeEntry.status ||
              (activeEntry.collectionId && collectionsEnabled) ||
              (activeEntry.routineId && activeEntry.botId) ? (
                <div className="flex flex-wrap items-center gap-2 px-1">
                  {activeEntry.status ? (
                    <Badge variant="secondary">{statusLabels[activeEntry.status]}</Badge>
                  ) : null}
                  {activeEntry.collectionId && collectionsEnabled ? (
                    <Link
                      to={`/app/collections/${encodeURIComponent(activeEntry.collectionId)}`}
                      className={buttonVariants({ variant: "secondary", size: "sm" })}
                      onClick={() => setSelectedEntry(null)}
                    >
                      <ExternalLink data-icon="inline-start" aria-hidden="true" />
                      <Trans>Open in Lists</Trans>
                    </Link>
                  ) : null}
                  {activeEntry.routineId && activeEntry.botId ? (
                    <Link
                      to={`/app/${encodeURIComponent(activeEntry.botId)}`}
                      className={buttonVariants({ variant: "secondary", size: "sm" })}
                      onClick={() => setSelectedEntry(null)}
                    >
                      <ExternalLink data-icon="inline-start" aria-hidden="true" />
                      <Trans>Open bot</Trans>
                    </Link>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {editingEntry ? (
        <EditCalendarEntryDialog
          entry={entries.find((item) => item.id === editingEntry.id) ?? editingEntry}
          onClose={() => setEditingEntry(null)}
          onChanged={() => {
            setEditingEntry(null);
            setSelectedEntry(null);
            void rangeQuery.refetch();
          }}
        />
      ) : null}
    </div>
  );
}

function CreateCalendarEntryDialog({
  open,
  initialRange,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  initialRange: { startIso: string; endIso?: string; allDay: boolean } | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const { t } = useLingui();
  const [title, setTitle] = useState("");
  const [allDay, setAllDay] = useState(false);
  const [startsAt, setStartsAt] = useState(() => toLocalDateTimeInput(new Date().toISOString()));
  const [endsAt, setEndsAt] = useState("");
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (!open) return;
    setTitle("");
    const startIso = initialRange?.startIso ?? new Date().toISOString();
    const isAllDay = initialRange?.allDay ?? false;
    setAllDay(isAllDay);
    setStartsAt(isAllDay ? toLocalDateInput(startIso) : toLocalDateTimeInput(startIso));
    if (initialRange?.endIso) {
      setEndsAt(
        isAllDay
          ? localDateKey(entryLastDay(startIso, initialRange.endIso))
          : toLocalDateTimeInput(initialRange.endIso),
      );
    } else {
      setEndsAt("");
    }
    setNotes("");
  }, [open, initialRange]);

  const create = useSave({
    save: async (_: undefined, client) => {
      const startIso = parseLocalInputToIso(startsAt, allDay);
      if (!startIso) throw new ClientError("BAD_REQUEST", t`Choose a valid start date`);
      const endIso = endsAt ? parseEndInputToIso(endsAt, allDay) : null;
      if (endsAt && !endIso) throw new ClientError("BAD_REQUEST", t`Choose a valid end date`);
      await client.calendar.createEntry({
        title: title.trim(),
        startsAt: startIso,
        endsAt: endIso,
        allDay,
        notes: notes.trim() || null,
        status: "planned",
      });
    },
    failed: t`Could not create entry`,
    onSaved: () => {
      toast.success(t`Saved`);
      onOpenChange(false);
      onSaved();
    },
  });

  return (
    <Dialog open={open} onOpenChange={(next) => !create.pending && onOpenChange(next)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            <Trans>New calendar entry</Trans>
          </DialogTitle>
        </DialogHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!title.trim()) return;
            create.run(undefined);
          }}
        >
          <fieldset className="min-w-0" disabled={create.pending}>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="cal-new-title">
                  <Trans>Title</Trans>
                </FieldLabel>
                <Input
                  id="cal-new-title"
                  dir="auto"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={t`Entry title`}
                  required
                />
              </Field>
              <Field orientation="horizontal">
                <FieldLabel htmlFor="cal-new-allday">
                  <Trans>All day</Trans>
                </FieldLabel>
                <Switch
                  id="cal-new-allday"
                  checked={allDay}
                  onCheckedChange={(checked) => {
                    setAllDay(checked);
                    const currentIso =
                      parseLocalInputToIso(startsAt, allDay) ?? new Date().toISOString();
                    setStartsAt(
                      checked ? toLocalDateInput(currentIso) : toLocalDateTimeInput(currentIso),
                    );
                    setEndsAt("");
                  }}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="cal-new-start">
                  <Trans>Starts</Trans>
                </FieldLabel>
                <Input
                  id="cal-new-start"
                  type={allDay ? "date" : "datetime-local"}
                  value={startsAt}
                  onChange={(e) => setStartsAt(e.target.value)}
                  required
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="cal-new-end">
                  <Trans>Ends</Trans>
                </FieldLabel>
                <Input
                  id="cal-new-end"
                  type={allDay ? "date" : "datetime-local"}
                  min={startsAt}
                  value={endsAt}
                  onChange={(e) => setEndsAt(e.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="cal-new-notes">
                  <Trans>Notes</Trans>
                </FieldLabel>
                <Textarea
                  id="cal-new-notes"
                  dir="auto"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={3}
                />
              </Field>
              <DialogFooter>
                <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
                  <Trans>Cancel</Trans>
                </Button>
                <Button type="submit" disabled={create.pending || !title.trim()}>
                  <Trans>Save</Trans>
                </Button>
              </DialogFooter>
            </FieldGroup>
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EditCalendarEntryDialog({
  entry,
  onClose,
  onChanged,
}: {
  entry: CalendarEntry;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { t } = useLingui();
  const statusLabels: Record<CalendarEntryStatus, string> = {
    planned: t`Planned`,
    done: t`Done`,
    cancelled: t`Cancelled`,
  };
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [title, setTitle] = useState(entry.title);
  const [allDay, setAllDay] = useState(entry.allDay);
  const [startsAt, setStartsAt] = useState(
    entry.allDay ? toLocalDateInput(entry.startsAt) : toLocalDateTimeInput(entry.startsAt),
  );
  const [endsAt, setEndsAt] = useState(
    entry.endsAt
      ? entry.allDay
        ? localDateKey(entryLastDay(entry.startsAt, entry.endsAt))
        : toLocalDateTimeInput(entry.endsAt)
      : "",
  );
  const [status, setStatus] = useState<CalendarEntryStatus>(entry.status ?? "planned");
  const [notes, setNotes] = useState(entry.notes ?? "");

  const update = useSave({
    save: async (_: undefined, client) => {
      if (!entry.recordId) return;
      const startIso = parseLocalInputToIso(startsAt, allDay);
      if (!startIso) throw new ClientError("BAD_REQUEST", t`Choose a valid start date`);
      const endIso = endsAt ? parseEndInputToIso(endsAt, allDay) : null;
      if (endsAt && !endIso) throw new ClientError("BAD_REQUEST", t`Choose a valid end date`);
      await client.calendar.updateEntry({
        recordId: entry.recordId,
        title: title.trim(),
        startsAt: startIso,
        endsAt: endIso,
        allDay,
        status,
        notes: notes.trim() || null,
      });
    },
    failed: t`Could not update entry`,
    onSaved: () => {
      toast.success(t`Saved`);
      onChanged();
    },
  });

  const remove = useSave({
    save: async (_: undefined, client) => {
      if (!entry.recordId) return;
      await client.calendar.deleteEntry({ recordId: entry.recordId });
    },
    failed: t`Could not delete entry`,
    onSaved: () => {
      toast.success(t`Deleted`);
      onChanged();
    },
  });

  return (
    <>
      <Dialog open onOpenChange={(open) => !open && !update.pending && onClose()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t`Edit entry`}</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!title.trim()) return;
              update.run(undefined);
            }}
          >
            <fieldset className="min-w-0" disabled={update.pending}>
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="cal-edit-title">
                    <Trans>Title</Trans>
                  </FieldLabel>
                  <Input
                    id="cal-edit-title"
                    dir="auto"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    required
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="cal-edit-status">
                    <Trans>Status</Trans>
                  </FieldLabel>
                  <OptionSelect<CalendarEntryStatus>
                    id="cal-edit-status"
                    value={status}
                    onValueChange={(value) => value && setStatus(value)}
                    options={Object.entries(statusLabels).map(([value, label]) => ({
                      value: value as CalendarEntryStatus,
                      label,
                    }))}
                  />
                </Field>
                <Field orientation="horizontal">
                  <FieldLabel htmlFor="cal-edit-allday">
                    <Trans>All day</Trans>
                  </FieldLabel>
                  <Switch
                    id="cal-edit-allday"
                    checked={allDay}
                    onCheckedChange={(checked) => {
                      setAllDay(checked);
                      const currentIso = parseLocalInputToIso(startsAt, allDay) ?? entry.startsAt;
                      setStartsAt(
                        checked ? toLocalDateInput(currentIso) : toLocalDateTimeInput(currentIso),
                      );
                      setEndsAt("");
                    }}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="cal-edit-start">
                    <Trans>Starts</Trans>
                  </FieldLabel>
                  <Input
                    id="cal-edit-start"
                    type={allDay ? "date" : "datetime-local"}
                    value={startsAt}
                    onChange={(e) => setStartsAt(e.target.value)}
                    required
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="cal-edit-end">
                    <Trans>Ends</Trans>
                  </FieldLabel>
                  <Input
                    id="cal-edit-end"
                    type={allDay ? "date" : "datetime-local"}
                    min={startsAt}
                    value={endsAt}
                    onChange={(e) => setEndsAt(e.target.value)}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="cal-edit-notes">
                    <Trans>Notes</Trans>
                  </FieldLabel>
                  <Textarea
                    id="cal-edit-notes"
                    dir="auto"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    rows={3}
                  />
                </Field>
                <div className="flex items-center justify-between pt-2">
                  <Button
                    type="button"
                    variant="destructive-secondary"
                    size="sm"
                    onClick={() => setConfirmDelete(true)}
                  >
                    <Trash2 data-icon="inline-start" aria-hidden="true" />
                    <Trans>Delete</Trans>
                  </Button>
                  <div className="flex gap-2">
                    <Button type="button" variant="secondary" onClick={onClose}>
                      <Trans>Cancel</Trans>
                    </Button>
                    <Button type="submit" disabled={update.pending || !title.trim()}>
                      <Trans>Save</Trans>
                    </Button>
                  </div>
                </div>
              </FieldGroup>
            </fieldset>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmDelete}
        busy={remove.pending}
        onCancel={() => setConfirmDelete(false)}
        title={<Trans>Delete calendar entry?</Trans>}
        description={<Trans>This removes the entry from your calendar.</Trans>}
        confirmLabel={<Trans>Delete</Trans>}
        onConfirm={() => remove.run(undefined)}
      />
    </>
  );
}
