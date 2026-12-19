"""릴리즈 노트 — CHANGELOG.md 와 1.99.0 이전 아카이브를 이어 읽는다."""
from app.routers import release_notes


def _patch(monkeypatch, tmp_path, *, archive: str | None):
    main = tmp_path / "CHANGELOG.md"
    main.write_text(
        "## [Unreleased]\n\n- 미공개\n\n## [1.100.0] - 2026-11-23\n\n### Added\n- 새 기능\n",
        encoding="utf-8",
    )
    monkeypatch.setattr(release_notes, "_CANDIDATE_PATHS", [main])
    paths = []
    if archive is not None:
        a = tmp_path / release_notes._ARCHIVE_NAME
        a.write_text(archive, encoding="utf-8")
        paths.append(a)
    monkeypatch.setattr(release_notes, "_ARCHIVE_CANDIDATE_PATHS", paths)


def test_reads_archive_after_recent(monkeypatch, tmp_path):
    _patch(monkeypatch, tmp_path, archive="# 아카이브\n\n## [1.99.0] - 2026-11-22\n\n### Fixed\n- 옛 버그\n")
    versions = [e["version"] for e in release_notes.list_release_notes()["entries"]]
    assert versions == ["1.100.0", "1.99.0"]


def test_missing_archive_keeps_recent(monkeypatch, tmp_path):
    _patch(monkeypatch, tmp_path, archive=None)
    versions = [e["version"] for e in release_notes.list_release_notes()["entries"]]
    assert versions == ["1.100.0"]


def test_repo_files_cover_all_releases():
    entries = release_notes.list_release_notes()["entries"]
    versions = [e["version"] for e in entries]
    assert versions[-1] == "1.0.0"
    assert len(versions) == len(set(versions))
