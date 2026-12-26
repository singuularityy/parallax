// biome-ignore-all lint/correctness/noReactNativeRawText: This module is the DOM-only renderer for shared chat Markdown.
import { darkTokens } from "@rakazo/ui-tokens";
import { Button } from "@rakazo/ui-web";
import { useState } from "react";
import type { AtlasCardData, HermesCardData } from "./agent-card";

export function HermesCard({
  data,
  onReview,
  onSchedule,
  onArchive,
}: {
  data: HermesCardData;
  onReview?: () => void;
  onSchedule?: () => void;
  onArchive?: () => void;
}) {
  const [archived, setArchived] = useState(false);
  if (archived) return null;
  return (
    <article
      dir="auto"
      className="my-2 space-y-3 rounded-2xl p-4 text-sm"
      style={{ background: darkTokens.surfaceAmoled, color: darkTokens.foreground }}
    >
      <header className="flex items-start justify-between gap-3">
        <h3 className="font-semibold">{data.title}</h3>
        <span className="shrink-0 rounded-full bg-white/10 px-2 py-1 text-xs">
          {data.importance}
        </span>
      </header>
      <p className="text-xs opacity-70">{data.source}</p>
      <p className="whitespace-pre-wrap">{data.summary}</p>
      {data.reply ? (
        <p className="rounded-xl p-3 text-sm" style={{ background: darkTokens.surfaceElevated }}>
          {data.reply}
        </p>
      ) : null}
      {data.deliveryRule ? <p className="text-xs opacity-70">{data.deliveryRule}</p> : null}
      {onReview || onSchedule || onArchive ? (
        <div className="flex flex-wrap gap-2">
          {onReview ? (
            <Button size="sm" onClick={onReview}>
              فتح Hermes لمراجعة الرد
            </Button>
          ) : null}
          {onSchedule ? (
            <Button size="sm" variant="secondary" onClick={onSchedule}>
              <span>تحويل إلى موعد في Polaris</span>
            </Button>
          ) : null}
          {onArchive ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => {
                await onArchive?.();
                setArchived(true);
              }}
            >
              <span>أرشفة</span>
            </Button>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

export function AtlasCard({
  data,
  onFavorite,
  onReminder,
}: {
  data: AtlasCardData;
  onFavorite?: () => void;
  onReminder?: () => void;
}) {
  const [saved, setSaved] = useState(
    () =>
      typeof window !== "undefined" &&
      window.localStorage.getItem(`parallax.favorite.${data.title}`) === "1",
  );
  return (
    <article
      dir="auto"
      className="my-2 space-y-3 rounded-2xl p-4 text-sm"
      style={{ background: darkTokens.surfaceAmoled, color: darkTokens.foreground }}
    >
      <div>
        <h3 className="font-semibold">{data.title}</h3>
        <p className="mt-1 text-xs opacity-70">{data.organization}</p>
      </div>
      <dl className="grid grid-cols-2 gap-2 text-xs">
        <div>
          <dt className="opacity-65">الموعد النهائي</dt>
          <dd>
            <span>{data.deadline ?? "غير محدد"}</span>
          </dd>
        </div>
        <div>
          <dt className="opacity-65">التخصص / المسار</dt>
          <dd>
            <span>{data.track}</span>
          </dd>
        </div>
        <div>
          <dt className="opacity-65">نسبة الملاءمة</dt>
          <dd>
            <span>{`${data.fit}٪`}</span>
          </dd>
        </div>
      </dl>
      {data.summary ? <p>{data.summary}</p> : null}
      {onFavorite || onReminder ? (
        <div className="flex flex-wrap gap-2">
          {onFavorite ? (
            <Button
              size="sm"
              disabled={saved}
              onClick={() => {
                onFavorite?.();
                setSaved(true);
              }}
            >
              {saved ? "تم الحفظ" : "حفظ في المفضلة"}
            </Button>
          ) : null}
          {onReminder ? (
            <Button size="sm" variant="secondary" onClick={onReminder}>
              <span>إضافة كتذكير في التقويم</span>
            </Button>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
