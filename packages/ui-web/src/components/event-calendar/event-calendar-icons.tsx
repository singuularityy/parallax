import { cn } from "@rakazo/ui-web/lib/utils";
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, XIcon } from "lucide-react";

export function EventCalendarPrevIcon() {
  return <ChevronLeftIcon className="rtl:rotate-180" aria-hidden="true" />;
}

export function EventCalendarNextIcon() {
  return <ChevronRightIcon className="rtl:rotate-180" aria-hidden="true" />;
}

const hoverIconClassName =
  "text-muted-foreground group-hover:text-foreground group-focus-visible:text-foreground";

export function EventCalendarCloseIcon() {
  return <XIcon className={cn("size-5", hoverIconClassName)} aria-hidden="true" />;
}

export function EventCalendarExpanderIcon(props: { isExpanded: boolean }) {
  return (
    <ChevronDownIcon
      aria-hidden="true"
      className={cn(
        "m-px size-4",
        hoverIconClassName,
        !props.isExpanded && "-rotate-90 rtl:rotate-90",
      )}
    />
  );
}
