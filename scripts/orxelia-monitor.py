import datetime
import json
import os
import smtplib
import ssl
import sys
import urllib.error
import urllib.request
import uuid
from email.message import EmailMessage
from urllib.parse import quote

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

def request(path, method="GET", payload=None, bearer=key):
    req = urllib.request.Request(
        base + "/" + path,
        data=None if payload is None else json.dumps(payload).encode(),
        headers={"apikey": key, "Authorization": "Bearer " + bearer,
                 "Content-Type": "application/json"},
        method=method,
    )
    with urllib.request.urlopen(req, timeout=10) as reply:
        body = reply.read()
        return json.loads(body) if body else None

def rest(path, method="GET", payload=None):
    return request("rest/v1/" + path, method, payload)

def public_page_healthy(url=target):
    try:
        with urllib.request.urlopen(url, timeout=5) as reply:
            return reply.status == 200
    except (OSError, ValueError):
        return False

def approval_gate_healthy():
    user_id = os.environ["KUMIRATO_MONITOR_USER_ID"]
    email = "kumirato-monitor@release.orxelia.invalid"
    try:
        user = request("auth/v1/admin/users/" + quote(user_id, safe=""))
        if user["email"] != email or not user["app_metadata"].get("orxelia_kumirato_monitor"):
            return False
        customers = rest("orxelia_billing_customers?select=id&registered_by=eq." + quote(user_id, safe="") + "&limit=1")
        if customers:
            return False
        link = request("auth/v1/admin/generate_link", "POST", {"email": email, "type": "magiclink"})
        auth = request("auth/v1/verify", "POST", {"token_hash": link["hashed_token"], "type": "magiclink"})
        if auth["user"]["id"] != user_id:
            return False
        token = auth["access_token"]
        try:
            request("functions/v1/kumirato-commercial-billing-session", "POST", {
                "action": "checkout",
                "requestId": str(uuid.uuid4()),
                "termsVersion": "2026-12-09-v1",
            }, bearer=token)
        except urllib.error.HTTPError as error:
            return error.code == 409 and json.load(error).get("error") == "会社の登録処理が必要です。"
        finally:
            try:
                request("auth/v1/logout", "POST", {}, bearer=token)
            except OSError:
                print("Monitor login session revocation failed", file=sys.stderr)
    except (OSError, ValueError, KeyError, TypeError):
        pass
    return False

def photo_gate_healthy(user_id):
    shared = user_id == os.environ.get("KUMIRATO_MONITOR_USER_ID")
    email = ("kumirato-monitor@release.orxelia.invalid" if shared
             else "photo-nuke-navi-monitor@release.orxelia.invalid")
    role = "orxelia_kumirato_monitor" if shared else "orxelia_photo_monitor"
    token = None
    try:
        user = request("auth/v1/admin/users/" + quote(user_id, safe=""))
        if user["email"] != email or not user["app_metadata"].get(role):
            return False
        link = request("auth/v1/admin/generate_link", "POST", {"email": email, "type": "magiclink"})
        auth = request("auth/v1/verify", "POST", {"token_hash": link["hashed_token"], "type": "magiclink"})
        token = auth["access_token"]
        if auth["user"]["id"] != user_id:
            return False
        result = request("functions/v1/photo-nuke-navi-billing?product=photo-check-v5", "POST", {
            "action": "probe", "termsVersion": "photo-nuke-v1",
        }, bearer=token)
        return result.get("approval") == "passed" and result.get("price") == "live_verified"
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return False
    finally:
        if token:
            try:
                request("auth/v1/logout?scope=local", "POST", {}, bearer=token)
            except OSError:
                print("Photo monitor login session revocation failed", file=sys.stderr)

def record_and_notify(check, healthy, label):
    now = datetime.datetime.now(datetime.timezone.utc).isoformat()
    rest("rpc/orxelia_record_probe", "POST", {"p_key": check, "p_ok": healthy, "p_at": now})
    pending = rest("orxelia_alert_outbox?sent_at=is.null&check_key=eq." + quote(check, safe="") + "&order=id.asc&limit=10")
    print(json.dumps({"check_key": check, "healthy": healthy, "queued": [event["kind"] for event in pending]}))
    if pending:
        with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=12,
                              context=ssl.create_default_context()) as smtp:
            smtp.login(sender, password)
            for event in pending:
                msg = EmailMessage()
                msg["From"] = sender
                msg["To"] = "orxelia.office@gmail.com"
                product_label = "写真ぬけナビ" if check.startswith("photo-nuke-navi:") else "KUMIRATO"
                msg["Subject"] = "ORXELIA: " + product_label + " " + ("障害" if event["kind"] == "down" else "復旧")
                msg["Message-ID"] = f"<orxelia-monitor-{event['id']}@{sender.split('@')[-1]}>"
                msg.set_content(f"対象: {label} ({event['check_key']})\n検知時刻: {event['created_at']}")
                smtp.send_message(msg)
                rest(f"orxelia_alert_outbox?id=eq.{int(event['id'])}&sent_at=is.null",
                     "PATCH", {"sent_at": datetime.datetime.now(datetime.timezone.utc).isoformat()})

record_and_notify(check_key, public_page_healthy(), "商品ページ")
if "ORXELIA_QA_PROBE_KEY" not in os.environ:
    record_and_notify("kumirato:approval-gate", approval_gate_healthy(), "申込時の承認照合")

    photo_user_id = os.environ.get("PHOTO_NUKE_NAVI_MONITOR_USER_ID") or os.environ.get("KUMIRATO_MONITOR_USER_ID")
    if photo_user_id:
        photo_url = "https://phenomenal-basbousa-1200eb.netlify.app/products/photo-nuke-navi/"
        record_and_notify("photo-nuke-navi:public-entry", public_page_healthy(photo_url), "商品ページ")
        record_and_notify("photo-nuke-navi:approval-gate", photo_gate_healthy(photo_user_id), "申込時の承認照合")
