"""Keep the Dutch review frame's PicPak queue topped up with words you are forgetting,
alternating with the story of the week.

Cards are drawn by this app's /api/picpak-card endpoint. The PicPak queue is played once,
first in first out, one item per refresh, so only a short queue is kept: newly missed words
reach the screen within days, and one failed run does not leave the frame repeating itself.

    python3 push_card.py                    # top the queue up
    python3 push_card.py --dry-run          # show what would happen; changes nothing
    python3 push_card.py --extra            # queue one more card, even if the queue is full enough
    python3 push_card.py --preview out.png  # save the next card as an image (no PicPak key needed)
    python3 push_card.py --switch-channel   # point the frame at pushed content (replaces what it shows)

.env next to this file: PICPAK_API_KEY, PICPAK_CARD_URL (includes its token), and optionally
PICPAK_API_BASE. The card URL is never printed.
"""

from __future__ import annotations

import argparse
import json
import os
import struct
import sys
import time
import uuid
from datetime import datetime
from pathlib import Path

import requests

HERE = Path(__file__).resolve().parent
STATE_PATH = HERE / "state.json"
SOURCE = "dutch-frame"
STORY_PREFIX = "story-"
QUEUE_TARGET = 4
MAX_POOL = 10                 # the card endpoint's pool size
TTL_SECONDS = 7 * 24 * 3600
POLL_SECONDS = 4
POLL_TIMEOUT = 180


def load_env(path: Path) -> None:
    if not path.exists():
        return
    for line in path.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


class Cards:
    """The review app's card endpoint. Errors never include the URL: it carries the token."""

    def __init__(self, url: str):
        self.url = url

    def _get(self, params: dict) -> requests.Response:
        for attempt in range(3):
            try:
                resp = requests.get(self.url, params=params, timeout=30)
                if resp.status_code < 500:
                    break
                problem = f"HTTP {resp.status_code}"
            except requests.RequestException as exc:
                problem = type(exc).__name__
            if attempt == 2:
                raise SystemExit(f"card endpoint unreachable: {problem}")
            time.sleep(5 * (attempt + 1))
        if resp.status_code != 200:
            raise SystemExit(f"card endpoint returned HTTP {resp.status_code} (check PICPAK_CARD_URL)")
        return resp

    def pool(self) -> list[dict]:
        """The weak words, most urgent first."""
        cards = []
        for index in range(MAX_POOL):
            try:
                card = self._get({"index": index, "debug": 1}).json()["card"]
            except (ValueError, KeyError):
                raise SystemExit("card endpoint did not return card data (check PICPAK_CARD_URL)")
            if not card:
                break
            cards.append({**card, "index": index})
        return cards

    def story(self) -> dict | None:
        """This week's story, or None if the app has none."""
        try:
            return self._get({"story": 1, "debug": 1}).json().get("story")
        except ValueError:
            return None

    def story_png(self) -> bytes:
        return self._png({"story": 1})

    def png(self, index: int) -> bytes:
        return self._png({"index": index})

    def _png(self, params: dict) -> bytes:
        data = self._get(params).content
        if data[:8] != b"\x89PNG\r\n\x1a\n" or struct.unpack(">II", data[16:24]) != (400, 300):
            raise SystemExit("card endpoint did not return a 400x300 PNG")
        return data


class Picpak:
    def __init__(self, base: str, key: str):
        self.base = base.rstrip("/")
        self.headers = {"Authorization": f"Bearer {key}"}

    def call(self, method: str, path: str, headers: dict | None = None, **kw) -> dict:
        # the API occasionally times out; only GETs are retried here
        attempts = 3 if method == "GET" else 1
        for attempt in range(attempts):
            try:
                resp = requests.request(method, self.base + path,
                                        headers={**self.headers, **(headers or {})}, timeout=60, **kw)
                break
            except requests.RequestException as exc:
                if attempt == attempts - 1:
                    raise SystemExit(f"PicPak API unreachable: {type(exc).__name__}")
                time.sleep(5 * (attempt + 1))
        try:
            body = resp.json()
        except ValueError:
            raise SystemExit(f"PicPak returned HTTP {resp.status_code} without JSON")
        if body.get("err_code", 0) != 0:
            raise SystemExit(f"PicPak error {body['err_code']} (HTTP {resp.status_code}): "
                             f"{body.get('err_msg')} trace_id={body.get('trace_id')}")
        return body["data"]

    def switch_to_agent_channel(self) -> None:
        channels = self.call("GET", "/v1/open/channels")["items"]
        theme = next((c for c in channels if c.get("is_agent_channel")), None)
        if theme is None:
            raise SystemExit("PicPak lists no channel for pushed content")
        self.call("PUT", "/v1/open/device/channel",
                  json={"mode": "channel", "theme_id": theme["theme_id"]})

    def push(self, png: bytes, item_id: str) -> str:
        """Upload one card, wait for it to render, return its final status."""
        content_id = self.call(
            "POST", "/v1/open/contents/image",
            headers={"Idempotency-Key": str(uuid.uuid4())},
            files={"file": ("card.png", png, "image/png")},
            data={"type": "rendered", "ttl_seconds": str(TTL_SECONDS),
                  "metadata": json.dumps({"source": SOURCE, "item": item_id})},
        )["content_id"]
        deadline = time.time() + POLL_TIMEOUT
        while True:
            content = self.call("GET", f"/v1/open/contents/{content_id}")
            status = content.get("status")
            if status in ("ready", "syncing", "synced", "played", "failed") or time.time() >= deadline:
                break
            time.sleep(POLL_SECONDS)
        print(f"queued {item_id}: {status}")
        if content.get("preview_url"):
            print(f"preview: {content['preview_url']}")
        return status


def read_state() -> dict:
    try:
        state = json.loads(STATE_PATH.read_text())
    except (OSError, ValueError):
        state = {}
    state.setdefault("pushed", {})   # item id -> when it was last queued
    return state


def write_state(state: dict) -> None:
    tmp = STATE_PATH.with_suffix(".tmp")
    tmp.write_text(json.dumps(state, indent=2) + "\n")
    tmp.replace(STATE_PATH)


def choose(pool: list[dict], pushed: dict, queued: set) -> dict | None:
    """Never-shown words first (most urgent first), then the one shown longest ago."""
    free = [c for c in pool if c["itemId"] not in queued]
    return min(free, key=lambda c: (pushed.get(c["itemId"], ""), c["index"]), default=None)


def top_up(api: Picpak, cards: Cards, extra: bool = False, dry_run: bool = False) -> None:
    device = api.call("GET", "/v1/open/device")
    print(f"device online={device.get('online')} battery={device.get('battery_percent')}%")
    if not (device.get("active_channel") or {}).get("is_agent_channel"):
        raise SystemExit("The frame is not on the Personalized contents channel, so cards would be "
                         "stored but not shown. Nothing pushed (see --switch-channel).")

    pool = cards.pool()
    story = cards.story()
    if not pool and not story:
        print("no weak words and no story right now — nothing to push")
        return
    current = {c["itemId"] for c in pool} | ({story["id"]} if story else set())

    state = read_state()
    queued, waiting = set(), 0
    last = state.get("last_item", "")    # what the next card will follow on screen
    for item in api.call("GET", "/v1/open/slots").get("items", []):
        content = item.get("content") or {}
        meta = content.get("metadata") or {}
        ours = meta.get("source") == SOURCE
        if ours and (meta.get("item") not in current or content.get("status") == "failed"):
            print(f"removing {meta.get('item')}: relearned, last week's story or failed to render")
            if not dry_run:
                api.call("DELETE", f"/v1/open/contents/{content['content_id']}")
            continue
        waiting += 1
        if ours:
            queued.add(meta.get("item"))
            last = meta.get("item")

    wanted = 1 if extra else max(0, QUEUE_TARGET - waiting)
    print(f"{waiting} queued, pushing {wanted} (pool of {len(pool)})")

    for _ in range(wanted):
        card = choose(pool, state["pushed"], queued)
        if story and not last.startswith(STORY_PREFIX):
            card = {"itemId": story["id"], "dutch": story["title"]}
        if card is None:
            break
        last = card["itemId"]
        queued.add(card["itemId"])
        if dry_run:
            print(f"would queue {card['itemId']}: {card['dutch']}")
            continue
        png = cards.png(card["index"]) if "index" in card else cards.story_png()
        if api.push(png, card["itemId"]) == "failed":
            raise SystemExit(f"{card['itemId']} failed to render")
        now = datetime.now().isoformat(timespec="seconds")
        state["pushed"][card["itemId"]] = now
        state["last_push"] = now
        state["last_item"] = card["itemId"]
        write_state(state)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--dry-run", action="store_true")
    mode.add_argument("--extra", action="store_true")
    mode.add_argument("--preview", type=Path, metavar="PNG")
    mode.add_argument("--switch-channel", action="store_true")
    args = parser.parse_args()

    load_env(HERE / ".env")
    url = os.environ.get("PICPAK_CARD_URL", "")
    if not url:
        sys.exit("PICPAK_CARD_URL missing — set it in .env")
    cards = Cards(url)

    if args.preview:
        card = choose(cards.pool(), read_state()["pushed"], set())
        if card is None:
            sys.exit("no weak words right now")
        args.preview.parent.mkdir(parents=True, exist_ok=True)
        args.preview.write_bytes(cards.png(card["index"]))
        print(f"{card['itemId']}: {card['dutch']}")
        return

    key = os.environ.get("PICPAK_API_KEY", "")
    if not key.startswith("ppk_"):
        sys.exit("PICPAK_API_KEY missing or not a ppk_ key — set it in .env")
    api = Picpak(os.environ.get("PICPAK_API_BASE", "https://api.picpak.org"), key)

    if args.switch_channel:
        api.switch_to_agent_channel()
        print("frame switched to Personalized contents")
        return
    top_up(api, cards, extra=args.extra, dry_run=args.dry_run)


if __name__ == "__main__":
    main()
