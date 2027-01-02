function safeReferenceUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

export default function ChatEvidence({ triage }) {
  if (!triage?.evidenceStatus) return null;

  return (
    <details className="ai-chat-evidence">
      <summary>{triage.evidenceStatus === "references" ? "Evidence and context" : "Evidence is limited"}</summary>
      <p>{triage.evidenceProfile
        ? `Saved profile checked for this reply: ${triage.evidenceProfile}.`
        : "This reply used general context."}</p>
      {triage.evidenceProfile && triage.contextSignals?.length ? (
        <ul>{triage.contextSignals.map((signal, index) => <li key={index}>{signal}</li>)}</ul>
      ) : null}
      {triage.evidenceStatus === "unavailable" ? (
        <p>No matching reference was attached to this reply.</p>
      ) : (
        <>
          <p>These references matched your question. Each link opens the original guidance.</p>
          {(triage.sourceReferences || []).map((reference, index) => {
            const url = safeReferenceUrl(reference.url);
            return (
              <div className="ai-chat-evidence__source" key={`${reference.title}-${index}`}>
                {url ? (
                  <a href={url} target="_blank" rel="noopener noreferrer">{reference.title}</a>
                ) : <strong>{reference.title}</strong>}
                {reference.source ? <small>{reference.source}</small> : null}
                {reference.summary ? <p>{reference.summary}</p> : null}
              </div>
            );
          })}
        </>
      )}
    </details>
  );
}
