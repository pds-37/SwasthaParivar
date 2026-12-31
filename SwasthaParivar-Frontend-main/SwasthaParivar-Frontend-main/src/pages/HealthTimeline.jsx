import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useFamilyStore } from "../store/family-store";
import api from "../lib/api";
import "./HealthTimeline.css";

export default function HealthTimeline() {
  const { members = [], selfMember } = useFamilyStore();
  const profiles = [...new Map([selfMember, ...members].filter(Boolean).map(m => [m._id, m])).values()];
  const [memberId, setMemberId] = useState("");
  const selected = memberId || selfMember?._id || profiles[0]?._id || "";
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ type: "event", title: "", date: "", details: "" });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    setData(null);
    setError("");
    if (selected) api.get("/reports/timeline/" + selected + "?page=" + page + "&limit=50", { suppressErrorToast: true })
      .then(result => { if (active) setData(result); })
      .catch(e => { if (active) setError(e.message || "Timeline unavailable."); });
    return () => { active = false; };
  }, [selected, page, revision]);

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.post("/reports/timeline/" + selected + "/events", {
        ...form, date: new Date(form.date + "T12:00:00Z").toISOString(),
      }, { suppressErrorToast: true });
      setAdding(false);
      setForm({ type: "event", title: "", date: "", details: "" });
      setPage(1);
      setRevision(v => v + 1);
    } catch (err) { setError(err.message || "Could not save event."); }
    finally { setBusy(false); }
  }

  async function remove(id) {
    if (!window.confirm("Delete this timeline event?")) return;
    try {
      await api.delete("/reports/timeline/" + selected + "/events/" + id, { suppressErrorToast: true });
      setPage(1);
      setRevision(v => v + 1);
    } catch (err) { setError(err.message || "Could not delete event."); }
  }

  return <main className="timeline-page">
    <Link to="/reports">Back to reports</Link>
    <h1>Personal health timeline</h1>
    <p>View readings, reports, confirmed lab results and recorded events together.</p>
    <label>Health profile
      <select value={selected} disabled={busy} onChange={e => {
        setMemberId(e.target.value); setPage(1); setAdding(false); setForm({ type: "event", title: "", date: "", details: "" });
      }}>
        {!profiles.length && <option value="">No profiles available</option>}
        {profiles.map(m => <option key={m._id} value={m._id}>{m.name}</option>)}
      </select>
    </label>
    <button disabled={!selected || busy} onClick={() => setAdding(v => !v)}>{adding ? "Cancel" : "Add medication or event"}</button>
    {adding && <form onSubmit={save}>
      <label>Type<select value={form.type} onChange={e => setForm({ ...form, type: e.target.value })}>
        <option value="event">Health event</option><option value="medication">Medication</option>
      </select></label>
      <label>Title<input required maxLength={120} value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} /></label>
      <label>Date<input type="date" required value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} /></label>
      <label>Details<textarea maxLength={500} value={form.details} onChange={e => setForm({ ...form, details: e.target.value })} /></label>
      <button disabled={busy}>{busy ? "Saving…" : "Save event"}</button>
    </form>}
    {error && <p role="alert">{error}</p>}
    {selected && !data && !error && <p>Loading timeline…</p>}
    {data && !data.items.length && <p>No entries yet.</p>}
    <ol className="timeline-list">{data?.items.map(item => <li key={item.id}>
      <small>{String(item.date).slice(0, 10)} · {item.type}{item.dateBasis === "uploaded" ? " · upload date" : ""}</small>
      <strong>{item.title}</strong><p>{item.details}</p>
      {item.source && <small>Source {item.source}</small>}
      {item.editable && <button onClick={() => remove(item.id)}>Delete event</button>}
    </li>)}</ol>
    {data && <div className="timeline-pagination">
      <button disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</button>
      <span>Page {page} of {Math.max(1, data.pages)}</span>
      <button disabled={page >= data.pages} onClick={() => setPage(p => p + 1)}>Next</button>
    </div>}
    <small>Shows up to 365 readings per vital, 100 reports and 200 recorded events.</small>
  </main>;
}
