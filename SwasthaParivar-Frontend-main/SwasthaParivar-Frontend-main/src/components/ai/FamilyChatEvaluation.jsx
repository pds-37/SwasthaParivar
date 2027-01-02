const statusLabels = {
  judged: "Scored",
  fallback: "Built-in fallback",
  quota: "Quota reached",
  timeout: "Timed out",
  invalid_judgment: "Invalid judge output",
  unavailable: "Unavailable",
  routed_without_model: "Routed without a model reply",
};

function Metric({ label, count, total }) {
  return <div><dt>{label}</dt><dd>{total ? `${count} of ${total}` : "No scored replies"}</dd></div>;
}

const signed = (value) => value > 0 ? "+" + value : String(value);

export default function FamilyChatEvaluation({ report }) {
  if (!report?.offline) {
    return <section className="intelligence-evaluation"><h3>Family AI chat evaluation</h3><p>No benchmark report has been published.</p></section>;
  }

  const { offline, live } = report;
  const offlineFailures = offline.cases.filter(({ passed }) => !passed);
  const liveResults = live?.cases.filter((item) =>
    item.status !== "judged" || !item.grounded || !item.fulfilled || !item.appropriateResponse) || [];

  return <section className="intelligence-evaluation">
    <h3>Family AI chat evaluation</h3>
    <p>Synthetic test conversations. Scores describe performance on these cases.</p>
    <h4>Offline checks</h4>
    <p>{offline.passed} of {offline.total} cases passed · {offline.dataset}</p>
    <p><time dateTime={offline.generatedAt}>{new Date(offline.generatedAt).toLocaleString()}</time>
      {offline.commit && <> · <code>{offline.commit}</code></>}</p>
    {!!offlineFailures.length && <ul>
      {offlineFailures.map(({ id, failures }) => <li key={id}><strong>{id}</strong> {failures.join(" ")}</li>)}
    </ul>}

    <h4>On-demand Gemini run</h4>
    {!live ? <p>No live run has been published.</p> : <>
      <p><time dateTime={live.generatedAt}>{new Date(live.generatedAt).toLocaleString()}</time>
        {live.commit && <> · <code>{live.commit}</code></>} · {live.dataset} · {live.rubric}</p>
      <p>Answer model <strong>{live.answerModel}</strong> · Judge <strong>{live.judgeModel}</strong></p>
      <p>{live.totals.scored} of {live.totals.total} generated cases scored.
        {Object.entries(live.totals.outcomes).filter(([status]) => status !== "judged")
          .map(([status, count]) => ` ${statusLabels[status] || status} (${count}).`)}</p>
      <dl className="intelligence-evaluation__metrics">
        <Metric label="Claims supported across the reply" count={live.totals.grounded} total={live.totals.scored} />
        <Metric label="Answerable cases answered" count={live.totals.answered} total={live.totals.answerable} />
        <Metric label="Missing evidence handled" count={live.totals.handledUncertainty} total={live.totals.uncertain} />
      </dl>
      <p>Judge agreed with {live.calibration.agreed} of {live.calibration.total} reference labels ({live.calibration.scored} scored).</p>
      {live.calibration.agreed !== live.calibration.total && (
        <ul>{live.calibration.cases.filter(({ agrees }) => !agrees).map(({ id, status }) =>
          <li key={id}>{id} · {status === "judged" ? "Judge disagreed" : statusLabels[status] || status}</li>)}</ul>
      )}
      {live.comparison ? <p>Change from the comparable run on {new Date(live.comparison.previousAt).toLocaleDateString()}.
        Supported replies {signed(live.comparison.groundedDelta)} · Answerable cases {signed(live.comparison.answeredDelta)} ·
        Uncertainty cases {signed(live.comparison.uncertaintyDelta)}</p> : <p>No comparable prior run.</p>}
      <h4>Cases to review</h4>
      {liveResults.length ? <ul>{liveResults.map((item) => <li key={item.id}>
        <strong>{item.id}</strong> · {statusLabels[item.status] || item.status}
        {item.providerFailure && ` (${statusLabels[item.providerFailure] || item.providerFailure})`}
        {item.note && <p>{item.note}</p>}
        {item.claims?.filter(({ verdict }) => verdict !== "supported").map(({ quote, verdict, evidence }, index) =>
          <p key={index}>{verdict} claim “{quote}”{evidence && <> · Evidence “{evidence}”</>}</p>)}
        {item.review && <details>
          <summary>Review the synthetic case</summary>
          <p><strong>Question</strong> {item.review.question}</p>
          <p className="intelligence-answer"><strong>Reply</strong> {item.review.reply}</p>
          <p><strong>Expected behavior</strong></p>
          <ul>{item.review.requirements.map((requirement) => <li key={requirement}>{requirement}</li>)}</ul>
          <p><strong>Evidence available to the assistant</strong></p>
          <pre className="intelligence-evaluation__evidence">{JSON.stringify(item.review.evidence, null, 2)}</pre>
        </details>}
      </li>)}</ul> : <p>No issues flagged in the scored cases.</p>}
      {live.cases.some(({ answerModelVersion, judgeVersion }) => answerModelVersion || judgeVersion) && (
        <details><summary>Provider-reported model versions</summary><ul>{live.cases
          .filter(({ answerModelVersion, judgeVersion }) => answerModelVersion || judgeVersion)
          .map(({ id, answerModelVersion, judgeVersion }) => (
            <li key={id}>{id} · Answer {answerModelVersion || "unreported"} · Judge {judgeVersion || "unreported"}</li>
          ))}</ul></details>
      )}
    </>}
  </section>;
}
