import { useEffect, useMemo, useRef, useState } from "react";
import { Bell, Bluetooth, Network } from "lucide-react";
import api from "../../lib/api";
import notify from "../../lib/notify";
import { connectPulse } from "../../lib/heartSensor";
import { dailyPairs, pulseError, trainPulse } from "../../lib/pulseModel";
import { Button, Select } from "../ui";
import { useFamilyStore } from "../../store/family-store";
import { useFeatureFlags } from "../../hooks/useFeatureFlags";
import "./Monitoring.css";

const metricNames = { heartRate: "Heart rate", bloodPressure: "Blood pressure", weight: "Weight",
  sleep: "Sleep", bloodSugar: "Blood sugar" };
const quiet = { suppressErrorToast: true };

export function AlertStatus({ alert }) {
  if (!alert?.metrics?.length) return null;
  const outcomes = {
    none: "No caregiver was notified.",
    failed: "Notification failed.",
    cooldown: "A recent check-in is already active.",
    "in-app": "Check-in saved to the caregiver’s Health inbox.",
    "push-accepted": "Check-in saved and push accepted for delivery.",
  };
  return <div role="status" className="check-in">
    <strong>Review the latest reading</strong>
    <p>{alert.metrics.map((m) => metricNames[m]).join(", ")} triggered a measurement check. {outcomes[alert.delivery]}</p>
  </div>;
}

export function AlertInbox() {
  const { members } = useFamilyStore();
  const [items, setItems] = useState([]);
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      if (document.hidden) return;
      try {
        const rows = await api.get("/health/alerts/inbox", quiet);
        if (active) setItems(Array.isArray(rows) ? rows : []);
      } catch {
        if (active) setItems(null);
      }
    };
    refresh();
    const interval = setInterval(refresh, 30000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  if (!items) return <p role="status">Caregiver inbox unavailable. Retrying automatically.</p>;
  if (!items.length) return null;
  return <section className="check-in" aria-live="polite">
    <strong>Family check-ins · past 24 hours</strong>
    {items.map((item) => (
      <p key={item._id}>{members.find((m) => m._id === item.memberId)?.name || "Household member"}
        {" · "}{item.metrics.map((m) => metricNames[m]).join(", ")}
        {" · "}{new Date(item.sentAt).toLocaleString()}</p>
    ))}
  </section>;
}

function Device({ base, onSave }) {
  const { flags } = useFeatureFlags();
  const [status, setStatus] = useState("idle");
  const [pulse, setPulse] = useState(null);
  const [note, setNote] = useState("");
  const session = useRef(null);
  const supported = window.isSecureContext && navigator.bluetooth?.requestDevice;
  const disconnect = (message) => {
    session.current?.abort();
    session.current = null;
    setStatus("idle");
    setPulse(null);
    setNote(message);
  };
  useEffect(() => {
    const hidden = () => {
      if (document.hidden && session.current) disconnect("Sync stopped when the tab was hidden.");
    };
    document.addEventListener("visibilitychange", hidden);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      session.current?.abort();
    };
  }, []);
  const start = async () => {
    const controller = new AbortController();
    session.current = controller;
    const { signal } = controller;
    setNote("");
    setStatus("connecting");
    let nextSave = 0;
    let saving = false;
    try {
      await connectPulse(navigator.bluetooth, signal, async (heartRate) => {
        setPulse(heartRate);
        if (saving || Date.now() < nextSave) return;
        saving = true;
        try {
          const result = await api.post(base + "/pulse", { heartRate }, { ...quiet, signal });
          if (!signal.aborted) {
            nextSave = Date.now() + 60000;
            setNote("Last saved at " + new Date().toLocaleTimeString());
            onSave(result);
          }
        } catch {
          if (!signal.aborted) disconnect("Could not save the reading. Reconnect to retry.");
        } finally {
          saving = false;
        }
      }, () => disconnect("Device disconnected."));
      if (!signal.aborted) setStatus("live");
    } catch (error) {
      if (!signal.aborted) disconnect(error.name === "NotFoundError" ? "No monitor selected." : "Could not connect to this monitor.");
    }
  };
  return <section className="health-panel card monitor-panel">
    <h2 className="text-h4"><Bluetooth size={20} /> Live pulse</h2>
    <p>Connect your own Bluetooth heart rate monitor. This saves the first reading and then one per minute to your profile while this tab stays visible.</p>
    {pulse && <strong className="pulse-value">{pulse} bpm</strong>}
    {!supported ? <p>Web Bluetooth unavailable. Use a compatible browser over HTTPS or localhost.</p>
      : status === "idle" ?
        <Button size="sm" onClick={start} disabled={!flags.WEARABLE_SYNC}>Connect and save</Button>
        : <Button size="sm" variant="secondary" onClick={() => disconnect("Sync stopped.")}>
          {status === "connecting" ? "Cancel connection" : "Disconnect"}
        </Button>}
    <small role="status">{note || (status === "live" ? "Listening for readings…" : "")}</small>
  </section>;
}

function Caregiver({ base, owner }) {
  const { memberships } = useFamilyStore();
  const [current, setCurrent] = useState(null);
  const [choice, setChoice] = useState("");
  const [saving, setSaving] = useState(false);
  const contacts = memberships.filter((m) => m.userId !== owner && m.status === "active" && m.permissions?.canViewFamilyDetails);
  useEffect(() => {
    let active = true;
    api.get(base + "/caregiver", quiet).then(({ recipientId }) => {
      if (active) {
        setCurrent(recipientId);
        setChoice(recipientId);
      }
    }).catch(() => { if (active) setCurrent(undefined); });
    return () => { active = false; };
  }, [base]);
  const save = async () => {
    setSaving(true);
    try {
      const result = await api.put(base + "/caregiver", { recipientId: choice || null });
      setCurrent(result.recipientId);
      notify.success(choice ? "Caregiver check-ins enabled" : "Check-ins turned off");
    } catch (error) {
      notify.error(error.message);
    } finally {
      setSaving(false);
    }
  };
  return <section className="health-panel card monitor-panel">
    <h2 className="text-h4"><Bell size={20} /> Caregiver check-ins</h2>
    <p>Share the metric and time of unusual new readings with one household member, at most once every 30 minutes. Push delivery depends on their settings.</p>
    {current === undefined ? <p>Settings unavailable. Reload to retry.</p> :
      <Select label="Send check-ins to" disabled={current === null || saving} value={choice} onChange={(e) => setChoice(e.target.value)}>
        <option value="">Off</option>
        {current && !contacts.some((m) => m.userId === current) && <option value={current}>Previous household member</option>}
        {contacts.map((m) => <option key={m.userId} value={m.userId}>{m.user?.fullName || m.user?.email || m.role}</option>)}
      </Select>}
    {contacts.length === 0 && <p>Invite a household member to enable sharing.</p>}
    <Button size="sm" variant="secondary" disabled={current == null || choice === current} loading={saving} onClick={save}>
      Save preference
    </Button>
    <small>Only saved readings are checked. Delivery isn’t guaranteed. This does not contact emergency services.</small>
  </section>;
}

function Training({ base, member }) {
  const pairs = useMemo(() => dailyPairs(member.health?.heartRate), [member]);
  const [model, setModel] = useState(null);
  const [busy, setBusy] = useState(false);
  const [consent, setConsent] = useState(false);
  const submit = async (mode) => {
    setBusy(true);
    try {
      const url = base + "/federation";
      let result;
      if (mode === "contribute") {
        const local = trainPulse(pairs, model.weights);
        result = await api.post(url, { ...local, round: model.round, consent }, quiet);
      } else if (mode === "withdraw") result = await api.delete(url, quiet);
      else result = await api.get(url, quiet);
      setModel(result);
      setConsent(false);
    } catch (error) {
      notify.error(error.serverMessage || error.message);
    } finally {
      setBusy(false);
    }
  };
  const eligible = member.age >= 18 && !member.childSensitive && pairs.length >= 4;
  return <details className="health-panel card training-panel">
    <summary><Network size={20} /> Federated learning · optional research</summary>
    <div className="monitor-panel">
      <p>Train a next-day pulse model in this browser from saved daily averages. Each round combines updates from three accounts, weighted by the number of consecutive day pairs. This experiment has no effect on care.</p>
      <p>{pairs.length} day pairs available. Participation requires an adult profile and at least four pairs.</p>
      <Button size="sm" variant="secondary" loading={busy} onClick={() => submit("read")}>
        {model ? "Refresh round" : "View shared model"}
      </Button>
      {model && <>
        <strong>Round {model.round + 1} · {model.participants} of {model.quorum} contributions</strong>
        {model.round > 0 && pairs.length > 0 && <p>Shared model’s mean absolute error on this profile’s saved pairs is {pulseError(pairs, model.weights)} bpm. This is a retrospective comparison.</p>}
        {model.contributed ? <Button size="sm" variant="secondary" disabled={busy} onClick={() => submit("withdraw")}>Withdraw pending update</Button>
          : eligible && <>
            <label className="training-consent"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
              <span>I agree to share two model coefficients and the pair count for this round. The server can link this update to my account until aggregation. Updates may reveal information about readings. Once combined, they cannot be withdrawn.</span>
            </label>
            <Button size="sm" disabled={!consent || busy} onClick={() => submit("contribute")}>Train and contribute once</Button>
          </>}
      </>}
    </div>
  </details>;
}

export default function Monitoring({ member, onSave }) {
  const base = "/health/" + member._id;
  return <>
    <div className="monitor-grid">
      <Device base={base} onSave={onSave} />
      <Caregiver base={base} owner={member.linkedUserId} />
    </div>
    <Training base={base} member={member} />
  </>;
}
