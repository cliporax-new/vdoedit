"""Run on the NEW host after its public HTTPS /health is reachable."""
import asyncio
import os
from urllib.parse import urlparse

import httpx

from app import COMMANDS, telegram, webhook_secret


async def main():
    base = os.environ.get("BOT_PUBLIC_URL", "").rstrip("/")
    parsed = urlparse(base)
    if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.query or parsed.fragment or parsed.path:
        raise SystemExit("Set BOT_PUBLIC_URL to the deployed HTTPS origin")
    async with httpx.AsyncClient(timeout=20) as client:
        response = await client.get(f"{base}/health")
        if response.status_code != 200 or response.json().get("ok") is not True:
            raise SystemExit("Deploy the bot service before registering its webhook")
    await telegram("setMyCommands", {"commands": COMMANDS})
    await telegram("setWebhook", {"url": f"{base}/telegram/webhook", "secret_token": webhook_secret(),
                                   "allowed_updates": ["message"], "max_connections": 1})
    info = await telegram("getWebhookInfo")
    print("Webhook registered:", info.get("url") == f"{base}/telegram/webhook")
    print("Commands registered:", True)


if __name__ == "__main__":
    asyncio.run(main())