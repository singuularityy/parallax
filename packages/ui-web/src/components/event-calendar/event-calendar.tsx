import type { CalendarOptions } from "@fullcalendar/react";
import { useCalendarController } from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/react/daygrid";
import interactionPlugin from "@fullcalendar/react/interaction";
import listPlugin from "@fullcalendar/react/list";
import multiMonthPlugin from "@fullcalendar/react/multimonth";
import timeGridPlugin from "@fullcalendar/react/timegrid";
import { cn } from "@rakazo/ui-web/lib/utils";
import { EventCalendarCloseIcon } from "./event-calendar-icons";
import { EventCalendarToolbar } from "./event-calendar-toolbar";
import { EventCalendarViews } from "./event-calendar-views";
import "./monarch-calendar.css";

const plugins = [dayGridPlugin, timeGridPlugin, listPlugin, interactionPlugin, multiMonthPlugin];
const defaultAvailableViews = [
  "dayGridMonth",
  "timeGridWeek",
  "timeGridDay",
  "listWeek",
  "multiMonthYear",
];
const navLinkDayClick = "timeGridDay";
const navLinkWeekClick = "timeGridWeek";

export interface EventCalendarProps
  extends Omit<CalendarOptions, "class" | "className" | "headerToolbar" | "footerToolbar"> {
  className?: string;
  availableViews?: string[];
  viewLabels?: Record<string, string>;
  todayLabel?: string;
  addButton?: {
    isPrimary?: boolean;
    text?: string;
    hint?: string;
    click?: (ev: MouseEvent) => void;
  };
}

export function EventCalendar({
  availableViews = defaultAvailableViews,
  viewLabels,
  todayLabel,
  addButton,
  className,
  height,
  contentHeight,
  direction,
  plugins: userPlugins = [],
  ...restOptions
}: EventCalendarProps) {
  const controller = useCalendarController();

  const hasBorderX = !(restOptions.borderlessX ?? restOptions.borderless);
  const hasBorderTop = !(restOptions.borderlessTop ?? restOptions.borderless);
  const hasBorderBottom = !(restOptions.borderlessBottom ?? restOptions.borderless);
  const isHeightAuto = height === "auto" || contentHeight === "auto";

  return (
    <div
      className={cn(
        "rk-monarch-calendar flex flex-col",
        hasBorderX && "border-x",
        hasBorderTop && "border-t",
        hasBorderBottom && "border-b",
        hasBorderTop && hasBorderX && "rounded-t-xl",
        hasBorderBottom && hasBorderX && "rounded-b-xl",
        !isHeightAuto && "overflow-hidden",
        className,
      )}
      style={{ height }}
      dir={direction === "rtl" ? "rtl" : direction === "ltr" ? "ltr" : undefined}
    >
      <EventCalendarToolbar
        className="px-4 py-3"
        controller={controller}
        availableViews={availableViews}
        viewLabels={viewLabels}
        todayLabel={todayLabel}
        addButton={addButton}
      />
      <div className="min-h-0 grow">
        <EventCalendarViews
          controller={controller}
          height={isHeightAuto ? "auto" : height !== undefined ? "100%" : contentHeight}
          initialView={availableViews[0]}
          navLinkDayClick={navLinkDayClick}
          navLinkWeekClick={navLinkWeekClick}
          plugins={[...plugins, ...userPlugins]}
          direction={direction}
          popoverCloseContent={() => <EventCalendarCloseIcon />}
          {...restOptions}
        />
      </div>
    </div>
  );
}
