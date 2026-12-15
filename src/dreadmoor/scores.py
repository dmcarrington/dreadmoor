"""Persistent arcade high-score table (top 10, three initials)."""

import json
import os

DEFAULT = [
    ("MOR", 60000, "1-3"), ("ALD", 50000, "1-3"), ("GRV", 40000, "1-3"),
    ("BAT", 30000, "1-2"), ("ROT", 25000, "1-2"), ("BNE", 20000, "1-2"),
    ("SKL", 15000, "1-1"), ("WTC", 10000, "1-1"), ("CRW", 7500, "1-1"),
    ("ZMB", 5000, "1-1"),
]


def _path():
    base = os.environ.get("XDG_DATA_HOME") or os.path.expanduser("~/.local/share")
    return os.path.join(base, "dreadmoor", "hiscores.json")


class HiScores:
    def __init__(self):
        self.path = _path()
        self.table = [list(e) for e in DEFAULT]
        try:
            with open(self.path) as f:
                data = json.load(f)
            rows = [[str(n)[:3], int(s), str(st)] for n, s, st in data]
            if rows:
                self.table = sorted(rows, key=lambda r: -r[1])[:10]
        except (OSError, ValueError, TypeError):
            pass

    def top(self):
        return self.table[0][1] if self.table else 0

    def qualifies(self, score):
        return score > 0 and (len(self.table) < 10 or score > self.table[-1][1])

    def insert(self, name, score, stage):
        idx = 0
        while idx < len(self.table) and self.table[idx][1] >= score:
            idx += 1
        self.table.insert(idx, [name, score, stage])
        self.table = self.table[:10]
        self.save()
        return idx if idx < 10 else None

    def save(self):
        try:
            os.makedirs(os.path.dirname(self.path), exist_ok=True)
            tmp = self.path + ".tmp"
            with open(tmp, "w") as f:
                json.dump(self.table, f)
            os.replace(tmp, self.path)
        except OSError:
            pass
