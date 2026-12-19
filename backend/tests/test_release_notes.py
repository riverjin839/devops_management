"""릴리즈 노트 — CHANGELOG.md 와 옮겨 둔 아카이브(archive-*.md)를 함께 읽는다."""
from app.routers import release_notes

_MAIN = "## [Unreleased]\n\n- 미공개\n\n## [1.100.0] - 2026-11-23\n\n### Added\n- 새 기능\n"
_ARCHIVE = "# 아카이브\n\n## [1.99.0] - 2026-11-22\n\n### Fixed\n- 옛 버그\n"


def _versions() -> list[str]:
    return [e["version"] for e in release_notes.list_release_notes()["entries"]]


def _write_main(monkeypatch, tmp_path):
    main = tmp_path / "CHANGELOG.md"
    main.write_text(_MAIN, encoding="utf-8")
    monkeypatch.setattr(release_notes, "_CANDIDATE_PATHS", [main])


def test_reads_image_archive_dir(monkeypatch, tmp_path):
    _write_main(monkeypatch, tmp_path)
    (tmp_path / "changelog").mkdir()
    (tmp_path / "changelog" / "archive-v1.0-1.99.md").write_text(_ARCHIVE, encoding="utf-8")
    assert _versions() == ["1.100.0", "1.99.0"]


def test_reads_repo_archive_dir(monkeypatch, tmp_path):
    _write_main(monkeypatch, tmp_path)
    (tmp_path / "docs" / "changelog").mkdir(parents=True)
    (tmp_path / "docs" / "changelog" / "archive-v1.0-1.99.md").write_text(_ARCHIVE, encoding="utf-8")
    assert _versions() == ["1.100.0", "1.99.0"]


def test_without_archive_keeps_recent(monkeypatch, tmp_path):
    _write_main(monkeypatch, tmp_path)
    assert _versions() == ["1.100.0"]


def test_repo_files_cover_all_releases():
    versions = _versions()
    assert versions[-1] == "1.0.0"
    assert len(versions) == len(set(versions))
