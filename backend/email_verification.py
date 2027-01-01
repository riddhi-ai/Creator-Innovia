"""Real SMTP email verification. No development OTP bypass in HTTP routes."""
import hashlib
import json
import urllib.request
import urllib.error
import hmac
import os
import secrets
import smtplib
import ssl
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage

from fastapi import HTTPException
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError
from database import db
from app_config import PRODUCTION

# Optional persistent key for a controlled multi-worker environment. Otherwise
# a new key is generated at startup; pending codes become invalid on restart.
_configured_key = os.getenv("EMAIL_OTP_SECRET", "")
if _configured_key and len(_configured_key) < 32:
    raise RuntimeError("EMAIL_OTP_SECRET must have at least 32 characters.")
KEY = _configured_key.encode() if _configured_key else secrets.token_bytes(32)
CODE_MINUTES = 10
RESEND_SECONDS = 60
MAX_ATTEMPTS = 5
INVALID = "The verification code is incorrect, expired, already used, or has too many failed attempts. Request a new code."


def email_provider():
    provider = os.getenv("EMAIL_PROVIDER", "brevo" if PRODUCTION else "smtp").strip().lower()
    if provider not in ("smtp", "brevo"):
        raise HTTPException(503, "Invalid EMAIL_PROVIDER configuration.")
    if PRODUCTION and os.getenv("RENDER", "").lower() == "true" and provider != "brevo":
        raise HTTPException(503, "Free Render deployment requires EMAIL_PROVIDER=brevo.")
    return provider


def brevo_settings():
    key = os.getenv("BREVO_API_KEY", "").strip()
    sender = os.getenv("BREVO_SENDER_EMAIL", "").strip()
    if not key or "@" not in sender or any(c in sender for c in "\r\n"):
        raise HTTPException(503, "Configure BREVO_API_KEY and a verified BREVO_SENDER_EMAIL.")
    return key, sender


def smtp_settings():
    host = os.getenv("SMTP_HOST", "smtp.gmail.com").strip()
    username = os.getenv("SMTP_USERNAME", "").strip()
    password = os.getenv("SMTP_PASSWORD", "").strip()
    sender = os.getenv("SMTP_FROM", "").strip() or username
    security = os.getenv("SMTP_SECURITY", "starttls").strip().lower()
    try:
        port = int(os.getenv("SMTP_PORT", "587" if security == "starttls" else "465"))
    except ValueError:
        raise HTTPException(503, "Invalid SMTP_PORT.")
    if host.lower() == "smtp.gmail.com":
        # Match the tested Gmail fix: private file credentials, STARTTLS, same sender.
        password = "".join(password.split())
        sender = username
    if not host or not username or not password or not sender or security not in ("ssl", "starttls") or not (1 <= port <= 65535):
        raise HTTPException(503, "SMTP settings are incomplete.")
    return host, port, username, password, sender, security


def check_provider_config():
    return brevo_settings() if email_provider() == "brevo" else smtp_settings()


def open_smtp():
    host, port, user, password, _, security = smtp_settings()
    ctx = ssl.create_default_context()
    server = None
    try:
        if security == "ssl":
            server = smtplib.SMTP_SSL(host, port, timeout=20, context=ctx)
        else:
            server = smtplib.SMTP(host, port, timeout=20)
            server.ehlo()
            server.starttls(context=ctx)
            server.ehlo()
        server.login(user, password)
        return server
    except Exception:
        if server is not None:
            server.close()
        raise


def close_smtp(server):
    try:
        server.quit()
    except (smtplib.SMTPException, OSError):
        server.close()


class NoRedirect(urllib.request.HTTPRedirectHandler):
    # Do not forward private API keys to a redirect destination.
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def brevo_send(email, subject, text):
    key, sender = brevo_settings()
    payload = {
        "sender": {"name": "Creator Innovia", "email": sender},
        "to": [{"email": email}],
        "subject": subject,
        "textContent": text,
    }
    req = urllib.request.Request(
        "https://api.brevo.com/v3/smtp/email",
        data=json.dumps(payload).encode("utf-8"),
        headers={"api-key": key, "accept": "application/json", "content-type": "application/json"},
        method="POST",
    )
    opener = urllib.request.build_opener(NoRedirect(), urllib.request.HTTPSHandler(context=ssl.create_default_context()))
    try:
        with opener.open(req, timeout=20) as response:
            receipt = json.loads(response.read(65536))
            if response.status != 201 or not isinstance(receipt, dict) or not isinstance(receipt.get("messageId"), str):
                raise OSError("Invalid Brevo acknowledgement.")
    except urllib.error.HTTPError as error:
        # Status code alone is safe. Never log headers, provider responses or OTPs.
        print(f"Brevo email API rejected request (HTTP {error.code}).", flush=True)
        raise OSError(f"Brevo HTTP {error.code}") from None


def deliver_code(email, code, purpose, role):
    subject = "Creator Innovia email verification"
    text = (
        f"Your Creator Innovia email verification code is {code}.\n\n"
        f"Use it only on the Creator Innovia website for your {role} account.\n"
        "This code expires in 10 minutes and can be used once.\n"
        "If you did not request it, ignore this email. Never share it."
    )
    if email_provider() == "brevo":
        brevo_send(email, subject, text)
        return
    _, _, _, _, sender, _ = smtp_settings()
    msg = EmailMessage()
    msg["From"] = sender
    msg["To"] = email
    msg["Subject"] = subject
    msg.set_content(text)
    server = open_smtp()
    try:
        server.send_message(msg)
    finally:
        close_smtp(server)


def challenge_id(email, role, purpose):
    return hashlib.sha256(f"{purpose}:{role}:{email}".encode()).hexdigest()


def digest(identifier, generation, code):
    return hmac.new(KEY, f"{identifier}:{generation}:{code}".encode(), hashlib.sha256).hexdigest()


def throttle_send(email, ip):
    """Atomic per-hour counters, shared by registration and account verification."""
    now = datetime.now(timezone.utc)
    quotas = [("email:" + email, 5, 3600), ("ip:" + ip, 30, 3600)]
    if email_provider() == "brevo":
        quotas.append(("brevo-global", 200, 86400))
    for value, maximum, seconds in quotas:
        bucket = int(now.timestamp()) // seconds
        identifier = hashlib.sha256(f"email-send:{seconds}:{bucket}:{value}".encode()).hexdigest()
        query = {"_id": identifier}
        update = {"$inc": {"count": 1}, "$setOnInsert": {"expires_at":
                  datetime.fromtimestamp((bucket + 1) * seconds, timezone.utc)}}
        try:
            row = db.auth_attempts.find_one_and_update(query, update, upsert=True,
                    return_document=ReturnDocument.AFTER)
        except DuplicateKeyError:
            row = db.auth_attempts.find_one_and_update(query, update,
                    return_document=ReturnDocument.AFTER)
        if not row or row["count"] > maximum:
            raise HTTPException(429, "Too many email requests. Please try again later.")


def send_code(email, role, purpose, ip):
    # Validate the selected delivery provider before allocating quota. Never send a code to the website response.
    check_provider_config()
    now = datetime.now(timezone.utc)
    identifier = challenge_id(email, role, purpose)
    generation = secrets.token_hex(16)
    code = f"{secrets.randbelow(1_000_000):06d}"
    query = {"_id": identifier, "$or": [{"sent_at": {"$lte": now - timedelta(seconds=RESEND_SECONDS)}},
                                        {"sent_at": {"$exists": False}}]}
    values = {"email": email, "role": role, "purpose": purpose, "generation": generation,
              "code_hash": digest(identifier, generation, code), "sent_at": now,
              "expires_at": now + timedelta(minutes=CODE_MINUTES), "attempts": 0, "delivered": False}
    try:
        db.email_verifications.find_one_and_update(query, {"$set": values}, upsert=True)
    except DuplicateKeyError:
        raise HTTPException(429, "Wait 60 seconds before requesting another code.")
    try:
        throttle_send(email, ip)
        deliver_code(email, code, purpose, role)
        db.email_verifications.update_one({"_id": identifier, "generation": generation},
                                          {"$set": {"delivered": True}})
    except HTTPException:
        db.email_verifications.delete_one({"_id": identifier, "generation": generation})
        raise
    except (smtplib.SMTPException, OSError, ValueError):
        db.email_verifications.delete_one({"_id": identifier, "generation": generation})
        raise HTTPException(503, "Could not send verification email. Check the configured email provider and internet connection.")
    return {"message": "Code sent. Check your inbox and spam folder.", "expires_in": 600,
            "resend_after": RESEND_SECONDS}


def consume_code(email, role, purpose, code):
    identifier = challenge_id(email, role, purpose)
    # Increment atomically before checking. Concurrent guesses cannot exceed the cap.
    query = {"_id": identifier, "expires_at": {"$gt": datetime.now(timezone.utc)},
             "attempts": {"$lt": MAX_ATTEMPTS}, "delivered": True}
    row = db.email_verifications.find_one_and_update(query, {"$inc": {"attempts": 1}},
                                                     return_document=ReturnDocument.AFTER)
    if not row or not hmac.compare_digest(row["code_hash"], digest(identifier, row["generation"], code)):
        raise HTTPException(403, INVALID)
    # Delete only that exact issued challenge. A resend cannot be consumed by an old code.
    consumed = db.email_verifications.find_one_and_delete({
        "_id": identifier, "generation": row["generation"],
        "expires_at": {"$gt": datetime.now(timezone.utc)}, "delivered": True})
    if not consumed:
        raise HTTPException(403, INVALID)
