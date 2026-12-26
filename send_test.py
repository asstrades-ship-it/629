import json
import os
import re
import secrets
import struct
import sys
from pathlib import Path
from urllib.request import Request, urlopen

def main():
    if (os.environ.get("GITHUB_REPOSITORY") != "asstrades-ship-it/629"
        or os.environ.get("GITHUB_REF") != "refs/heads/629-telegram-uat-patch27d-2026-12-26"
        or os.environ.get("GITHUB_RUN_ATTEMPT") != "1"):
        raise ValueError("test guard")
    event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text())
    if event.get("created") is not True or event.get("before") != "0" * 40:
        raise ValueError("not initial branch push")
    token = os.environ.get("TELEGRAM_BOT_TOKEN", "")
    chat = os.environ.get("TELEGRAM_CHAT_ID", "")
    if not re.fullmatch(r"\d+:[A-Za-z0-9_-]+", token) or not re.fullmatch(r"-?\d+", chat):
        raise ValueError("missing test credentials")
    # Validate the complete payload before contacting Telegram.
    alerts = []
    for side in ("BUY", "SELL"):
        photo = Path(side + ".png").read_bytes()
        caption = Path(side + ".txt").read_text(encoding="utf-8")
        if (not 1000 < len(photo) < 10000000 or photo[:8] != b"\x89PNG\r\n\x1a\n"
            or struct.unpack(">II", photo[16:24]) != (2160, 4050)
            or not caption.startswith("629 PATCH27D | HISTORICAL TEST - NOT A LIVE SIGNAL\n")
            or "BTCUSD | 5m | " + side + " | Image 1 HD" not in caption
            or "Auto orders OFF" not in caption or len(caption) > 1024):
            raise ValueError("invalid test payload")
        alerts.append((side, photo, caption))
    base = "https://api.telegram.org/bot" + token + "/"
    def api(method, payload=None, body=None, content_type="application/json"):
        if body is None:
            body = json.dumps(payload or {}).encode()
        req = Request(base + method, data=body, headers={"Content-Type": content_type}, method="POST")
        with urlopen(req, timeout=40) as response:
            result = json.load(response)
        if result.get("ok") is not True:
            raise ValueError("telegram rejected request")
        return result["result"]
    bot = api("getMe")
    if bot.get("username", "").lower() != "asstradesbot" or bot.get("is_bot") is not True:
        raise ValueError("incorrect bot")
    recipient = api("getChat", {"chat_id": chat})
    if str(recipient.get("id")) != chat:
        raise ValueError("incorrect chat")
    print("629 bot and destination verified; credentials not logged", flush=True)
    for side, photo, caption in alerts:
        boundary = "629test" + secrets.token_hex(16)
        parts = []
        for field, value in (("chat_id", chat), ("caption", caption)):
            parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{field}"\r\n\r\n'.encode() + value.encode("utf-8") + b"\r\n")
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="photo"; filename="{side}.png"\r\nContent-Type: image/png\r\n\r\n'.encode() + photo + b"\r\n")
        parts.append(f"--{boundary}--\r\n".encode())
        receipt = api("sendPhoto", body=b"".join(parts), content_type="multipart/form-data; boundary=" + boundary)
        if (not isinstance(receipt.get("message_id"), int) or not receipt.get("photo")
            or str(receipt.get("chat", {}).get("id")) != chat):
            raise ValueError("photo receipt not confirmed")
        print(side + " TELEGRAM PHOTO ACCEPTED; message_id=" + str(receipt["message_id"]), flush=True)
    print("TWO TEST ALERTS ACCEPTED BY TELEGRAM; ANDROID CONFIRMATION REQUIRED", flush=True)

try:
    main()
except Exception:
    # A timeout may have happened after delivery. Never retry automatically.
    print("TEST STOPPED; CHECK TELEGRAM BEFORE ANY RETRY", file=sys.stderr)
    sys.exit(1)