// biome-ignore-all lint/correctness/noReactNativeRawText: DOM renderer.
import { writeClipboard } from "@rakazo/ui-web";
import type { ReactNode } from "react";
import {
  createContext,
  Fragment,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { Action, Intent } from "./contract";
import { actions, allowed, columns, mapDestination, parseCard, rideStages } from "./contract";

import { defaultCopy } from "./copy";
import type { CardSession } from "./session";
import { needsConfirmation, routeFor } from "./session";
import "./card.css";

export type { CardCopy } from "./copy";
export {
  type CardSession,
  type Command,
  createCardSession,
  type Snapshot,
  type Transport,
} from "./session";
export const CardLabels = createContext(defaultCopy);
// A fence is untrusted display data. Only a host-bound session supplies capabilities.
export const MessageCards = createContext<{
  messageId: string;
  resolve?: (messageId: string, id: string) => CardSession | undefined;
  dev?: boolean;
  locale: string;
} | null>(null);
function CardFallback({ text, dev }: { text?: string; dev?: boolean }) {
  const l = useContext(CardLabels);
  return (
    <aside dir="auto" className="px-card">
      {text ?? l.fallback}
      {dev && (
        <details>
          <summary>{l.details}</summary>
          <code>invalid-card/v1</code>
        </details>
      )}
    </aside>
  );
}
export function InteractiveCard({
  input,
  session,
  locale = "en",
  dev = false,
}: {
  input: unknown;
  session?: CardSession;
  locale?: string;
  dev?: boolean;
}) {
  const host = useContext(MessageCards);
  const { card, fallback } = parseCard(input);
  if (!card) return <CardFallback text={fallback} dev={dev || host?.dev} />;
  const bound = session ?? host?.resolve?.(host.messageId, card.cardId);
  if (
    bound &&
    (bound.get().card.cardId !== card.cardId ||
      bound.get().card.cardType !== card.cardType ||
      bound.get().card.auditRef !== card.auditRef)
  )
    return <CardFallback text={card.fallbackText} dev={dev || host?.dev} />;
  const props = { locale: host?.locale ?? locale };
  return bound ? (
    <Connected session={bound} {...props} />
  ) : (
    <Body
      key={`${card.cardId}:${card.cardVersion}`}
      state={{ card, routes: {}, phase: "ready" }}
      {...props}
    />
  );
}
type State = ReturnType<CardSession["get"]>;
function Connected({ session, locale }: { session: CardSession; locale: string }) {
  const state = useSyncExternalStore(session.subscribe, session.get, session.get);
  useEffect(() => {
    const sync = () => void session.reconcile();
    window.addEventListener("online", sync);
    window.addEventListener("focus", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("focus", sync);
    };
  }, [session]);
  return (
    <Body
      key={`${state.card.cardId}:${state.card.cardVersion}`}
      session={session}
      state={state}
      locale={locale}
    />
  );
}
function Preview({ blob, label }: { blob: Blob; label: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    if (!["image/png", "image/jpeg", "image/webp"].includes(blob.type) || blob.size > 5_000_000)
      return;
    const url = URL.createObjectURL(blob);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [blob]);
  return src ? <img src={src} alt={label} width={320} /> : null;
}
function Body({ state, session, locale }: { state: State; session?: CardSession; locale: string }) {
  const l = useContext(CardLabels);
  const { card: c, phase } = state;
  const [now, setNow] = useState(Date.now);
  const [pending, setPending] = useState<Intent & { route: "app" | "sa" }>();
  const [selected, setSelected] = useState(c.cardType === "selection" ? (c.selected ?? []) : []);
  const [scope, setScope] = useState(c.cardType === "approval" ? c.scope : "");
  const [reason, setReason] = useState("");
  const [column, setColumn] = useState<string>(c.cardType === "task_handoff" ? c.column : "todo");
  const [copy, setCopy] = useState<"copy" | "copied" | "copyFailed">("copy");
  const group = useId();
  const confirmation = useRef<HTMLFormElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (pending)
      confirmation.current
        ?.querySelector<HTMLElement>("input, button")
        ?.focus({ preventScroll: true });
  }, [pending]);
  function dismiss() {
    setPending(undefined);
    queueMicrotask(() => trigger.current?.focus({ preventScroll: true }));
  }
  const remaining = Math.max(0, Math.ceil((Date.parse(c.expiresAt) - now) / 1000));
  const busy = phase === "submitting" || phase === "reconciling";
  const problem = phase === "stale" || phase === "failed" || phase === "conflict";
  const expired = !remaining || ("status" in c && c.status === "expired");
  useEffect(() => {
    if (pending && routeFor(state, pending.action) !== pending.route) setPending(undefined);
  }, [pending, state]);
  const disabled = !session || busy || problem || expired;
  useEffect(() => {
    if (
      !remaining ||
      ("status" in c &&
        [
          "approved",
          "confirmed",
          "completed",
          "released",
          "cancelled",
          "rejected",
          "expired",
        ].includes(c.status))
    )
      return;
    const timer = setTimeout(
      () => setNow(Date.now()),
      remaining > 60 && c.cardType !== "approval" ? Math.min(remaining * 1000, 60000) : 1000,
    );
    return () => clearTimeout(timer);
  }, [remaining, c, now]);
  const dir = /^(ar|he|fa|ur)\b/i.test(locale) ? "rtl" : "ltr";
  function button(action: Action, value?: Intent["value"]) {
    const route = routeFor(state, action);
    const intent = { action, value };
    const gated = !route || disabled || !allowed(c, intent);
    return (
      <button
        type="button"
        disabled={gated || !!pending}
        onClick={(event) => {
          trigger.current = event.currentTarget;
          if (needsConfirmation(c, action) || action === "reject" || action === "edit") {
            if (route) setPending({ ...intent, route });
          } else void session?.send(c, intent);
        }}
      >
        {l[action]} {session && <small>{route ? l[route] : l.unavailable}</small>}
      </button>
    );
  }
  const controls = (...items: ReactNode[]) => (
    <div className="px-actions">
      {items.map((item, i) => (
        <Fragment key={i}>{item}</Fragment>
      ))}
    </div>
  );
  const status = "status" in c ? c.status : undefined;
  const active =
    c.cardType === "location" ||
    status === "pending" ||
    status === "locked" ||
    (c.cardType === "ride" && !["completed", "cancelled", "expired"].includes(c.status));
  const stamp = (date: string) =>
    new Date(date).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" });
  const routes = new Set(actions.map((a) => routeFor(state, a)).filter((r) => r !== undefined));
  return (
    <article className="px-card" dir={dir} aria-busy={busy} aria-labelledby={group}>
      <header>
        <span>{l[c.actorRole === "calendar" ? "calendarRole" : c.actorRole]}</span>
        <span>{l[c.riskLevel]}</span>
        {!session ? (
          <span>
            {l.unverified}{" "}
            <small>
              {l.readonly} {l.unknownRoute}
            </small>
          </span>
        ) : routes.size ? (
          [...routes].map((r) => <span key={r}>{l[r]}</span>)
        ) : (
          <span>{l.readonly}</span>
        )}
        {status && <strong>{l[status]}</strong>}
      </header>
      <strong id={group} dir="auto">
        {c.title}
      </strong>
      {c.sources?.length ? (
        <header>
          {c.sources.map((s, i) => (
            <span key={i}>
              {l.source} <bdi>{s}</bdi>
            </span>
          ))}
        </header>
      ) : null}
      {c.cardType === "approval" && (
        <>
          <div>
            {l[c.operation]} <bdi>{c.impact}</bdi>
          </div>
          {c.before && (
            <div>
              {l.before}{" "}
              <del>
                <bdi>{c.before}</bdi>
              </del>
            </div>
          )}
          <div>
            {l.after} <bdi>{c.after}</bdi>
          </div>
          <label>
            {l.scope}
            <input
              maxLength={500}
              disabled={disabled || !active || !routeFor(state, "edit") || !!pending}
              value={scope}
              onChange={(e) => setScope(e.target.value)}
            />
          </label>
          {active &&
            controls(
              scope === c.scope ? button("approve") : null,
              button("edit", scope),
              button("reject"),
            )}
        </>
      )}
      {c.cardType === "selection" && (
        <>
          <fieldset disabled={disabled || !active || !routeFor(state, "confirm") || !!pending}>
            <legend>
              {l.limit} {c.maxSelect}
            </legend>
            {c.options.map((o) => (
              <label key={o.id} className="px-option">
                <input
                  name={group}
                  type={c.mode === "single" ? "radio" : "checkbox"}
                  checked={selected.includes(o.id)}
                  disabled={
                    c.mode === "multi" && !selected.includes(o.id) && selected.length >= c.maxSelect
                  }
                  onChange={(e) =>
                    setSelected(
                      c.mode === "single"
                        ? [o.id]
                        : e.target.checked
                          ? [...selected, o.id]
                          : selected.filter((id) => id !== o.id),
                    )
                  }
                />
                <span>
                  <bdi>{o.label}</bdi>
                  <small>{[o.detail, ...(o.tags ?? [])].filter(Boolean).join(" — ")}</small>
                </span>
              </label>
            ))}
          </fieldset>
          {active && controls(button("confirm", selected), c.delegate && button("delegate"))}
        </>
      )}
      {c.cardType === "location" && (
        <>
          <bdi>{c.address}</bdi>
          <small dir="ltr">
            {c.latitude}, {c.longitude}
          </small>
          <div>{[c.hours, c.crowd].filter(Boolean).join(" — ")}</div>
          {controls(
            button("map", mapDestination(c)),
            <button
              type="button"
              disabled={busy}
              onClick={async () =>
                setCopy((await writeClipboard(c.address)) ? "copied" : "copyFailed")
              }
            >
              {l[copy]} <small>{l.local}</small>
            </button>,
            button("task"),
            button("calendar"),
          )}
        </>
      )}
      {c.cardType === "ride" && (
        <>
          <div>
            {l.pickup} <bdi>{c.pickup}</bdi>
          </div>
          <div>
            {l.dropoff} <bdi>{c.dropoff}</bdi>
          </div>
          <div>
            {l.fare} <bdi>{c.fare}</bdi>
          </div>
          <div>
            {l.eta} <bdi>{c.eta}</bdi>
          </div>
          <ol className="px-timeline">
            {rideStages
              .filter((s, i) => i < 7 || s === c.status)
              .map((s) => (
                <li key={s} aria-current={s === c.status ? "step" : undefined}>
                  {l[s]}
                </li>
              ))}
          </ol>
          {(c.driver || c.vehicle) && (
            <bdi>{[c.driver, c.vehicle].filter(Boolean).join(" — ")}</bdi>
          )}
          {c.receipt && (
            <div>
              {l.receipt} <bdi>{c.receipt}</bdi>
            </div>
          )}
          {active &&
            controls(
              c.status === "draft" && button("request"),
              c.status === "awaiting_approval" && button("approve"),
              allowed(c, { action: "cancel" }) && button("cancel"),
            )}
        </>
      )}
      {c.cardType === "task_handoff" && (
        <>
          <bdi>{c.summary}</bdi>
          <label>
            {l.column}
            <select
              disabled={disabled || !active || !routeFor(state, "task") || !!pending}
              value={column}
              onChange={(e) => setColumn(e.target.value)}
            >
              {columns.map((col) => (
                <option key={col} value={col}>
                  {l[col]}
                </option>
              ))}
            </select>
          </label>
          {active && controls(button("task", column))}
        </>
      )}
      {c.cardType === "browser_session" && (
        <>
          <div>
            <bdi dir="ltr">{c.domain}</bdi> <bdi>{c.tab}</bdi>
          </div>
          <div>
            {l.owner} <bdi>{c.leaseOwner}</bdi>
          </div>
          {active && !expired && state.preview && session && (
            <Preview blob={state.preview} label={l.preview} />
          )}
          {active && controls(button("release"), button("handoff"))}
        </>
      )}
      {c.cardType === "conflict" && (
        <>
          <div className="px-pair">
            {c.events.map((event, i) => (
              <div key={i}>
                <bdi>{event.label}</bdi>
                <small>
                  <bdi>
                    {stamp(event.start)} – {stamp(event.end)}
                  </bdi>
                </small>
                {active && button(i ? "second" : "first")}
              </div>
            ))}
          </div>
          {active && controls(button("task"))}
        </>
      )}
      {active && !expired && (
        <small>
          {l.expires}{" "}
          {c.cardType === "approval" || remaining <= 60 ? (
            <bdi dir="ltr">
              {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")}
            </bdi>
          ) : (
            <bdi>{stamp(c.expiresAt)}</bdi>
          )}
        </small>
      )}
      {pending && !disabled && routeFor(state, pending.action) === pending.route && (
        <form
          ref={confirmation}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              dismiss();
            }
          }}
          onSubmit={(e) => {
            e.preventDefault();
            setPending(undefined);
            void session?.send(
              c,
              pending.action === "reject" ? { ...pending, value: reason } : pending,
              true,
            );
          }}
        >
          <strong>
            {l[pending.action]} {l[routeFor(state, pending.action) ?? "unavailable"]}
          </strong>
          {pending.action === "reject" && (
            <label>
              {l.reason}
              <input maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>
          )}
          <div className="px-actions">
            <button type="button" onClick={dismiss}>
              {l.back}
            </button>
            <button type="submit">{l.final}</button>
          </div>
        </form>
      )}
      <div role="status">
        {expired && status !== "expired" && active
          ? l.expired
          : phase !== "ready"
            ? l[phase]
            : null}
      </div>
      {session && (problem || active) && (
        <button
          type="button"
          disabled={busy || (!!pending && !problem && !expired)}
          onClick={() => void session.reconcile()}
        >
          {problem ? l.retry : l.refresh}
        </button>
      )}
      <small>
        {l.audit} <bdi>{c.auditRef}</bdi>
      </small>
    </article>
  );
}

export function useBotFence(language: string, code: string, closed: boolean, codeBlock: ReactNode) {
  const host = useContext(MessageCards);
  const labels = useContext(CardLabels);
  if (host && language === "parallax-card")
    return closed ? (
      <InteractiveCard input={code} />
    ) : (
      <span aria-busy="true">{labels.reconciling}</span>
    );
  if (host && /^(json|jsonl|log|logs|tool|tool_result|stacktrace)$/i.test(language))
    return (
      <details className="px-tools">
        <summary>{labels.details}</summary>
        {codeBlock}
      </details>
    );
  return null;
}
