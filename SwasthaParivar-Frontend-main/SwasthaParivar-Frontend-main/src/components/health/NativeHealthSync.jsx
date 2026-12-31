import React, { useCallback, useEffect, useRef, useState } from "react";
import api from "../../lib/api";
import notify from "../../lib/notify";
import { getNativeHealthProvider, isNativeHealthAvailable, requestNativeHealthPermissions,
  revokeNativeHealthAccess, syncNativeHealthData } from "../../lib/healthDataSync";

export default function NativeHealthSync({ member, onSaved }) {
  const [connection, setConnection] = useState(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const attempted = useRef(false);
  const saved = useRef(onSaved);
  saved.current = onSaved;
  const id = member._id;

  const sync = useCallback(async (quiet = false) => {
    if (lock.current || !isNativeHealthAvailable()) return;
    lock.current = true;
    setBusy(true);
    try {
      const { provider, readings } = await syncNativeHealthData();
      const result = await api.post("/health/" + id + "/import", { provider, readings }, { suppressErrorToast: quiet });
      saved.current(result);
      setConnection({ provider, status: "connected", lastSyncedAt: result.lastSyncedAt });
      if (!quiet) notify.success("Health readings synced");
    } catch (e) {
      if (!quiet) notify.error(e.message || "Health sync failed");
      setConnection(c => c ? { ...c, status: "error" } : c);
    } finally { lock.current = false; setBusy(false); }
  }, [id]);

  useEffect(() => {
    let active = true;
    api.get("/health/" + id + "/connection", { suppressErrorToast: true })
      .then(c => {
        if (!active) return;
        setConnection(c);
        if (c?.status === "connected" && isNativeHealthAvailable() && !attempted.current &&
            Date.now() - Date.parse(c.lastSyncedAt || "1970-01-01") > 6 * 3600000) {
          attempted.current = true;
          sync(true);
        }
      }).catch(() => {});
    return () => { active = false; };
  }, [id, sync]);

  async function connect() {
    if (!isNativeHealthAvailable()) return;
    if (!window.confirm("Import supported readings from this phone into your own profile?")) return;
    setBusy(true);
    try {
      await requestNativeHealthPermissions();
      const c = await api.put("/health/" + id + "/connection", { provider: getNativeHealthProvider(), status: "connected" });
      setConnection(c);
      await sync();
    } catch (e) { notify.error(e.message || "Could not connect health apps"); }
    finally { setBusy(false); }
  }

  async function disconnect() {
    setBusy(true);
    try {
      const provider = getNativeHealthProvider();
      await revokeNativeHealthAccess();
      await api.put("/health/" + id + "/connection", { provider, status: "revoked" });
      setConnection({ status: "revoked" });
    } catch (e) { notify.error(e.message || "Could not disconnect"); }
    finally { setBusy(false); }
  }

  return <section className="health-panel card">
    <h2 className="text-h4">Phone health sync</h2>
    <p>{connection?.lastSyncedAt ? "Last synced " + new Date(connection.lastSyncedAt).toLocaleString() : "Import supported readings from your phone."}</p>
    {!isNativeHealthAvailable() && <p>Available in the Android or iPhone app.</p>}
    <button disabled={busy || !isNativeHealthAvailable()} onClick={() => connection?.status === "connected" ? sync() : connect()}>
      {busy ? "Syncing…" : connection?.status === "connected" ? "Sync now" : "Connect health app"}
    </button>
    {connection?.status === "connected" && isNativeHealthAvailable() && <button disabled={busy} onClick={disconnect}>Disconnect</button>}
  </section>;
}
