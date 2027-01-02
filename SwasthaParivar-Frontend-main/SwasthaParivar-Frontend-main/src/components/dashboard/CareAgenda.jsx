import { useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarClock, Check, Undo2 } from "lucide-react";

import { careItemKey } from "../../hooks/useCareAgenda";
import { Button } from "../ui";

const EARLIER_PREVIEW = 3;

function AgendaList({ items, earlier = false, timeZone, saving, onToggle }) {
  const formatter = new Intl.DateTimeFormat(undefined, {
    timeZone, hour: "numeric", minute: "2-digit",
    ...(earlier ? { month: "short", day: "numeric", year: "numeric" } : {}),
  });

  return <ul className="care-agenda__list">
    {items.map((item) => {
      const key = careItemKey(item);
      const done = Boolean(item.completedAt);
      const busy = saving.has(key);
      const time = formatter.format(new Date(item.scheduledAt));

      return <li key={key} className="care-agenda__row">
        <div>
          <strong>{item.title}</strong>
          <p>{item.memberName} <span aria-hidden="true">·</span> <time dateTime={item.scheduledAt}>{time}</time></p>
          {done && <span className="care-agenda__done"><Check size={14} aria-hidden="true" /> Done</span>}
          {earlier && !done && <p>Not marked done</p>}
        </div>
        <Button size="sm" variant={done ? "secondary" : "primary"} disabled={busy}
          leftIcon={done ? <Undo2 size={16} /> : <Check size={16} />}
          aria-label={`${done ? "Undo completion of" : "Mark done"} ${item.title} for ${item.memberName}, ${time}`}
          onClick={() => onToggle(item, earlier)}>
          {busy ? "Saving…" : done ? "Undo" : "Mark done"}
        </Button>
      </li>;
    })}
  </ul>;
}

export default function CareAgenda({ agenda, scopeLabel, setupAction }) {
  const titleId = useId();
  const earlierId = useId();
  const inFlight = useRef(new Set());
  const [saving, setSaving] = useState(new Set());
  const [expanded, setExpanded] = useState(false);
  const [recentlyCompleted, setRecentlyCompleted] = useState({});
  const [actionError, setActionError] = useState("");
  const [feedback, setFeedback] = useState("");
  const earlier = Object.values(Object.fromEntries(
    [...Object.values(recentlyCompleted), ...agenda.earlier].map((item) => [careItemKey(item), item])
  )).sort((a, b) => Date.parse(b.scheduledAt) - Date.parse(a.scheduledAt));

  async function toggle(item, inEarlierList) {
    const key = careItemKey(item);
    if (inFlight.current.has(key)) return;
    inFlight.current.add(key);
    setSaving(new Set(inFlight.current));
    setActionError("");
    setFeedback("");

    try {
      const updated = await agenda.setCompleted(item, !item.completedAt, inEarlierList);
      // A past item normally leaves the unfinished list when saved. Keep it within reach for Undo.
      if (inEarlierList) {
        setRecentlyCompleted((previous) => {
          if (updated.completedAt) return { ...previous, [key]: updated };
          const next = { ...previous };
          delete next[key];
          return next;
        });
      }
      setFeedback(updated.completedAt ? `${item.title} marked done.` : `${item.title} reopened.`);
    } catch (error) {
      setActionError(error.status === 409 || error.status === 404
        ? "This reminder changed. Its latest status is being loaded."
        : "Couldn’t save the reminder status. Try again.");
      if (error.status === 409 || error.status === 404) {
        setRecentlyCompleted((previous) => {
          const next = { ...previous };
          delete next[key];
          return next;
        });
        void agenda.refresh();
      }
    } finally {
      inFlight.current.delete(key);
      setSaving(new Set(inFlight.current));
    }
  }

  return <section className="care-agenda card" aria-labelledby={titleId}>
    <div className="care-agenda__header">
      <div>
        <h2 id={titleId} className="text-h4"><CalendarClock size={19} aria-hidden="true" /> Today&apos;s care</h2>
        <p>{scopeLabel}</p>
      </div>
      <Link className="care-agenda__manage" to="/reminders">Manage reminders</Link>
    </div>

    {agenda.loading && <p role="status">Loading reminders…</p>}
    {agenda.error && <div className="care-agenda__feedback" role="alert">
      <span>Couldn’t load your latest reminders.</span>
      <Button size="sm" variant="secondary" onClick={() => void agenda.refresh()}>Try again</Button>
    </div>}
    {!agenda.loading && !agenda.error && agenda.today.length === 0 && (
      <p>No reminders scheduled for today.</p>
    )}
    {agenda.today.length > 0 && (
      <AgendaList items={agenda.today} timeZone={agenda.timeZone} saving={saving} onToggle={toggle} />
    )}

    {earlier.length > 0 && <section className="care-agenda__earlier" aria-labelledby={earlierId}>
      <h3 id={earlierId}>Earlier unfinished reminders</h3>
      <AgendaList items={expanded ? earlier : earlier.slice(0, EARLIER_PREVIEW)} earlier timeZone={agenda.timeZone}
        saving={saving} onToggle={toggle} />
      {earlier.length > EARLIER_PREVIEW && <Button size="sm" variant="ghost"
        aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {expanded ? "Show fewer" : `Show ${earlier.length - EARLIER_PREVIEW} more`}
      </Button>}
    </section>}

    {setupAction && !agenda.loading && agenda.today.length === 0 && setupAction}
    {actionError && <p role="alert" className="care-agenda__action-error">{actionError}</p>}
    <div role="status" className="care-agenda__announcement">{feedback}</div>
  </section>;
}
