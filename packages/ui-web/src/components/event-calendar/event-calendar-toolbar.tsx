import type { CalendarController } from "@fullcalendar/react";
import { Button } from "@rakazo/ui-web/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@rakazo/ui-web/components/ui/tabs";
import { cn } from "@rakazo/ui-web/lib/utils";
import { EventCalendarNextIcon, EventCalendarPrevIcon } from "./event-calendar-icons";

export interface EventCalendarToolbarProps {
  className?: string;
  controller: CalendarController;
  availableViews: string[];
  addButton?: {
    isPrimary?: boolean;
    text?: string;
    hint?: string;
    click?: (ev: MouseEvent) => void;
  };
  viewLabels?: Record<string, string>;
  todayLabel?: string;
}

export function EventCalendarToolbar({
  className,
  controller,
  availableViews,
  addButton,
  viewLabels,
  todayLabel,
}: EventCalendarToolbarProps) {
  const buttons = controller.getButtonState();
  const activeView = controller.view?.type ?? availableViews[0] ?? "dayGridMonth";

  return (
    <div
      className={cn("rk-fc-toolbar flex flex-wrap items-center justify-between gap-3", className)}
    >
      <div className="flex shrink-0 items-center gap-2.5">
        {addButton ? (
          <Button
            size="sm"
            variant={addButton.isPrimary === false ? "secondary" : "default"}
            onClick={(ev) => addButton.click?.(ev.nativeEvent)}
            aria-label={addButton.hint}
          >
            {addButton.text}
          </Button>
        ) : null}
        <Button
          size="sm"
          onClick={() => controller.today()}
          aria-label={todayLabel ?? buttons.today.hint}
          variant="outline"
        >
          {todayLabel ?? buttons.today.text}
        </Button>
        <div className="flex items-center">
          <Button
            onClick={() => controller.prev()}
            disabled={buttons.prev.isDisabled}
            aria-label={buttons.prev.hint}
            variant="ghost"
            size="icon-sm"
          >
            <EventCalendarPrevIcon />
          </Button>
          <Button
            onClick={() => controller.next()}
            disabled={buttons.next.isDisabled}
            aria-label={buttons.next.hint}
            variant="ghost"
            size="icon-sm"
          >
            <EventCalendarNextIcon />
          </Button>
        </div>
        <div className="text-heading3 font-semibold text-foreground">{controller.view?.title}</div>
      </div>
      <Tabs
        value={activeView}
        onValueChange={(next) => {
          if (typeof next === "string") controller.changeView(next);
        }}
      >
        <TabsList>
          {availableViews.map((availableView) => (
            <TabsTrigger
              key={availableView}
              value={availableView}
              aria-label={viewLabels?.[availableView] ?? buttons[availableView]?.hint}
            >
              {viewLabels?.[availableView] ?? buttons[availableView]?.text ?? availableView}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
    </div>
  );
}
