"""GitLab REST v4 중 PEP 가 쓰는 부분만 흉내 내는 가짜 서버(httpx 전송 계층)."""
from __future__ import annotations

import hashlib
import json
from datetime import datetime, timedelta, timezone
from urllib.parse import unquote

import httpx

from app.services.gitlab_sync.files import blob


class FakeGitlab:
    def __init__(self) -> None:
        self.blobs: dict[str, str] = {}
        self.commits: dict[str, dict] = {}
        self.branches: dict[str, str] = {}
        self.mrs: list[dict] = []
        self.approved: dict[int, list[dict]] = {}
        self.pushed: dict[int, str] = {}
        self.protected: list[str] = []
        self.down = False
        self.calls: list[str] = []
        self.now = datetime(2026, 1, 1, tzinfo=timezone.utc)

    # ── 사람이 GitLab 에서 하는 일 ──
    def tick(self) -> str:
        self.now += timedelta(minutes=1)
        return self.now.isoformat().replace("+00:00", "Z")

    def files(self, ref: str) -> dict[str, str]:
        return {p: self.blobs[s] for p, s in self.commits[self.branches.get(ref, ref)]["tree"].items()}

    def write(self, branch: str, files: dict[str, str | None], title: str, parent: str | None = None, extra: str | None = None) -> str:
        parent = parent or self.branches.get(branch)
        tree = dict(self.commits[parent]["tree"]) if parent else {}
        for path, content in files.items():
            if content is None:
                del tree[path]
            else:
                tree[path] = blob(content)
                self.blobs[tree[path]] = content
        at = self.tick()
        sha = hashlib.sha1(f"{parent}{extra}{sorted(tree.items())}{title}{at}".encode()).hexdigest()
        self.commits[sha] = {"id": sha, "short_id": sha[:8], "title": title.splitlines()[0], "message": title, "parent": parent, "tree": tree,
                             "author_name": "bot", "committed_date": at}
        self.branches[branch] = sha
        for m in self.mrs:
            if m["source_branch"] == branch and m["state"] == "opened":
                m["sha"], self.pushed[m["iid"]] = sha, at
        return sha

    def open(self, source: str, target: str, title: str, author: str = "pep-bot", description: str = "") -> dict:
        iid = len(self.mrs) + 1
        self.pushed[iid] = self.tick()
        m = {"iid": iid, "title": title, "description": description, "state": "opened", "source_branch": source, "target_branch": target,
             "sha": self.branches[source], "author": {"username": author}, "web_url": f"https://gitlab.test/mr/{iid}", "merge_commit_sha": None,
             "squash_commit_sha": None, "merged_at": None, "updated_at": self.pushed[iid]}
        self.mrs.insert(0, m)
        return m

    def approve(self, iid: int, user: str) -> None:
        self.approved.setdefault(iid, []).append({"user": {"username": user}, "approved_at": self.tick()})

    def merge(self, iid: int) -> str:
        m = next(m for m in self.mrs if m["iid"] == iid)
        src, target = self.commits[m["sha"]], m["target_branch"]
        base = self.commits[src["parent"]]["tree"]
        tree = self.commits[self.branches[target]]["tree"]
        changed = {p: (self.blobs[src["tree"][p]] if p in src["tree"] else None) for p in {*base, *src["tree"]} if base.get(p) != src["tree"].get(p)}
        sha = self.write(target, {p: c for p, c in changed.items() if c is not None or p in tree}, f"Merge branch '{m['source_branch']}'", extra=m["sha"])
        m.update(state="merged", merge_commit_sha=sha, merged_at=self.tick())
        self.branches.pop(m["source_branch"], None)
        return sha

    # ── 서버 ──
    def transport(self) -> httpx.MockTransport:
        return httpx.MockTransport(self._handle)

    def _handle(self, req: httpx.Request) -> httpx.Response:
        if self.down:
            raise httpx.ConnectError("no route to host")
        if req.headers["PRIVATE-TOKEN"] != "glpat-good":
            return httpx.Response(401, json={"message": "401 Unauthorized"})
        path = unquote(req.url.raw_path.decode().split("?")[0]).removeprefix("/api/v4")
        self.calls.append(f"{req.method} {path}")
        if path == "/personal_access_tokens/self":
            return httpx.Response(200, json={"expires_at": "2027-06-30"})
        if path.startswith("/groups/"):
            if path != "/groups/platform/projects":
                return httpx.Response(404, json={"message": "404 Group Not Found"})
            return httpx.Response(200, json=[{"path_with_namespace": p} for p in ("platform/pep-config", "platform/edge/pep-edge")])
        for name in ("/projects/platform/pep-config", "/projects/platform/edge/pep-edge", "/projects/42"):
            path = path.removeprefix(name)
        got = self._route(req.method, path, dict(req.url.params), json.loads(req.content or b"{}"))
        if isinstance(got, httpx.Response):
            return got
        return httpx.Response(404, json={"message": "404 Not Found"}) if got is None else httpx.Response(200, json=got)

    def _route(self, method: str, path: str, q: dict, body: dict):
        if path in ("", "/"):
            return {"default_branch": next(iter(self.branches), None), "empty_repo": not self.branches, "path_with_namespace": "platform/pep-config",
                    "web_url": "https://gitlab.test/platform/pep-config",
                    "permissions": {"project_access": {"access_level": 40}, "group_access": None}}
        page = lambda rows: rows[(int(q.get("page", 1)) - 1) * int(q.get("per_page", 20)):][:int(q.get("per_page", 20))]  # noqa: E731
        part = path.split("/")[1:]
        if path == "/protected_branches":
            self.protected.append(body["name"])
            return {}
        if path == "/repository/tree":
            sha, under = self.branches.get(q["ref"], q["ref"]), q.get("path", "")
            rows = [{"path": p, "id": s, "type": "blob"} for p, s in sorted(self.commits[sha]["tree"].items()) if not under or p.startswith(under + "/")]
            return page(rows) if rows or not under else None
        if path == "/repository/branches" and method == "POST":
            self.branches[body["branch"]] = body["ref"]
            return {"name": body["branch"]}
        if path.startswith("/repository/branches/"):
            sha = self.branches.get(path.removeprefix("/repository/branches/"))
            return {"commit": {"id": sha}} if sha else None
        if part[:2] == ["repository", "commits"] and part[3:] == ["refs"]:
            def has(tip: str | None) -> bool:
                while tip and tip != part[2]:
                    tip = self.commits[tip]["parent"]
                return bool(tip)
            return page([{"type": "branch", "name": b} for b, tip in self.branches.items() if has(tip)])
        if part[0] == "merge_requests" and len(part) == 2:
            return next((m for m in self.mrs if m["iid"] == int(part[1])), None)
        if part[0] == "merge_requests" and part[2:] == ["merge"]:
            m = next(m for m in self.mrs if m["iid"] == int(part[1]))
            if m["state"] != "opened" or m["sha"] != body["sha"]:
                return httpx.Response(409, json={"message": "SHA does not match HEAD of source branch"})
            self.merge(m["iid"])
            return m
        if part[:2] == ["repository", "blobs"]:
            return httpx.Response(200, content=self.blobs[part[2]].encode()) if part[2] in self.blobs else None
        if path == "/repository/commits" and method == "POST":
            return self._commit(body)
        if path == "/repository/commits":
            out, sha = [], self.branches.get(q["ref_name"], q["ref_name"])
            while sha:
                out.append({k: v for k, v in self.commits[sha].items() if k not in ("tree", "parent")})
                sha = self.commits[sha]["parent"]
            return page(out)
        if part[:2] == ["repository", "commits"] and part[3:] == ["merge_requests"]:
            return [m for m in self.mrs if part[2] in (m["sha"], m["merge_commit_sha"])]
        if path == "/merge_requests" and method == "POST":
            return self.open(body["source_branch"], body["target_branch"], body["title"], description=body["description"])
        if path == "/merge_requests":
            return page([m for m in self.mrs if m["target_branch"] == q["target_branch"] and q["state"] in ("all", m["state"])])
        if part[0] == "merge_requests" and part[2] == "approvals":
            return {"approved_by": self.approved.get(int(part[1]), [])}
        if part[0] == "merge_requests" and part[2] == "versions":
            return [{"created_at": self.pushed[int(part[1])]}]
        raise AssertionError(f"가짜 GitLab 에 없는 호출: {method} {path}")

    def _commit(self, body: dict):
        start = body.get("start_sha") or self.branches.get(body.get("start_branch") or body["branch"])
        if body["branch"] in self.protected or (body["branch"] in self.branches and not body.get("force")):
            return httpx.Response(400, json={"message": "You are not allowed to push into this branch"})
        tree, files = self.commits[start]["tree"] if start else {}, {}
        for a in body["actions"]:
            if (a["file_path"] in tree) != (a["action"] != "create"):
                return httpx.Response(400, json={"message": f"{a['action']} 할 수 없음: {a['file_path']}"})
            files[a["file_path"]] = a.get("content") if a["action"] != "delete" else None
        return {"id": self.write(body["branch"], files, body["commit_message"], parent=start)}
