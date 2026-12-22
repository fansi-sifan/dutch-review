"""Offline test of the queue logic. Run: python3 frame/tests/test_push.py"""
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import push_card as P  # noqa: E402


class FakeCards:
    def __init__(self, *ids, story=None):
        self.ids, self.story_id = list(ids), story

    def story(self):
        return {"id": self.story_id, "title": "t"} if self.story_id else None

    def story_png(self):
        return b"story"

    def pool(self):
        return [{"itemId": i, "dutch": i, "index": n} for n, i in enumerate(self.ids)]

    def png(self, index):
        return b"png"


class FakeApi:
    def __init__(self, agent=True):
        self.agent, self.queue, self.deleted, self.n = agent, [], [], 0

    def call(self, method, path, **kw):
        if path == "/v1/open/device":
            return {"active_channel": {"is_agent_channel": self.agent}}
        if path == "/v1/open/slots":
            return {"items": [{"content": c} for c in self.queue]}
        assert method == "DELETE", path
        cid = path.rsplit("/", 1)[1]
        self.deleted.append(cid)
        self.queue = [c for c in self.queue if c["content_id"] != cid]

    def push(self, png, item_id):
        self.n += 1
        self.queue.append({"content_id": str(self.n), "status": "ready",
                           "metadata": {"source": P.SOURCE, "item": item_id}})
        return "ready"

    def items(self):
        return [c["metadata"].get("item") for c in self.queue]


with tempfile.TemporaryDirectory() as tmp:
    P.STATE_PATH = Path(tmp) / "state.json"
    P.QUEUE_TARGET = 2
    api, cards = FakeApi(), FakeCards("a", "b", "c")

    P.top_up(api, cards, dry_run=True)
    assert api.items() == [] and not P.STATE_PATH.exists()
    P.top_up(api, cards)
    assert api.items() == ["a", "b"]
    P.top_up(api, cards)                      # already full enough
    assert api.items() == ["a", "b"]
    api.queue.pop(0)                          # the frame showed "a"
    P.top_up(api, cards)
    assert api.items() == ["b", "c"]
    api.queue.pop(0)
    P.top_up(api, cards)                      # all shown once: "a" was longest ago
    assert api.items() == ["c", "a"]
    P.top_up(api, FakeCards("a", "b"))        # "c" relearned: removed and replaced
    assert api.deleted == ["3"] and api.items() == ["a", "b"]
    P.top_up(api, FakeCards("a", "b", "d"), extra=True)
    assert api.items() == ["a", "b", "d"]

    other = FakeApi()                         # someone else's queued item is never deleted
    other.queue = [{"content_id": "x", "status": "ready", "metadata": {}}]
    P.top_up(other, cards)
    assert not other.deleted and len(other.queue) == 2

    off = FakeApi(agent=False)
    try:
        P.top_up(off, cards)
        raise AssertionError("pushed to a frame on another channel")
    except SystemExit:
        assert off.items() == []

with tempfile.TemporaryDirectory() as tmp:       # the story alternates with words
    P.STATE_PATH = Path(tmp) / "state.json"
    P.QUEUE_TARGET = 4
    api, cards = FakeApi(), FakeCards("a", "b", "c", story="story-1")
    P.top_up(api, cards)
    assert api.items() == ["story-1", "a", "story-1", "b"]
    api.queue.pop(0)
    P.top_up(api, cards)
    assert api.items() == ["a", "story-1", "b", "story-1"]
    P.top_up(api, FakeCards("a", "b", "c", story="story-2"))   # Monday: old story out, new one in
    assert api.items() == ["a", "b", "story-2", "c"]
    api.queue.clear()                            # queue ran dry after a word
    P.top_up(api, FakeCards(story="story-2"))    # nothing to review: the story alone, once
    assert api.items() == ["story-2"]
print("PASS test_push")
