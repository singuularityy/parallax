import { I18nProvider } from "@lingui/react";
import type { CalendarEntry } from "@rakazo/contracts";
import { botColors } from "@rakazo/ui-tokens";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  KitLabelsProvider,
  Toaster,
  ToggleGroup,
  ToggleGroupItem,
  toast,
} from "@rakazo/ui-web";
import { useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { EventCalendar } from "../../src/components/event-calendar";
import type { CalendarAgentProfile } from "../../src/components/messages/CalendarCard";
import { CalendarCard } from "../../src/components/messages/CalendarCard";
import { bootstrapI18n, i18n } from "../../src/lib/locale/i18n";
import { applyResolvedAppearance } from "../../src/lib/preferences/ui-appearance";
import type { CalendarFilterMode } from "../../src/pages/space/calendar-helpers";
import {
  calendarEntryColor,
  filterCalendarEntries,
  toCalendarCardEvent,
} from "../../src/pages/space/calendar-helpers";
import "../../src/styles.css";

function isoAt(dayOffset: number, hour: number, minute = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + dayOffset);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}

const SAMPLE_ENTRIES: CalendarEntry[] = [
  {
    id: "session-1",
    source: "meeting",
    title: "Funding — Misk",
    startsAt: isoAt(0, 19, 45),
    endsAt: isoAt(0, 21, 45),
    allDay: false,
    status: "planned",
    notes: "مراجعة العرض التقديمي وجولة التمويل https://meet.google.com/abc-defg-hij",
    editable: true,
    collectionId: null,
    recordId: "1",
    routineId: null,
    botId: "polaris",
    meetingSessionId: null,
  },
  {
    id: "session-2",
    source: "collection",
    title: "مراجعة خطة الربع الأول (Q1)",
    startsAt: isoAt(1, 11, 0),
    endsAt: isoAt(1, 12, 30),
    allDay: false,
    status: "planned",
    notes: "مناقشة مؤشرات الأداء وأهداف المنتج مع الفريق",
    editable: true,
    collectionId: null,
    recordId: "2",
    routineId: null,
    botId: null,
    meetingSessionId: null,
  },
  {
    id: "session-3",
    source: "meeting_booking",
    title: "Design Review (Mobile RTL)",
    startsAt: isoAt(2, 15, 0),
    endsAt: isoAt(2, 16, 0),
    allDay: false,
    status: "planned",
    notes: "تجربة بطاقات التقويم على الشاشات الصغيرة",
    editable: false,
    collectionId: null,
    recordId: null,
    routineId: null,
    botId: "atlas",
    meetingSessionId: null,
  },
  {
    id: "routine-1",
    source: "routine",
    title: "email & whatsapp",
    startsAt: isoAt(0, 8, 30),
    endsAt: isoAt(0, 9, 0),
    allDay: false,
    status: "planned",
    notes: "فرز الرسائل الواردة وتلخيص الأولويات تلقائياً",
    editable: false,
    collectionId: null,
    recordId: null,
    routineId: "r-1",
    botId: "polaris",
    meetingSessionId: null,
  },
  {
    id: "routine-2",
    source: "routine",
    title: "Nexus Daily Briefing",
    startsAt: isoAt(1, 7, 30),
    endsAt: isoAt(1, 8, 0),
    allDay: false,
    status: "planned",
    notes: "تقرير الصباح اليومي للمشاريع والمهام الحرجة",
    editable: false,
    collectionId: null,
    recordId: null,
    routineId: "r-2",
    botId: "polaris",
    meetingSessionId: null,
  },
  {
    id: "routine-3",
    source: "routine",
    title: "X radar",
    startsAt: isoAt(2, 9, 0),
    endsAt: isoAt(2, 9, 30),
    allDay: false,
    status: "planned",
    notes: "رصد الأخبار التقنية والمنشورات المهمة",
    editable: false,
    collectionId: null,
    recordId: null,
    routineId: "r-3",
    botId: "atlas",
    meetingSessionId: null,
  },
  {
    id: "routine-4",
    source: "routine",
    title: "Atlas Weekly Brief",
    startsAt: isoAt(3, 10, 0),
    endsAt: isoAt(3, 10, 45),
    allDay: false,
    status: "planned",
    notes: "ملخص أسبوعي للتقدم والعوائق",
    editable: false,
    collectionId: null,
    recordId: null,
    routineId: "r-4",
    botId: "atlas",
    meetingSessionId: null,
  },
];

const VIEW_LABELS: Record<string, string> = {
  dayGridMonth: "شهري",
  dayGridWeek: "أسبوعي",
  listWeek: "قائمة",
};

// Matches the server bot profile shape (`id`, `color`, `avatarSet`) passed to `BotAvatar`.
const PREVIEW_AGENT_PROFILES: Record<string, CalendarAgentProfile> = {
  polaris: { id: "polaris", color: botColors[3], avatarSet: "rakazo" },
  atlas: { id: "atlas", color: botColors[2], avatarSet: "rakazo" },
  nexus: { id: "nexus", color: botColors[4], avatarSet: "rakazo" },
};

function MonarchCalendarPreview() {
  const [filter, setFilter] = useState<CalendarFilterMode>("sessions");
  const [selected, setSelected] = useState<CalendarEntry | null>(null);

  const filtered = useMemo(() => filterCalendarEntries(SAMPLE_ENTRIES, filter), [filter]);
  const events = useMemo(
    () =>
      filtered.map((entry) => ({
        id: entry.id,
        title: entry.title,
        start: entry.startsAt,
        end: entry.endsAt ?? undefined,
        allDay: entry.allDay,
        editable: entry.editable,
        color: calendarEntryColor(entry),
        extendedProps: { entry },
      })),
    [filtered],
  );

  return (
    <div
      className="rk-monarch-calendar flex min-h-screen flex-col gap-4 p-4 text-foreground"
      dir="rtl"
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-heading2 font-semibold">التقويم</div>
        </div>
        <ToggleGroup
          variant="segmented"
          size="sm"
          spacing={1}
          aria-label="تصفية أحداث التقويم"
          value={[filter]}
          onValueChange={(values) => {
            const next = values[0];
            if (next === "all" || next === "sessions" || next === "routines") setFilter(next);
          }}
        >
          <ToggleGroupItem value="all">الكل</ToggleGroupItem>
          <ToggleGroupItem value="sessions">جلساتي</ToggleGroupItem>
          <ToggleGroupItem value="routines">روتين الوكلاء</ToggleGroupItem>
        </ToggleGroup>
      </header>

      <div className="min-h-[620px] flex-1">
        <EventCalendar
          className="h-full min-h-[620px]"
          height="620px"
          availableViews={["dayGridMonth", "dayGridWeek", "listWeek"]}
          viewLabels={VIEW_LABELS}
          todayLabel="اليوم"
          editable
          selectable
          nowIndicator
          navLinks
          events={events}
          direction="rtl"
          locale="ar"
          eventClick={(info) => {
            const entry = info.event.extendedProps.entry as CalendarEntry | undefined;
            if (entry) setSelected(entry);
          }}
        />
      </div>

      <section className="flex flex-col gap-3 pt-2">
        <div className="text-label font-medium text-muted-foreground">
          معاينة بطاقات المحادثة المختصرة (حدث واحد + يوم متعدد المواعيد + أكثر من 3 مواعيد)
        </div>
        <div className="flex flex-wrap items-start gap-3">
          {/* 1. Single event card (unchanged) */}
          <CalendarCard
            locale="ar"
            accentColor={calendarEntryColor(SAMPLE_ENTRIES[6]!)}
            agentProfiles={PREVIEW_AGENT_PROFILES}
            event={toCalendarCardEvent(SAMPLE_ENTRIES[6]!, i18n, "Atlas")}
            onRemind={(_ev, active) =>
              toast.success(active ? "تم تفعيل التذكير قبل 15 دقيقة" : "تم إلغاء التذكير")
            }
          />

          {/* 2. Stacked Day Card (2 events on Dec 25) */}
          <CalendarCard
            locale="ar"
            agentProfiles={PREVIEW_AGENT_PROFILES}
            events={[
              toCalendarCardEvent(SAMPLE_ENTRIES[0]!, i18n, "Polaris"),
              toCalendarCardEvent(SAMPLE_ENTRIES[3]!, i18n, "Polaris"),
            ]}
            onRemind={(_ev, active) =>
              toast.success(active ? "تم تفعيل التذكير قبل 15 دقيقة" : "تم إلغاء التذكير")
            }
          />

          {/* 3. Stacked Day Card with > 3 events (shows first 2 + "+ 2 مواعيد أخرى اليوم") */}
          <CalendarCard
            locale="ar"
            agentProfiles={PREVIEW_AGENT_PROFILES}
            events={[
              toCalendarCardEvent(SAMPLE_ENTRIES[0]!, i18n, "Polaris"),
              toCalendarCardEvent(SAMPLE_ENTRIES[3]!, i18n, "Polaris"),
              {
                ...toCalendarCardEvent(SAMPLE_ENTRIES[1]!, i18n, "Polaris"),
                month_label: "ديسمبر",
                day_number: "25",
              },
              {
                ...toCalendarCardEvent(SAMPLE_ENTRIES[5]!, i18n, "Atlas"),
                month_label: "ديسمبر",
                day_number: "25",
              },
            ]}
            onRemind={(_ev, active) =>
              toast.success(active ? "تم تفعيل التذكير قبل 15 دقيقة" : "تم إلغاء التذكير")
            }
          />
        </div>
      </section>

      <Dialog
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
      >
        <DialogContent
          showCloseButton={false}
          overlayClassName="bg-black/60 backdrop-blur-sm"
          className="rk-cal-scope rk-cal-dialog max-w-md w-full border-0 bg-transparent p-0 shadow-none"
        >
          <DialogHeader className="sr-only">
            <DialogTitle>{selected?.title ?? "تفاصيل الحدث"}</DialogTitle>
          </DialogHeader>
          {selected ? (
            <CalendarCard
              mode="details"
              locale="ar"
              accentColor={calendarEntryColor(selected)}
              agentProfiles={PREVIEW_AGENT_PROFILES}
              event={toCalendarCardEvent(
                selected,
                i18n,
                selected.botId === "atlas" ? "Atlas" : "Polaris",
              )}
              onClose={() => setSelected(null)}
              onEdit={() => toast.info("تم فتح وضع التعديل")}
              onRemind={(_ev, active) =>
                toast.success(active ? "تم تفعيل التذكير قبل 15 دقيقة" : "تم إلغاء التذكير")
              }
            />
          ) : null}
        </DialogContent>
      </Dialog>
      <Toaster />
    </div>
  );
}

await bootstrapI18n("ar");
applyResolvedAppearance("dark");
createRoot(document.getElementById("root")!).render(
  <I18nProvider i18n={i18n}>
    <KitLabelsProvider close="إغلاق" loading="جارٍ التحميل">
      <MonarchCalendarPreview />
    </KitLabelsProvider>
  </I18nProvider>,
);
