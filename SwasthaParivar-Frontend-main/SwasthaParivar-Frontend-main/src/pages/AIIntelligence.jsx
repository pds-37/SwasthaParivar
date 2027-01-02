import React, { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "../components/auth-context";
import FamilyChatEvaluation from "../components/ai/FamilyChatEvaluation";
import { useFamilyStore } from "../store/family-store";
import api from "../lib/api";
import "./AIIntelligence.css";

export default function AIIntelligence() {
  const { user } = useAuth();
  const { members = [], selfMember } = useFamilyStore();
  const [params] = useSearchParams();
  const profiles = [...new Map([selfMember, ...members].filter(Boolean).map(m => [m._id, m])).values()];
  const [memberId, setMemberId] = useState("");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState(null);
  const [evaluation, setEvaluation] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState("records");
  const admin = [user?.role, ...(user?.secondaryRoles || [])].includes("national_admin");
  const requested = params.get("member");
  const selected = memberId || (profiles.some(m => m._id === requested) ? requested : "") || selfMember?._id || profiles[0]?._id || "";

  useEffect(() => {
    if (tab !== "evaluation" || !admin) return;
    let active = true;
    setError("");
    api.get("/ai/intelligence/evaluation").then(data => {
      if (active) setEvaluation(data);
    }).catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [tab, admin]);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setAnswer(null);
    try {
      setAnswer(await api.post("/ai/intelligence/records", { memberId: selected, question: question.trim() }));
    } catch (e) {
      setError(e.message || "Unable to search records.");
    } finally {
      setBusy(false);
    }
  }

  function changeTab(next) {
    setError("");
    setTab(next);
  }

  return <main className="intelligence-page">
    <header>
      <Link to="/ai-chat">Back to AI chat</Link>
      <h1>Health record intelligence</h1>
      <p>Explore your saved records with supporting sources.</p>
    </header>
    <nav aria-label="Intelligence views">
      <button type="button" aria-pressed={tab === "records"} onClick={() => changeTab("records")}>Record assistant</button>
      {admin && <button type="button" aria-pressed={tab === "evaluation"} onClick={() => changeTab("evaluation")}>Evaluation dashboard</button>}
    </nav>
    {error && <p role="alert">{error}</p>}
    {tab === "records" && <section className="intelligence-card">
      <p>With AI processing consent, selected record excerpts are sent to the configured AI provider. Answers may contain errors. Check the sources with your clinician.</p>
      <form onSubmit={submit}>
        <label>Health profile
          <select value={selected} disabled={busy} onChange={e => { setMemberId(e.target.value); setAnswer(null); setError(""); }}>
            {!profiles.length && <option value="">No profiles available</option>}
            {profiles.map(m => <option key={m._id} value={m._id}>{m.name || "Health profile"}</option>)}
          </select>
        </label>
        <label>Question about saved records
          <textarea value={question} disabled={busy} onChange={e => setQuestion(e.target.value)} maxLength={500}
            placeholder="What were my recent blood pressure readings?" required minLength={3} />
        </label>
        <button disabled={busy || !selected || question.trim().length < 3}>{busy ? "Searching…" : "Ask records"}</button>
      </form>
      {answer && <article aria-live="polite">
        <h2>Answer</h2><p className="intelligence-answer">{answer.answer}</p>
        {!!answer.citations?.length && <><h3>Supporting records</h3><ul>
          {answer.citations.map(s => <li key={s.id}><strong>{s.id} · {new Date(s.date).toLocaleDateString()}</strong><p>{s.text}</p></li>)}
        </ul></>}
      </article>}
    </section>}
    {tab === "evaluation" && admin && <section className="intelligence-card">
      <h2>Evaluation dashboard</h2>
      {!evaluation && !error && <p>Loading evaluation…</p>}
      {evaluation && <>
        <FamilyChatEvaluation report={evaluation.familyChat} />
        <p>Dataset {evaluation.report.dataset} · {new Date(evaluation.report.generatedAt).toLocaleString()}</p>
        <h3>Retrieval</h3>
        <p>Version {evaluation.report.retrieval.version}</p>
        <p>{evaluation.report.retrieval.cases} synthetic questions · Recall@5 {evaluation.report.retrieval.recallAt5}</p>
        <p>Retrieval latency p50 {evaluation.report.retrieval.latencyP50Ms} ms · p95 {evaluation.report.retrieval.latencyP95Ms} ms</p>
        <h3>Trend detection</h3>
        <p>Version {evaluation.report.trends.version}</p>
        <p>{evaluation.report.trends.cases} synthetic series</p>
        <table><thead><tr><th>Method</th><th>Precision</th><th>Recall</th><th>False positive rate</th></tr></thead>
          <tbody>{[["Rolling MAD", evaluation.report.trends.rollingMad], ["Isolation Forest", evaluation.report.trends.isolationForest]].map(([name, m]) =>
            <tr key={name}><td>{name}</td><td>{m.precision ?? "—"}</td><td>{m.recall ?? "—"}</td><td>{m.falsePositiveRate ?? "—"}</td></tr>)}</tbody>
        </table>
        <p>{evaluation.report.limitations}</p>
        <h3>Citation checks</h3>
        {evaluation.report.citationContract
          ? <p>{evaluation.report.citationContract.passed} of {evaluation.report.citationContract.cases} synthetic citation validation checks passed. This does not measure answer correctness.</p>
          : <p>Citation checks have not been run.</p>}
        {evaluation.report.numericGrounding && <p>{evaluation.report.numericGrounding.acceptedUnsupported} of {evaluation.report.numericGrounding.unsupportedCases} unsupported numeric examples passed validation. This check does not establish factual accuracy.</p>}
        {evaluation.report.dataQuality && <>
          <h3>Data quality checks</h3>
          <p>Empty history {evaluation.report.dataQuality.emptyHistoryStatus} · Duplicate rows retained {evaluation.report.dataQuality.duplicateRowsRetained} · Invalid rows retained {evaluation.report.dataQuality.invalidRowsRetained}</p>
        </>}
        <h3>Recent service activity</h3>
        <p>{evaluation.runtime.sampleCount} sampled requests in {evaluation.runtime.windowDays} days, up to {evaluation.runtime.sampleLimit}.</p>
        <p>p50 {evaluation.runtime.p50Ms ?? "—"} ms · p95 {evaluation.runtime.p95Ms ?? "—"} ms</p>
        <p>Generation models {evaluation.runtime.generationModels?.join(", ") || "No completed generations sampled"}</p>
        <p>{Object.entries(evaluation.runtime.outcomes).map(([k, v]) => k + " " + v).join(" · ") || "No activity yet"}</p>
      </>}
    </section>}
  </main>;
}
