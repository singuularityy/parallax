import type { CalendarOptions, DayCellInfo } from "@fullcalendar/react";
import FullCalendar from "@fullcalendar/react";
import "@fullcalendar/react/skeleton.css";
import { cn } from "@rakazo/ui-web/lib/utils";

const blockPointerResizerClass = "absolute hidden group-hover:block";
const rowPointerResizerClass = `${blockPointerResizerClass} inset-y-0 w-2`;
const columnPointerResizerClass = `${blockPointerResizerClass} inset-x-0 h-2`;

const blockTouchResizerClass =
  "absolute size-2 border border-(--fc-event-color) bg-background rounded-full";
const rowTouchResizerClass = `${blockTouchResizerClass} top-1/2 -mt-1`;
const columnTouchResizerClass = `${blockTouchResizerClass} left-1/2 -ml-1`;

const tallDayCellBottomClass = "min-h-4";
const getShortDayCellBottomClass = (info: DayCellInfo) => cn(!info.isNarrow && "min-h-px");

const dayRowCommonClasses: CalendarOptions = {
  listItemEventClass: (info) =>
    cn("mb-px min-w-0 rounded-sm p-px", info.isNarrow ? "mx-px" : "mx-0.5"),
  listItemEventBeforeClass: (info) => cn("shrink-0 border-4", info.isNarrow ? "ms-0.5" : "ms-1"),
  listItemEventInnerClass: (info) =>
    cn(
      "min-w-0 flex-1 overflow-hidden",
      info.isNarrow ? "py-px text-caption" : "py-0.5 text-label",
    ),
  listItemEventTimeClass: (info) =>
    cn(info.isNarrow ? "ps-0.5" : "ps-1", "shrink-0 whitespace-nowrap tabular-nums"),
  listItemEventTitleClass: (info) =>
    cn(
      info.isNarrow ? "px-0.5" : "px-1",
      "rk-fc-bidi-title min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap text-start font-semibold",
    ),
  rowEventClass: (info) => cn("min-w-0", info.isStart && "ms-px", info.isEnd && "me-px"),
  rowEventInnerClass: (info) => cn("min-w-0 overflow-hidden", info.isNarrow ? "py-px" : "py-0.5"),
  rowMoreLinkClass: (info) =>
    cn(
      "mb-px rounded-sm border hover:bg-foreground/5",
      info.isNarrow ? "mx-px border-primary" : "mx-0.5 border-transparent",
    ),
  rowMoreLinkInnerClass: (info) =>
    info.isNarrow ? "px-0.5 py-px text-caption" : "px-1 py-0.5 text-label",
};

export type EventCalendarViewProps = CalendarOptions &
  Required<Pick<CalendarOptions, "popoverCloseContent">>;

function BidiEventContent({
  event,
  timeText,
  timeClass,
  titleClass,
}: {
  event: { title: string };
  timeText: string;
  timeClass: string;
  titleClass: string;
}) {
  return (
    <>
      {timeText ? (
        <div className={timeClass}>
          <span dir="ltr" className="rk-fc-ltr-time inline-block tabular-nums">
            {timeText}
          </span>
        </div>
      ) : null}
      <div className={titleClass} title={event.title}>
        <span dir="auto" className="rk-fc-bidi-title">
          {event.title}
        </span>
      </div>
    </>
  );
}

function CellBidiEventContent({
  event,
  timeText,
  timeClass,
  titleClass,
}: {
  event: { title: string };
  timeText: string;
  timeClass: string;
  titleClass: string;
}) {
  return (
    <>
      {timeText ? (
        <div className={timeClass}>
          <span dir="ltr" className="rk-fc-ltr-time inline-block tabular-nums">
            {timeText}
          </span>
        </div>
      ) : null}
      <div className={titleClass} dir="auto" title={event.title}>
        {event.title}
      </div>
    </>
  );
}

export function EventCalendarViews({
  views: userViews,
  eventContent,
  eventTimeFormat = { hour: "2-digit", minute: "2-digit", hour12: false },
  ...restOptions
}: EventCalendarViewProps) {
  return (
    <FullCalendar
      eventShortHeight={50}
      eventColor="var(--rk-fc-accent)"
      eventContrastColor="var(--rk-fc-accent-ink)"
      eventTimeFormat={eventTimeFormat}
      eventClass={(info) =>
        cn(
          info.isSelected
            ? ["outline-2", info.isDragging ? "shadow-lg" : "shadow-md"]
            : "focus-visible:outline-2",
          "outline-ring/50",
        )
      }
      eventContent={eventContent ?? ((info) => <BidiEventContent {...info} />)}
      backgroundEventColor="var(--rk-fc-bg-event)"
      backgroundEventClass="rk-fc-bg-event print:border print:border-(--fc-event-color)"
      backgroundEventTitleClass={(info) =>
        cn(
          "rk-fc-bidi-title italic opacity-60",
          info.isNarrow ? "px-1 py-1.5 text-caption" : "px-2 py-2.5 text-label",
        )
      }
      listItemEventClass={(info) =>
        cn("items-center", info.isSelected ? "bg-foreground/8" : "hover:bg-foreground/5")
      }
      listItemEventBeforeClass="rk-fc-list-dot rounded-full"
      listItemEventInnerClass="flex flex-row items-center"
      blockEventClass={(info) =>
        cn(
          "rk-fc-block-event group relative border-transparent print:border-(--fc-event-color) print:bg-white",
          !info.isSelected && info.isDragging && "opacity-75",
        )
      }
      blockEventInnerClass="print:text-black"
      blockEventTimeClass="overflow-hidden whitespace-nowrap"
      blockEventTitleClass="rk-fc-bidi-title overflow-hidden whitespace-nowrap"
      rowEventClass={(info) =>
        cn(
          "mb-px border-y",
          info.isStart ? "rounded-s-sm border-s" : !info.isNarrow && "ms-2",
          info.isEnd ? "rounded-e-sm border-e" : !info.isNarrow && "me-2",
        )
      }
      rowEventBeforeClass={(info) =>
        info.isStartResizable
          ? cn(info.isSelected ? rowTouchResizerClass : rowPointerResizerClass, "-start-1")
          : !info.isStart && !info.isNarrow
            ? "absolute -start-2 -top-px -bottom-px w-2"
            : ""
      }
      rowEventBeforeContent={(info) =>
        !info.isStart && !info.isNarrow ? (
          filledRightTriangle("size-full rotate-180 text-(--fc-event-color) rtl:rotate-0")
        ) : (
          <></>
        )
      }
      rowEventAfterClass={(info) =>
        info.isEndResizable
          ? cn(info.isSelected ? rowTouchResizerClass : rowPointerResizerClass, "-end-1")
          : !info.isEnd && !info.isNarrow
            ? "absolute -end-2 -top-px -bottom-px w-2"
            : ""
      }
      rowEventAfterContent={(info) =>
        !info.isEnd && !info.isNarrow ? (
          filledRightTriangle("size-full text-(--fc-event-color) rtl:rotate-180")
        ) : (
          <></>
        )
      }
      rowEventInnerClass={(info) =>
        cn("flex flex-row items-center", info.isNarrow ? "text-caption" : "text-label")
      }
      rowEventTimeClass={(info) => cn("shrink-1 font-semibold", info.isNarrow ? "ps-0.5" : "ps-1")}
      rowEventTitleClass={(info) => cn("shrink-100", info.isNarrow ? "px-0.5" : "px-1")}
      columnEventTitleSticky={false}
      columnEventClass={(info) =>
        cn(
          "border-x ring ring-background",
          info.isStart && "rounded-t-sm border-t",
          info.isEnd && "mb-px rounded-b-sm border-b",
        )
      }
      columnEventBeforeClass={(info) =>
        cn(
          info.isStartResizable && [
            info.isSelected ? columnTouchResizerClass : columnPointerResizerClass,
            "-top-1",
          ],
        )
      }
      columnEventAfterClass={(info) =>
        cn(
          info.isEndResizable && [
            info.isSelected ? columnTouchResizerClass : columnPointerResizerClass,
            "-bottom-1",
          ],
        )
      }
      columnEventInnerClass={(info) =>
        cn(
          "flex",
          info.isShort
            ? "flex-row items-center gap-1 p-1"
            : ["flex-col", info.isNarrow ? "px-1 py-0.5" : "px-2 py-1"],
          info.isShort || info.isNarrow ? "text-caption" : "text-label",
        )
      }
      columnEventTimeClass={(info) =>
        cn("order-1 shrink-100", !info.isShort && (info.isNarrow ? "pb-0.5" : "pb-1"))
      }
      columnEventTitleClass={(info) =>
        cn("shrink-1", !info.isShort && (info.isNarrow ? "py-0.5" : "py-1"))
      }
      moreLinkClass="outline-ring/50 focus-visible:outline-2"
      moreLinkInnerClass="overflow-hidden whitespace-nowrap"
      columnMoreLinkClass="rk-fc-more-column mb-px rounded-sm border border-transparent ring ring-background"
      columnMoreLinkInnerClass={(info) => (info.isNarrow ? "p-0.5 text-caption" : "p-1 text-label")}
      dayHeaderAlign="center"
      dayHeaderClass={(info) =>
        cn(
          "rk-fc-cell justify-center",
          info.isMajor && "rk-fc-cell-major",
          info.isDisabled && !info.inPopover && "rk-fc-off",
        )
      }
      dayHeaderInnerClass="group mx-2 mt-2 flex flex-col items-center outline-none"
      dayHeaderContent={(info) => (
        <>
          {info.weekdayText ? (
            <div className="text-label text-muted-foreground">{info.weekdayText}</div>
          ) : null}
          {info.dayNumberText ? (
            <div
              className={cn(
                "m-0.5 flex flex-row items-center justify-center rounded-full tabular-nums",
                info.isNarrow ? "size-7 text-body" : "size-8 text-body-lg",
                info.isToday
                  ? "rk-fc-today-badge"
                  : info.hasNavLink && "group-hover:bg-foreground/5",
                info.hasNavLink && "outline-ring/50 group-focus-visible:outline-2",
              )}
            >
              {info.dayNumberText}
            </div>
          ) : null}
        </>
      )}
      dayCellClass={(info) =>
        cn("rk-fc-cell border", info.isMajor && "rk-fc-cell-major", info.isDisabled && "rk-fc-off")
      }
      dayCellTopClass={(info) =>
        cn("flex flex-row", info.isNarrow ? "min-h-px justify-end" : "min-h-0.5 justify-center")
      }
      dayCellTopInnerClass={(info) =>
        cn(
          "flex flex-row items-center justify-center whitespace-nowrap rounded-full tabular-nums",
          info.isNarrow ? "m-px h-5 text-caption" : "m-1.5 h-6 text-body-sm",
          info.text === info.dayNumberText
            ? info.isNarrow
              ? "w-5"
              : "w-6"
            : info.isNarrow
              ? "px-1"
              : "px-2",
          info.isToday
            ? ["rk-fc-today-badge", info.hasNavLink && "outline-ring/50 focus-visible:outline-2"]
            : info.hasNavLink && "hover:bg-foreground/5",
          info.isOther && "text-muted-foreground",
          info.monthText && "font-semibold",
        )
      }
      dayCellInnerClass={(info) => cn(info.inPopover && "p-2")}
      popoverFormat={{ day: "numeric", weekday: "short" }}
      popoverClass="pointer-events-auto z-50 m-1 min-w-60 overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-lg"
      popoverCloseClass="group absolute end-2 top-2 size-8 items-center justify-center rounded-full outline-ring/50 hover:bg-foreground/5 focus-visible:outline-2"
      dayLaneClass={(info) =>
        cn("rk-fc-cell border", info.isMajor && "rk-fc-cell-major", info.isDisabled && "rk-fc-off")
      }
      dayLaneInnerClass={(info) =>
        info.isStack ? "m-1" : info.isNarrow ? "mx-px" : "ms-0.5 me-[2.5%]"
      }
      slotLaneClass={(info) => cn("rk-fc-cell border", info.isMinor && "border-dotted")}
      listDayFormat={{ day: "numeric" }}
      listDayAltFormat={{ month: "short", weekday: "short", forceCommas: true }}
      listDayClass={(info) =>
        cn("rk-fc-list-day flex flex-row items-start", !info.isLast && "border-b")
      }
      listDayHeaderClass="flex min-h-9 w-1/3 max-w-44 shrink-0 flex-row items-center gap-2 p-2"
      listDayHeaderInnerClass={(info) =>
        cn(
          !info.level
            ? [
                "flex h-9 flex-row items-center rounded-full text-body-lg tabular-nums",
                info.text === info.dayNumberText ? "w-9 justify-center" : "px-3",
                info.isToday
                  ? [
                      "rk-fc-today-badge",
                      info.hasNavLink && "outline-ring/50 focus-visible:outline-2",
                    ]
                  : info.hasNavLink && "hover:bg-foreground/5",
              ]
            : ["text-label text-muted-foreground", info.hasNavLink && "hover:underline"],
        )
      }
      listDayBodyClass="min-w-0 grow gap-1 py-2"
      singleMonthClass={(info) =>
        cn(
          info.multiMonthColumns > 1 && "m-4",
          info.multiMonthColumns === 1 && !info.isLast && "rk-fc-list-day border-b",
        )
      }
      singleMonthHeaderClass={(info) =>
        cn(
          info.multiMonthColumns > 1 ? "pb-2" : "rk-fc-header-surface border-b py-1",
          "items-center",
        )
      }
      singleMonthHeaderInnerClass={(info) =>
        cn(
          "rounded-full px-3 py-1 text-body-lg font-semibold",
          info.hasNavLink && "hover:bg-foreground/5",
        )
      }
      tableHeaderClass="rk-fc-header-surface"
      fillerClass={(info) =>
        cn("rk-fc-cell border opacity-50", info.inTableHeader && "border-transparent")
      }
      dayNarrowWidth={100}
      dayHeaderRowClass="rk-fc-cell border"
      dayRowClass="rk-fc-cell border"
      navLinkClass="outline-ring/50 focus-visible:outline-2"
      inlineWeekNumberClass={(info) =>
        cn(
          "absolute flex flex-row items-center whitespace-nowrap bg-foreground/10",
          info.isNarrow
            ? "start-0 top-0.5 my-px h-4 rounded-e-full pe-1 text-caption"
            : "start-1 top-1.5 h-6 rounded-full px-2 text-body-sm",
          info.hasNavLink && "outline-ring/50 hover:bg-foreground/20 focus-visible:outline-2",
        )
      }
      nonBusinessHoursClass="rk-fc-off"
      highlightClass="rk-fc-highlight"
      nowIndicatorLineClass="-m-px border border-destructive"
      nowIndicatorDotClass="-m-[6px] size-0 rounded-full border-6 border-destructive ring-2 ring-background"
      views={{
        ...userViews,
        dayGrid: {
          ...dayRowCommonClasses,
          eventContent: (info) => <CellBidiEventContent {...info} />,
          dayCellBottomClass: getShortDayCellBottomClass,
          ...userViews?.dayGrid,
        },
        multiMonth: {
          ...dayRowCommonClasses,
          dayCellBottomClass: getShortDayCellBottomClass,
          tableBodyClass: (info) =>
            cn(info.multiMonthColumns > 1 && "overflow-hidden rounded-sm border"),
          dayHeaderInnerClass: (info) => cn(!info.inPopover && "mb-2"),
          dayHeaderDividerClass: (info) => cn(info.multiMonthColumns === 1 && "border-b"),
          ...userViews?.multiMonth,
        },
        timeGrid: {
          ...dayRowCommonClasses,
          dayCellBottomClass: tallDayCellBottomClass,
          weekNumberHeaderClass: "items-center justify-end",
          weekNumberHeaderInnerClass: (info) =>
            cn(
              "my-2 ms-1 flex flex-row items-center rounded-full bg-foreground/10",
              info.options.dayMinWidth !== undefined && "me-1",
              info.isNarrow ? "h-5 px-1.5 text-label" : "h-6 px-2 text-body-sm",
              info.hasNavLink && "outline-ring/50 hover:bg-foreground/20 focus-visible:outline-2",
            ),
          allDayHeaderClass: "items-center justify-end",
          allDayHeaderInnerClass: (info) =>
            cn("m-2 text-end", info.isNarrow ? "text-caption" : "text-body-sm"),
          allDayDividerClass: "border-b",
          slotHeaderClass: (info) =>
            cn("rk-fc-cell w-2 self-end justify-end border", info.isMinor && "border-dotted"),
          slotHeaderInnerClass: (info) =>
            cn(
              "relative my-2 me-3 ms-2",
              info.isNarrow ? "-top-4 text-caption" : "-top-5 text-body-sm",
              info.isFirst && "hidden",
            ),
          slotHeaderDividerClass: (info) =>
            cn(
              "border-e",
              info.inTableHeader && info.options.dayMinWidth === undefined && "border-transparent",
            ),
          ...userViews?.timeGrid,
        },
        list: {
          listItemEventClass: "group min-w-0 gap-2 rounded-s-full p-2",
          listItemEventBeforeClass: "mx-2 shrink-0 border-5",
          listItemEventInnerClass: "min-w-0 flex-1 gap-2 overflow-hidden text-body-sm",
          listItemEventTimeClass:
            "w-32 shrink-0 overflow-hidden whitespace-nowrap text-ellipsis tabular-nums text-start",
          listItemEventTitleClass: (info) =>
            cn(
              "rk-fc-bidi-title min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap text-start",
              info.event.url && "group-hover:underline",
            ),
          noEventsClass: "flex grow flex-col items-center justify-center",
          noEventsInnerClass: "py-14",
          ...userViews?.list,
        },
      }}
      {...restOptions}
    />
  );
}

function filledRightTriangle(className?: string) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 800 2200"
      preserveAspectRatio="none"
      className={className}
      aria-hidden="true"
    >
      <polygon points="0,0 66,0 800,1100 66,2200 0,2200" fill="currentColor" />
    </svg>
  );
}
