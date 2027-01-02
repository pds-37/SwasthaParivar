import { useEffect, useRef, useState } from "react";
import { browserSupportsWebAuthn, startAuthentication, startRegistration } from "@simplewebauthn/browser";
import api from "../../lib/api";
import { Button } from "../ui";
import ChatEvidence from "./ChatEvidence";

const endpoint = "/ai/private/history";
const quiet = { suppressErrorToast: true };
const authorize = (grant) => ({ ...quiet, headers: { "X-Private-History-Grant": grant } });

export default function PrivateHistoryDialog({ pendingMessages, onSaved, onDiscard, onClose }) {
  const dialog = useRef(null);
  const saveId = useRef(null);
  const [mode, setMode] = useState("loading");
  const [pin, setPin] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [unlock, setUnlock] = useState(null);
  const [chats, setChats] = useState([]);
  const [passkeys, setPasskeys] = useState({ available: false, registered: false });
  const [passkeySaved, setPasskeySaved] = useState(false);
  const [openedChat, setOpenedChat] = useState(null);

  useEffect(() => {
    dialog.current.showModal();
    return () => dialog.current?.close();
  }, []);

  useEffect(() => {
    let active = true;
    api.get(`${endpoint}/status`, quiet).then(({ configured, passkeyOrigin, passkeyRegistered }) => {
      if (!active) return;
      setPasskeys({
        available: passkeyOrigin === window.location.origin && browserSupportsWebAuthn(),
        registered: passkeyRegistered,
      });
      setMode(configured ? "unlock" : "setup");
    }).catch(() => {
      if (active) {
        setMode("unavailable");
        setError("Locked history is unavailable. Please try again.");
      }
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!unlock) return;

    const lock = () => {
      setUnlock(null);
      setOpenedChat(null);
      setChats([]);
      setMode("unlock");
    };
    const timer = window.setTimeout(lock, unlock.expiresInSeconds * 1000);
    return () => window.clearTimeout(timer);
  }, [unlock]);

  const perform = async (operation) => {
    setBusy(true);
    setError("");
    try {
      await operation();
    } catch (failure) {
      setError(failure.serverMessage || "Could not complete this action. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const showUnlockedHistory = async (data) => {
    const unlocked = { ...data, expiresAt: Date.now() + data.expiresInSeconds * 1000 };
    if (pendingMessages) {
      setUnlock(unlocked);
      setMode("save");
      return;
    }

    const result = await api.get(`${endpoint}/chats`, authorize(unlocked.grant));
    setChats(result.chats);
    setUnlock(unlocked);
    setMode("list");
  };

  const submitCredentials = (event) => {
    event.preventDefault();
    perform(async () => {
      const enteredPin = pin;
      setPin("");
      if (mode === "setup" || mode === "reset") {
        const enteredPassword = password;
        setPassword("");
        await api.post(`${endpoint}/pin`, { pin: enteredPin, password: enteredPassword }, quiet);
        setPasskeys((current) => ({ ...current, registered: false }));
        setMode("unlock");
        return;
      }

      const unlocked = await api.post(`${endpoint}/unlock`, { pin: enteredPin }, quiet);
      await showUnlockedHistory(unlocked);
    });
  };

  const unlockWithPasskey = () => perform(async () => {
    const optionsJSON = await api.post(`${endpoint}/passkey/unlock/options`, {}, quiet);
    const credential = await startAuthentication({ optionsJSON });
    const data = await api.post(`${endpoint}/passkey/unlock/finish`, credential, quiet);
    await showUnlockedHistory(data);
  });

  const registerPasskey = () => perform(async () => {
    const options = authorize(unlock.grant);
    const optionsJSON = await api.post(`${endpoint}/passkey/register/options`, {}, options);
    const credential = await startRegistration({ optionsJSON });
    await api.post(`${endpoint}/passkey/register/finish`, credential, options);
    setPasskeys((current) => ({ ...current, registered: true }));
    setPasskeySaved(true);
  });

  const saveChat = () => perform(async () => {
    saveId.current ??= crypto.randomUUID();
    await api.post(`${endpoint}/chats`, { id: saveId.current, messages: pendingMessages }, authorize(unlock.grant));
    onSaved();
  });

  const openChat = (id) => perform(async () => {
    const data = await api.get(`${endpoint}/chats/${id}`, authorize(unlock.grant));
    if (Date.now() < unlock.expiresAt) setOpenedChat({ id, messages: data.messages });
  });

  const deleteChat = (id) => {
    if (!window.confirm("Permanently delete this private chat?")) return;
    perform(async () => {
      await api.delete(`${endpoint}/chats/${id}`, authorize(unlock.grant));
      setChats((current) => current.filter((chat) => chat._id !== id));
      setOpenedChat(null);
    });
  };

  const settingPin = mode === "setup" || mode === "reset";
  return (
    <dialog ref={dialog} aria-labelledby="private-history-title" className="ai-chat-private-dialog"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <h3 id="private-history-title">{pendingMessages ? "End private chat" : "Locked chat history"}</h3>
      {pendingMessages && <p>Save this conversation to locked history, discard it, or keep chatting.</p>}
      {error && <p role="alert">{error}</p>}
      {mode === "loading" && <p role="status">Checking locked history…</p>}
      {(settingPin || mode === "unlock") && (
        <form onSubmit={submitCredentials}>
          {settingPin && (
            <>
              <label htmlFor="private-history-password">Swastha Parivar account password</label>
              <input id="private-history-password" type="password" autoComplete="current-password" required
                maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} />
              <p>A Swastha Parivar password is required for PIN setup and recovery.</p>
            </>
          )}
          <label htmlFor="private-history-pin">{settingPin ? "New 8-digit PIN" : "8-digit PIN"}</label>
          <input id="private-history-pin" type="password" inputMode="numeric" autoComplete="off" required
            pattern="[0-9]{8}" maxLength={8} value={pin} onChange={(event) => setPin(event.target.value)} />
          <Button type="submit" disabled={busy || pin.length !== 8 || (settingPin && !password)}>
            {settingPin ? "Set PIN" : "Unlock"}
          </Button>
          {mode === "unlock" && (
            <>
              {passkeys.available && passkeys.registered && (
                <Button type="button" variant="secondary" disabled={busy} onClick={unlockWithPasskey}>
                  Unlock with device passkey
                </Button>
              )}
              <Button type="button" variant="secondary" disabled={busy}
                onClick={() => { setPin(""); setError(""); setMode("reset"); }}>
                Forgot PIN
              </Button>
            </>
          )}
        </form>
      )}
      {passkeySaved && unlock && <p role="status">Device passkey saved.</p>}
      {unlock?.method === "pin" && passkeys.available && !passkeySaved && (
        <Button variant="secondary" disabled={busy} onClick={registerPasskey}>
          {passkeys.registered ? "Replace device passkey" : "Set up device passkey"}
        </Button>
      )}
      {mode === "save" && <Button disabled={busy} onClick={saveChat}>Save to locked history</Button>}
      {mode === "list" && (
        openedChat ? (
          <>
            <Button variant="secondary" disabled={busy} onClick={() => setOpenedChat(null)}>Back to saved chats</Button>
            {openedChat.messages.map((message, index) => (
              <section key={index}>
                <strong>{message.sender === "user" ? "You" : "Swastha Parivar"}</strong>
                <p className="ai-chat-private-text">{message.text}</p>
                <ChatEvidence triage={message.triageSummary} />
              </section>
            ))}
            <Button variant="secondary" disabled={busy} onClick={() => deleteChat(openedChat.id)}>Delete private chat</Button>
          </>
        ) : chats.length ? (
          <ul>
            {[...chats].reverse().map((chat) => (
              <li key={chat._id}>
                <Button variant="secondary" disabled={busy} onClick={() => openChat(chat._id)}>
                  Chat saved {new Date(chat.savedAt).toLocaleString()}
                </Button>
              </li>
            ))}
          </ul>
        ) : <p>No private chats have been saved.</p>
      )}
      <div className="ai-chat-private-dialog__actions">
        {pendingMessages && <Button variant="secondary" disabled={busy} onClick={onDiscard}>Discard chat</Button>}
        <Button variant="secondary" disabled={busy} onClick={onClose}>
          {pendingMessages ? "Keep chatting" : "Close history"}
        </Button>
      </div>
    </dialog>
  );
}
