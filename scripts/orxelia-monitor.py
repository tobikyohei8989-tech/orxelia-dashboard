import datetime
import json
import os
import smtplib
import ssl
import sys
import urllib.request
from email.message import EmailMessage

if "--smtp-smoke" in sys.argv:
    sender = os.environ["ORXELIA_SMTP_USER"]
    msg = EmailMessage()
    msg["From"] = sender
    msg["To"] = "orxelia.office@gmail.com"
    msg["Subject"] = "ORXELIA SMTP 疎通確認"
    msg.set_content("このメールは監視データを変更しない単発送信テストです。")
    with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=12,
                          context=ssl.create_default_context()) as smtp:
        smtp.login(sender, os.environ["ORXELIA_SMTP_APP_PASSWORD"])
        smtp.send_message(msg)
    print("SMTP accepted test message")
    raise SystemExit(0)

base = os.environ["ORXELIA_MONITOR_SUPABASE_URL"].rstrip("/")
key = os.environ["ORXELIA_MONITOR_SERVICE_KEY"]
target = os.environ["KUMIRATO_HEALTH_URL"]
check_key = os.environ.get("ORXELIA_QA_PROBE_KEY", "kumirato:public-entry")
if "ORXELIA_QA_PROBE_KEY" in os.environ:
    if base != "https://soqsewhbmvenemviirow.supabase.co" or not check_key.startswith("qa:"):
        raise SystemExit("QA probes must use the isolated Supabase project and a qa: key")
sender = os.environ["ORXELIA_SMTP_USER"]
password = os.environ["ORXELIA_SMTP_APP_PASSWORD"]
if not base.startswith("https://") or not target.startswith("https://"):
    raise SystemExit("HTTPS endpoints required")

def rest(path, method="GET", payload=None):
    req = urllib.request.Request(
        base + "/rest/v1/" + path,
        data=None if payload is None else json.dumps(payload).encode(),
        headers={"apikey": key, "Authorization": "Bearer " + key,
                 "Content-Type": "application/json"},
        method=method,
    )
    with urllib.request.urlopen(req, timeout=10) as reply:
        body = reply.read()
        return json.loads(body) if body else None

try:
    with urllib.request.urlopen(target, timeout=5) as reply:
        healthy = reply.status == 200
except (OSError, ValueError):
    healthy = False

now = datetime.datetime.now(datetime.timezone.utc).isoformat()
rest("rpc/orxelia_record_probe", "POST", {
    "p_key": check_key, "p_ok": healthy, "p_at": now,
})
from urllib.parse import quote
pending = rest("orxelia_alert_outbox?sent_at=is.null&check_key=eq." + quote(check_key, safe="") + "&order=id.asc&limit=10")
print(json.dumps({"check_key": check_key, "healthy": healthy, "queued": [event["kind"] for event in pending]}))
if pending:
    with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=12,
                          context=ssl.create_default_context()) as smtp:
        smtp.login(sender, password)
        for event in pending:
            msg = EmailMessage()
            msg["From"] = sender
            msg["To"] = "orxelia.office@gmail.com"
            msg["Subject"] = "ORXELIA: KUMIRATO " + ("障害" if event["kind"] == "down" else "復旧")
            msg["Message-ID"] = f"<orxelia-monitor-{event['id']}@{sender.split('@')[-1]}>"
            msg.set_content(f"対象: {event['check_key']}\n検知時刻: {event['created_at']}")
            smtp.send_message(msg)
            rest(f"orxelia_alert_outbox?id=eq.{int(event['id'])}&sent_at=is.null",
                 "PATCH", {"sent_at": datetime.datetime.now(datetime.timezone.utc).isoformat()})
