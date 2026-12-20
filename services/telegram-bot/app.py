"""Persistent HTTPS Telegram bot. Run on an OS host, never inside the web Worker."""
import asyncio
import hashlib
import hmac
import json
import os
import re
import shutil
import sqlite3
import time
import uuid
from contextlib import asynccontextmanager, contextmanager
from pathlib import Path

import httpx
from fastapi import FastAPI, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field

from protocol import format_texts, parse_replacements
from video import analyze, render

GATEWAY = "https://connector-gateway.lovable.dev/telegram"
ROOT = Path(os.environ.get("BOT_DATA_DIR", "/data"))
MAX_INPUT = 20 * 1024 * 1024
MAX_OUTPUT = 50 * 1024 * 1024
COMMANDS = [
    {"command": "start", "description": "Send a video and edit its text"},
    {"command": "texts", "description": "Full text list of this video"},
    {"command": "status", "description": "Where the video job stands"},
    {"command": "cancel", "description": "Cancel the current video job"},
    {"command": "help", "description": "How to send a video and the edited list"},
]


def credentials():
    token = os.environ.get("TELEGRAM_BOT_TOKEN")
    if token:
        return (token,)
    key, connection = os.environ.get("LOVABLE_API_KEY"), os.environ.get("TELEGRAM_API_KEY")
    if not key or not connection:
        raise RuntimeError("Set TELEGRAM_BOT_TOKEN (or LOVABLE_API_KEY + TELEGRAM_API_KEY)")
    return key, connection


def endpoint(kind, name):
    """Return (url, headers). Direct BotFather token on a VPS, or the Lovable gateway."""
    creds = credentials()
    if len(creds) == 1:
        prefix = "https://api.telegram.org/file/bot" if kind == "file" else "https://api.telegram.org/bot"
        return f"{prefix}{creds[0]}/{name}", {}
    base = f"{GATEWAY}/file" if kind == "file" else GATEWAY
    return f"{base}/{name}", {"Authorization": f"Bearer {creds[0]}", "X-Connection-Api-Key": creds[1]}


def is_allowed(user_id):
    if os.environ.get("BOT_PUBLIC", "").strip().lower() in ("1", "true", "yes"):
        return True
    allowed = os.environ.get("BOT_ALLOWED_USER_IDS", "").split(",")
    return str(user_id) in [s.strip() for s in allowed if s.strip()]


def webhook_secret():
    # Used internally only, never logged, returned, or written to disk.
    connection = credentials()[-1]
    import base64
    return base64.urlsafe_b64encode(hashlib.sha256(f"telegram-webhook:{connection}".encode()).digest()).decode().rstrip("=")


def safe_error(body):
    text = str(body.get("description", "Telegram request failed"))
    for value in credentials():
        text = text.replace(value, "[redacted]")
    return re.sub(r"\b\d{5,}:[A-Za-z0-9_-]+", "[redacted]", text)[:300]


async def telegram(method, body=None, files=None):
    url, headers = endpoint("api", method)
    async with httpx.AsyncClient(timeout=180) as client:
        if files:
            response = await client.post(url, headers=headers, data=body, files=files)
        else:
            response = await client.post(url, headers=headers, json=body or {})
        try:
            result = response.json()
        except ValueError:
            raise RuntimeError(f"Telegram HTTP {response.status_code}") from None
        if not response.is_success or result.get("ok") is not True:
            raise RuntimeError(f"Telegram HTTP {response.status_code}: {safe_error(result)}")
        return result["result"]


async def tell(chat_id, text):
    return await telegram("sendMessage", {"chat_id": chat_id, "text": text})


@contextmanager
def db():
    ROOT.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(ROOT / "jobs.sqlite", timeout=30)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA journal_mode=WAL")
    connection.execute("CREATE TABLE IF NOT EXISTS updates (id INTEGER PRIMARY KEY, received REAL NOT NULL)")
    connection.execute("""CREATE TABLE IF NOT EXISTS jobs (
        id TEXT PRIMARY KEY, owner INTEGER NOT NULL, file_id TEXT NOT NULL,
        state TEXT NOT NULL, entries TEXT NOT NULL DEFAULT '[]',
        replacements TEXT NOT NULL DEFAULT '{}', error TEXT NOT NULL DEFAULT '', created REAL NOT NULL)""")
    try:
        with connection:
            yield connection
    finally:
        connection.close()


def latest(owner):
    with db() as con:
        return con.execute("SELECT * FROM jobs WHERE owner=? AND state NOT IN ('cancelled','expired') ORDER BY created DESC LIMIT 1", (owner,)).fetchone()


def cancelled(job_id):
    with db() as con:
        row = con.execute("SELECT state FROM jobs WHERE id=?", (job_id,)).fetchone()
        return row is None or row["state"] == "cancelled"


async def texts(job):
    text = format_texts(job["id"], json.loads(job["entries"]))
    if len(text.encode("utf-16-le")) // 2 <= 3800:
        await telegram("sendMessage", {"chat_id": job["owner"], "text": text,
            "entities": [{"type": "pre", "offset": 0, "length": len(text.encode("utf-16-le")) // 2}]})
    else:
        await telegram("sendDocument", {"chat_id": str(job["owner"]),
            "caption": "The full list is in this file; edit it and send the .txt file back."},
            files={"document": ("texts.txt", text.encode(), "text/plain")})


async def download(file_id, destination, limit):
    info = await telegram("getFile", {"file_id": file_id})
    path = info.get("file_path", "")
    if not re.fullmatch(r"[A-Za-z0-9_./-]+", path) or ".." in path or path.startswith("/"):
        raise ValueError("The Telegram file could not be found.")
    url, headers = endpoint("file", path)
    async with httpx.AsyncClient(timeout=180) as client:
        async with client.stream("GET", url, headers=headers) as response:
            if not response.is_success:
                raise RuntimeError(f"Telegram file HTTP {response.status_code}")
            size = 0
            with destination.open("wb") as target:
                async for chunk in response.aiter_bytes():
                    size += len(chunk)
                    if size > limit:
                        raise ValueError("The file exceeds the size limit.")
                    target.write(chunk)


class Chat(BaseModel):
    id: int
    type: str


class Sender(BaseModel):
    id: int
    is_bot: bool = False


class Media(BaseModel):
    file_id: str = Field(min_length=1, max_length=300)
    file_size: int = Field(default=0, ge=0)
    mime_type: str = Field(default="", max_length=120)


class Message(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    chat: Chat
    sender: Sender = Field(alias="from")
    text: str = Field(default="", max_length=65536)
    video: Media | None = None
    document: Media | None = None


class Update(BaseModel):
    update_id: int = Field(ge=0)
    message: Message | None = None


async def receive(update):
    message = update.message
    if message is None or message.chat.type != "private" or message.sender.is_bot or message.chat.id != message.sender.id:
        return
    owner = message.sender.id
    if not is_allowed(owner):
        await tell(owner, "This bot is in private testing; ask the owner for access.")
        return
    with db() as con:
        inserted = con.execute("INSERT OR IGNORE INTO updates VALUES (?,?)", (update.update_id, time.time())).rowcount
    if not inserted:
        return
    job = latest(owner)
    text = message.text
    command = text.split()[0].split("@")[0] if text.strip() else ""
    if command in ("/start", "/help"):
        await tell(owner, 'Send a video (up to 20 MB, 60 seconds, 1080p). I will give you a numbered text list.\nCopy the full list and change only the text inside the quotes; do not change VIDEO or the T numbers.\nThe edited video arrives automatically once you send the edited list.\n/start /texts /status /cancel\nSmall or blurry text can sometimes be missed.')
        return
    if command == "/cancel":
        if job:
            with db() as con:
                con.execute("UPDATE jobs SET state='cancelled' WHERE id=? AND owner=?", (job["id"], owner))
        await tell(owner, "The current job was cancelled. You can send a new video.")
        return
    if command == "/status":
        names = {"queued": "Waiting for its turn to be checked", "analyzing": "Finding text in the video", "ready": "Waiting for your edited list", "render_queued": "Waiting for its turn to render", "rendering": "Rendering the edited video", "done": "Edited video sent", "failed": "The job could not be completed"}
        await tell(owner, (names.get(job["state"], "Job not available") + (f'\n{job["error"]}' if job["error"] else "")) if job else "Send a video first.")
        return
    if command == "/texts":
        if job and job["state"] in ("ready", "done"):
            await texts(job)
        else:
            await tell(owner, "The text list is not ready yet. Check /status.")
        return
    media = message.video or message.document
    is_video = message.video is not None or (media is not None and media.mime_type.startswith("video/"))
    if is_video and media:
        if media.file_size > MAX_INPUT:
            await tell(owner, "Keep videos up to 20 MB.")
            return
        with db() as con:
            con.execute("BEGIN IMMEDIATE")
            active = con.execute("SELECT id FROM jobs WHERE owner=? AND state IN ('queued','analyzing','ready','render_queued','rendering')", (owner,)).fetchone()
            if not active:
                con.execute("INSERT INTO jobs (id,owner,file_id,state,created) VALUES (?,?,?,'queued',?)", (uuid.uuid4().hex, owner, media.file_id, time.time()))
        if active:
            await tell(owner, "Finish the current video first or send /cancel.")
            return
        await tell(owner, "Video received. I will find the text and send the full list.")
        return
    if job and job["state"] in ("ready", "done"):
        if media and media.mime_type == "text/plain":
            temp = ROOT / f"list-{uuid.uuid4().hex}.txt"
            try:
                await download(media.file_id, temp, 65536)
                text = temp.read_text(encoding="utf-8-sig")
            finally:
                temp.unlink(missing_ok=True)
        try:
            replacements = parse_replacements(text, job["id"], json.loads(job["entries"]))
        except ValueError as error:
            await tell(owner, str(error))
            return
        if not replacements:
            await tell(owner, "No text in the list was changed. Write the new text inside the quotes.")
            return
        with db() as con:
            changed = con.execute("UPDATE jobs SET replacements=?, state='render_queued' WHERE id=? AND owner=? AND state IN ('ready','done')", (json.dumps(replacements), job["id"], owner)).rowcount
        if changed:
            await tell(owner, "Edited list received. I will replace the text in place and send the video automatically.")
        return
    await tell(owner, "Send a video first or check /status.")


async def run_jobs():
    with db() as con:
        con.execute("UPDATE jobs SET state='queued' WHERE state='analyzing'")
        con.execute("UPDATE jobs SET state='render_queued' WHERE state='rendering'")
    while True:
        with db() as con:
            expired = con.execute("SELECT id FROM jobs WHERE created<?", (time.time() - 86400,)).fetchall()
            for row in expired:
                shutil.rmtree(ROOT / row["id"], ignore_errors=True)
            con.execute("DELETE FROM jobs WHERE created<?", (time.time() - 86400,))
            con.execute("DELETE FROM updates WHERE received<?", (time.time() - 86400,))
            job = con.execute("SELECT * FROM jobs WHERE state IN ('queued','render_queued') ORDER BY created LIMIT 1").fetchone()
            if job:
                con.execute("UPDATE jobs SET state=? WHERE id=?", ("analyzing" if job["state"] == "queued" else "rendering", job["id"]))
        if not job:
            await asyncio.sleep(1)
            continue
        folder = ROOT / job["id"]
        folder.mkdir(exist_ok=True)
        source = folder / "source.mp4"
        try:
            if job["state"] == "queued":
                await download(job["file_id"], source, MAX_INPUT)
                entries = await asyncio.to_thread(analyze, source, folder, lambda: cancelled(job["id"]))
                if cancelled(job["id"]):
                    continue
                if not entries:
                    raise ValueError("No readable text found; send a clear recording.")
                with db() as con:
                    con.execute("UPDATE jobs SET entries=?,state='ready' WHERE id=? AND state!='cancelled'", (json.dumps(entries, ensure_ascii=False), job["id"]))
                ready = latest(job["owner"])
                if ready and ready["id"] == job["id"] and ready["state"] == "ready":
                    await texts(ready)
                    await tell(job["owner"], "Change the text inside the quotes in this full list and send it back. Do not change the numbers.")
            else:
                output = await asyncio.to_thread(render, source, folder, json.loads(job["entries"]), json.loads(job["replacements"]), lambda: cancelled(job["id"]))
                if cancelled(job["id"]):
                    continue
                if output.stat().st_size > MAX_OUTPUT:
                    raise ValueError("The edited video is over 50 MB; send a smaller recording.")
                with output.open("rb") as file:
                    await telegram("sendVideo", {"chat_id": str(job["owner"]), "caption": "Your edited video is ready. The original audio is kept; check the video before forwarding.", "supports_streaming": "true"}, {"video": ("edited.mp4", file, "video/mp4")})
                with db() as con:
                    con.execute("UPDATE jobs SET state='done' WHERE id=? AND state!='cancelled'", (job["id"],))
        except InterruptedError:
            shutil.rmtree(folder, ignore_errors=True)
        except Exception as error:
            message = str(error) if isinstance(error, (ValueError, RuntimeError)) else "The video job could not be completed. Send a new clear recording."
            if not cancelled(job["id"]):
                with db() as con:
                    con.execute("UPDATE jobs SET state='failed',error=? WHERE id=? AND state!='cancelled'", (message, job["id"]))
                try:
                    await tell(job["owner"], message)
                except Exception:
                    pass


@asynccontextmanager
async def lifespan(app):
    credentials()
    task = asyncio.create_task(run_jobs())
    yield
    task.cancel()
    try:
        await task
    except asyncio.CancelledError:
        pass


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


@app.get("/health")
async def health():
    return {"ok": True}


@app.post("/telegram/webhook")
async def webhook(request: Request):
    supplied = request.headers.get("X-Telegram-Bot-Api-Secret-Token", "")
    if not hmac.compare_digest(supplied.encode(), webhook_secret().encode()):
        raise HTTPException(401, "Unauthorized")
    body = await request.body()
    if len(body) > 100_000:
        raise HTTPException(413, "Payload too large")
    try:
        update = Update.model_validate_json(body)
    except ValueError:
        raise HTTPException(400, "Invalid update") from None
    await receive(update)
    return {"ok": True}