"""Local dispatch journal. No prompts, replies or credentials. One coordinator per run."""
import argparse
import json
import os
import re
import sqlite3
from pathlib import Path

# "sending" is durable before the network request. Never assume a lost reply is a rejection.
edges = {
    None: {"ready"},
    "ready": {"sending", "blocked"},
    "sending": {"running", "rejected", "uncertain", "failed", "done"},
    "uncertain": {"running", "done", "failed", "rejected"},
    "running": {"done", "failed", "uncertain"},
    "done": {"accepted", "repair"},
    "repair": {"accepted", "sending", "blocked"},
    "failed": {"sending", "blocked"},
    "rejected": {"sending", "blocked"},
    "blocked": {"ready", "repair"},
    "accepted": set(),
}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("run")
    parser.add_argument("piece", nargs="?")
    parser.add_argument("state", nargs="?", choices=[s for s in edges if s])
    parser.add_argument("--account")
    parser.add_argument("--job")
    parser.add_argument("--after", nargs="+", help="Dependency keys when registering a piece")
    parser.add_argument("--history", action="store_true")
    a = parser.parse_args()
    for key in [a.run, a.piece, *(a.after or [])]:
        if key is not None and not re.fullmatch(r"[A-Za-z0-9_-]{1,80}", key):
            parser.error("Use short opaque keys containing letters, digits, underscores or hyphens.")
    if bool(a.piece) != bool(a.state) or (a.state and a.history):
        parser.error("Use RUN [--history] or RUN PIECE STATE.")
    os.umask(0o077)
    root = Path(os.environ.get("XDG_STATE_HOME") or Path.home()/".local/state")/"muse-dispatch"
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    db = sqlite3.connect(root/"runs.sqlite")
    db.row_factory = sqlite3.Row
    with db:
        db.execute("BEGIN IMMEDIATE")
        db.execute("""CREATE TABLE IF NOT EXISTS events(
          seq INTEGER PRIMARY KEY, run TEXT, piece TEXT, state TEXT, account TEXT, job TEXT,
          deps TEXT, utc TEXT DEFAULT CURRENT_TIMESTAMP)""")
        rows = [dict(r) for r in db.execute("SELECT * FROM events WHERE run=? ORDER BY seq", (a.run,))]
        latest = {r["piece"]: r for r in rows}
        if not a.state:
            print(json.dumps(rows if a.history else list(latest.values())))
            return
        prev = latest.get(a.piece, {})
        state = prev.get("state")
        if a.state not in edges[state]:
            parser.error(f"Unsafe transition {state} -> {a.state}. Inspect the run before proceeding.")
        if prev and a.after:
            parser.error("Dependencies are fixed at registration.")
        deps = prev.get("deps", " ".join(a.after or []))
        if any(key not in latest for key in deps.split()):
            parser.error("Register dependencies first.")
        if a.state == "sending":
            if any(latest[key]["state"] != "accepted" for key in deps.split()):
                parser.error("Dependency not accepted yet.")
            if not a.account or a.job:
                parser.error("Specify the target account without a job ID before sending.")
            if any(row["account"] == a.account and row["state"] in {"sending", "running", "uncertain"}
                   for row in latest.values()):
                parser.error("Account already has active or unresolved work in this run.")
            account, job = a.account, None
        else:
            account, job = prev.get("account"), a.job or prev.get("job")
            if a.account or (a.job and (not account or prev.get("job") not in (None, a.job))):
                parser.error("Account or job mismatch.")
            if a.job and not prev.get("job") and any(row["job"] == a.job for row in rows):
                parser.error("Job ID belongs to an earlier attempt or another piece.")
            if a.state in {"running", "done"} and not job:
                parser.error("Missing Workbench job ID.")
            if a.state == "rejected" and job:
                parser.error("An acknowledged job cannot be marked unsent.")
        db.execute("INSERT INTO events(run,piece,state,account,job,deps) VALUES(?,?,?,?,?,?)",
                   (a.run, a.piece, a.state, account, job, deps))
    print(a.run, a.piece, a.state)

if __name__ == "__main__":
    main()
