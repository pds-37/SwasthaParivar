"""Run against disposable local services. Requires mongod (or MONGOD_PATH), Node and Python dependencies."""
import base64
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import json
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from datetime import datetime, timezone, timedelta
from pathlib import Path
from secrets import token_hex

import requests

ROOT = Path(__file__).resolve().parent
API = ROOT / "SwasthaParivar-Backend-main" / "SwasthaParivar-Backend-main"
ML = ROOT / "swastha-ml-engine"


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def stop(child):
    if child.poll() is None:
        child.terminate()
        child.wait(timeout=15)


def wait_for(url, proc):
    for _ in range(150):
        if proc.poll() is not None:
            raise RuntimeError(f"{url} stopped before becoming ready")
        try:
            if requests.get(url, timeout=1).ok:
                return
        except requests.RequestException:
            pass
        time.sleep(.2)
    raise TimeoutError(url)


def exercise(base):
    def call(session, path, method="GET", payload=None, expected=None):
        r = session.request(method, base + "/api/" + path, json=payload, timeout=40)
        assert (r.status_code == expected if expected else r.ok), (path, r.status_code, r.text[:350])
        if expected and expected >= 400:
            return
        if "event-stream" in r.headers.get("content-type", ""):
            return [json.loads(line[6:]) for line in r.text.splitlines() if line.startswith("data: ")][-1]
        return r.json() if path == "account/me/export" else r.json()["data"]

    users = [requests.Session() for _ in range(3)]
    passwords = ["A1" + token_hex(16) for _ in users]
    for i, session in enumerate(users):
        call(session, "auth/signup", "POST", {"email": f"sample{i}@example.com",
             "fullName": f"Demo Person {i}", "password": passwords[i]})
    first, second, third = users
    invite = call(first, "households/invitations", "POST", {"inviteType": "adult_invite"})
    call(second, "households/invitations/accept", "POST", {"code": invite["code"]})
    members = [call(u, "households/me")["selfMember"] for u in users]
    routes = ["health/" + m["_id"] for m in members]
    root = routes[0]
    print("Accounts, sessions and invitation OK", flush=True)
    for i, session in enumerate(users):
        call(session, "members/" + members[i]["_id"] + "/profile", "PATCH", {"age": 32 + i, "relation": "Self"})
        for day in range(8, 0, -1):
            call(session, routes[i], "POST", {
                "date": (datetime.now(timezone.utc) - timedelta(days=day)).isoformat(),
                "heartRate": 71 + day % 3, "bloodPressure": f"{118 + day}/{72 + day % 2}",
                "weight": 60 + day % 4,
            })
    projection = call(first, root + "/projection")
    assert len(projection["points"]) == 8 and len(projection["variance"]) == 3, projection
    assert call(first, "members/" + members[0]["_id"])["age"] == 32
    call(second, "members/" + members[1]["_id"] + "/profile", "PATCH", {"name": "Updated profile"})
    assert call(second, "households/me")["selfMember"]["name"] == "Updated profile"
    call(third, root + "/projection", expected=403)
    call(second, root + "/pulse", "POST", {"heartRate": 78}, 403)
    call(first, root + "/caregiver", "PUT", {"recipientId": members[2]["linkedUserId"]}, 403)
    call(first, root + "/caregiver", "PUT", {"recipientId": members[1]["linkedUserId"]})
    reading = call(first, root + "/pulse", "POST", {"heartRate": 105})
    assert reading["alert"]["delivery"] == "in-app", reading["alert"]
    assert call(first, root + "/pulse", "POST", {"heartRate": 108})["alert"]["delivery"] == "cooldown"
    assert call(second, "health/alerts/inbox")[0]["memberId"] == members[0]["_id"]
    assert not call(third, "health/alerts/inbox")
    assert call(first, "households/me")["selfMember"]["health"]["heartRate"][-1]["source"] == "bluetooth"
    print("Saved measurements, PCA, device authorization, alerts and cooldown OK", flush=True)
    body = {"memberId": members[0]["_id"], "message": "I have a headache"}
    for path in ["ai/chat", "ai/chat/stream"]:
        help_reply = call(first, path, "POST", {"message": "How do I use reminders?"})
        assert "Create reminder" in help_reply["reply"] and help_reply["appHelp"]
        result = call(first, path, "POST", body)
        assert result.get("mlAnalysis", {}).get("available"), result.get("mlAnalysis")
        comparison = result["mlAnalysis"]["comparison"]
        saved = call(first, "ai/memory", "POST", {
            "member": members[0]["name"], "contextKey": members[0]["_id"],
            "messages": [{"sender": "ai", "text": "Test message", "comparison": comparison}],
        })
        assert saved["messages"][0]["comparison"] == comparison
        emergency = call(first, path, "POST", {**body, "message": "I have chest pain"})
        assert emergency["riskLevel"] == "EMERGENCY"
    print("Both chat paths and emergency bypass OK", flush=True)
    def submit(i, expected=None):
        return call(users[i], routes[i] + "/federation", "POST",
                    {"round": 0, "consent": True, "weights": [0.2*i, 0.3], "samples": 7}, expected)
    assert submit(0)["contributed"]
    submit(0, 409)
    exported = call(first, "account/me/export")
    assert len(exported["pendingRound"]["pending"]) == 1
    assert len(exported["comparisons"]) == 2
    assert not call(first, root + "/federation", "DELETE")["contributed"]
    with ThreadPoolExecutor(max_workers=3) as pool:
        list(pool.map(submit, range(3)))
    model = call(first, root + "/federation")
    assert model["round"] == 1 and model["participants"] == 0, model
    assert abs(model["weights"][0] - 0.2) < 1e-7, model
    print("Withdrawal, duplicate rejection, export, concurrent FedAvg and round reset OK", flush=True)
    call(first, root + "/caregiver", "PUT", {"recipientId": None})
    assert not call(second, "health/alerts/inbox")

    me = call(first, "auth/session")["user"]
    assert not me["aiConsent"]["granted"] and me["referralCode"]
    call(first, "auth/refresh", "POST", {})
    settings = call(first, "auth/me", "PATCH", {"aiConsent": True,
                    "notifications": {"medicine": False}, "onboardingComplete": True})
    assert settings["aiConsent"]["granted"]
    settings = call(first, "auth/me", "PATCH", {"aiConsent": False, "notifications": {"reports": True}})
    assert settings["preferences"]["notifications"] == {"medicine": False, "reports": True}
    assert not call(first, "auth/session")["user"]["aiConsent"]["granted"]
    assert not call(first, "auth/providers")["gemini"]
    assert "Demo Person 0" in call(first, "notifications/weekly")["summary"]
    assert "Demo Person 0" not in call(third, "notifications/weekly")["summary"]
    call(first, "notifications/test", expected=400)
    call(first, "notifications/subscribe", "POST", {"subscription": {}}, 400)
    code = me["referralCode"]
    call(first, "referral/apply/" + code, "POST", {}, 400)
    assert call(third, "referral/apply/" + code, "POST", {})["user"]["referredBy"]
    call(third, "referral/apply/" + code, "POST", {}, 400)
    print("Settings, consent, refresh, push validation and referrals OK", flush=True)

    child = call(first, "members", "POST", {"name": "Example Profile", "age": 21,
                 "relation": "Sibling", "gender": "female", "allergies": ["Example"]})
    mid = child["_id"]
    changed = call(first, "members/" + mid + "/profile", "PATCH", {"age": 22})
    assert changed["gender"] == "female" and changed["relation"] == "Sibling" and changed["allergies"] == ["Example"], changed
    assert len(call(first, "members?limit=1&page=2")) == 1
    call(first, "members/" + members[0]["_id"], "DELETE", expected=409)
    episode = call(first, "symptoms/episodes", "POST", {"memberId": mid, "symptoms": [{"name": "Test symptom"}]})
    assert call(first, "symptoms/episodes?memberId=" + mid)[0]["_id"] == episode["_id"]
    packet = call(first, "ai/doctor-packets", "POST", {
        "memberId": mid, "episodeId": episode["_id"], "summary": "Example summary", "source": "manual"})
    path = "ai/doctor-packets/" + packet["_id"]
    assert call(first, path)["summary"] == "Example summary"
    assert call(first, path + "/export")
    call(third, path, expected=404)
    print("Member updates, pagination, symptoms and doctor handoff OK", flush=True)

    due = (datetime.now(timezone.utc) + timedelta(days=3)).strftime("%Y-%m-%dT04:00:00.000Z")
    reminder = call(first, "reminders", "POST", {"title": "Test schedule", "description": "Retain me",
                    "category": "custom", "memberId": mid, "frequency": "daily", "nextRunAt": due,
                    "options": {"timeZone": "Asia/Kolkata", "time": "09:30"}})["reminder"]
    path = "reminders/" + reminder["_id"]
    changed = call(first, path, "PUT", {"title": "Changed title"})
    assert changed["frequency"] == "daily" and changed["description"] == "Retain me"
    call(third, path, expected=404)
    triggered = call(first, path + "/trigger", "POST", {})
    assert triggered["nextRunAt"].endswith("T04:00:00.000Z") and triggered["nextRunAt"] > due
    call(first, path + "/soft-delete", "POST", {})
    call(first, path, expected=404)
    call(first, path + "/restore", "POST", {})
    call(first, path, "DELETE")
    assert not call(first, "reminders")
    print("Recurring schedules, partial edits, trigger, restore and delete OK", flush=True)

    web = ROOT / "SwasthaParivar-Frontend-main" / "SwasthaParivar-Frontend-main"
    pdf = subprocess.check_output(["node", "-e", """const {jsPDF}=require('jspdf');
      const doc=new jsPDF(); doc.text('Example Lab Report 123',20,20);
      process.stdout.write(Buffer.from(doc.output('arraybuffer')));"""], cwd=web)
    upload = first.post(base + "/api/reports/upload", files={"file": ("example.pdf", pdf, "application/pdf")},
                        data={"notes": "Example note", "memberId": mid, "reportType": "Lab report"}, timeout=15)
    assert upload.status_code == 201, upload.text[:350]
    report = upload.json()["data"]
    assert report["notes"] == "Example note"
    path = "reports/" + report["id"]
    link = call(first, path + "/link")
    assert first.get(link["signedUrl"], timeout=10).content == pdf
    call(third, path + "/link", expected=404)
    summary = call(first, path + "/analyse", "POST", {})["aiSummary"]
    assert "Example Lab Report 123" in summary, summary
    stored = call(first, "reports")[0]
    assert stored["aiSummary"] == summary and stored["notes"] == "Example note"
    image = subprocess.check_output(["node", "-e", """const canvas=require('@napi-rs/canvas').createCanvas(820,150);
      const c=canvas.getContext('2d'); c.fillStyle='white'; c.fillRect(0,0,820,150);
      c.font='54px Arial'; c.fillStyle='black'; c.fillText('EXAMPLE REPORT',20,90);
      process.stdout.write(canvas.toBuffer('image/png'));"""], cwd=API)
    text = call(first, "ai/attachments", "POST", {
        "imageData": base64.b64encode(image).decode(), "mimeType": "image/png", "fileName": "example.png"})
    assert "REPORT" in text["reply"].upper(), text
    call(first, path, "DELETE")
    assert not call(first, "reports")
    print("PDF upload, decryption, signed download, local extraction, image OCR and deletion OK", flush=True)

    assert call(first, "remedies/generate", "POST", {"memberId": mid, "query": "cough"})["remedy"]["name"]
    call(first, "remedies/generate", "POST", {"query": "qzzzzzzzz"}, 422)
    call(third, "remedies/generate", "POST", {"memberId": mid, "query": "cough"}, 404)
    call(first, "members/" + mid, "DELETE")
    assert not any(m["_id"] == mid for m in call(first, "members"))
    call(third, "auth/logout", "POST", {})
    call(third, "auth/session", expected=401)
    call(third, "auth/login", "POST", {"email": "sample2@example.com", "password": passwords[2]})
    call(third, "account/me", "DELETE")
    call(third, "auth/session", expected=401)
    assert call(first, "auth/session")["user"]["email"] == me["email"]
    print("Remedy lookup, archiving, logout, login and account deletion OK", flush=True)


def main():
    mongod = os.environ.get("MONGOD_PATH") or shutil.which("mongod")
    if not mongod:
        raise RuntimeError("Set MONGOD_PATH to a local mongod executable.")
    with ExitStack() as stack:
        folder = stack.enter_context(tempfile.TemporaryDirectory())
        def start(command, **kwargs):
            child = subprocess.Popen(command, **kwargs)
            stack.callback(stop, child)
            return child
        db_port = free_port()
        mongo = start([mongod, "--port", str(db_port), "--bind_ip", "127.0.0.1", "--dbpath", folder,
                       "--logpath", str(Path(folder) / "mongo.log")])
        ml_port = free_port()
        ml_url = f"http://127.0.0.1:{ml_port}"
        server = start([sys.executable, "-B", "-m", "uvicorn", "app.main:app", "--port", str(ml_port),
                        "--host", "127.0.0.1", "--log-level", "error"], cwd=ML)
        wait_for(ml_url + "/health", server)
        assert mongo.poll() is None
        port = free_port()
        env = {k: v for k, v in os.environ.items() if not k.startswith(("GEMINI", "SENDGRID", "VAPID", "SENTRY", "REDIS"))}
        env.update(NODE_ENV="test", LOCAL_JOURNAL="true", JWT_SECRET=token_hex(32), HOST="127.0.0.1", PORT=str(port),
                   ML_SERVICE_URL=ml_url, LOG_LEVEL="error", DOTENV_CONFIG_PATH=os.devnull,
                   MONGO_URI=f"mongodb://127.0.0.1:{db_port}/monitoring_test")
        backend = start(["node", "server.js"], cwd=API, env=env)
        base = f"http://127.0.0.1:{port}"
        wait_for(base + "/health", backend)
        exercise(base)


if __name__ == "__main__":
    main()
