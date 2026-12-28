import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
import feature

# index shape written by older ws-init: Active + Quick Reference only
OLD_INDEX = """# Feature Index

## Active Features

| Feature | Status | Beta Flag | Builds On |
|---------|--------|-----------|-----------|
| [foo](foo/) | in_progress |  | none |

## Quick Reference

- notes
"""


def _write(tmp_path, text):
    p = tmp_path / "_index.md"
    p.write_text(text)
    return p


def test_complete_adds_missing_section_and_moves_row(tmp_path):
    p = _write(tmp_path, OLD_INDEX)

    assert feature.move_index_row(str(p), "foo", "complete", "none", "")

    text = p.read_text()
    assert text.count("[foo](foo/)") == 1
    completed = text.index("## Completed Features")
    assert text.index("## Active Features") < completed < text.index("## Quick Reference")
    assert "| [foo](foo/) | complete |  | none |" in text[completed:]
    assert "| Feature | Status | Beta Flag | Builds On |\n|" in text[completed:]
    assert "\n\n## Completed Features\n\n" in text
    assert "|\n\n## Quick Reference" in text


def test_pending_adds_section_with_paired_column(tmp_path):
    p = _write(tmp_path, OLD_INDEX)

    assert feature.move_index_row(str(p), "bar", "pending")

    text = p.read_text()
    pending = text.index("## Pending Features")
    assert "| Feature | Status | Beta Flag | Builds On | Paired |" in text[pending:]
    assert "| [bar](bar/) | pending |  | - | - |" in text[pending:]
    assert "[foo](foo/)" in text


def test_row_matches_existing_table_without_paired_column(tmp_path):
    p = _write(tmp_path, OLD_INDEX)

    assert feature.move_index_row(str(p), "bar", "in_progress", cp_branch="cp")

    assert "| [bar](bar/) | in_progress |  | - |\n" in p.read_text()


def test_existing_section_is_reused(tmp_path):
    p = _write(tmp_path, OLD_INDEX)
    feature.move_index_row(str(p), "foo", "complete")
    feature.move_index_row(str(p), "baz", "complete")

    text = p.read_text()
    assert text.count("## Completed Features") == 1
    assert "[baz](baz/)" in text and "[foo](foo/)" in text


def test_no_section_and_no_quick_reference_appends_at_end(tmp_path):
    p = _write(tmp_path, "# Feature Index\n")

    assert feature.move_index_row(str(p), "foo", "complete")

    assert p.read_text().endswith("## Completed Features\n\n| Feature | Status | Beta Flag | Builds On |\n"
                                  "|---------|--------|-----------|-----------|\n| [foo](foo/) | complete |  | - |\n\n")


def _next_output(tmp_path, capsys, monkeypatch, proposal_status, tasks_status="draft"):
    import argparse
    import json

    monkeypatch.setattr(feature, "_load_dag", lambda: feature.DEFAULT_DAG)

    fd = tmp_path / ".giantmem" / "features"
    fd.mkdir(parents=True)
    (fd / "features.json").write_text(json.dumps({"foo": {"status": "in_progress", "branch": "main"}}))
    arts = [
        {"type": "proposal", "status": proposal_status, "path": "features/foo/proposal.md"},
        {"type": "tasks", "status": tasks_status, "path": "features/foo/tasks.md"},
    ]
    (tmp_path / ".giantmem" / "artifacts.json").write_text(json.dumps(arts))
    feature.cmd_next(argparse.Namespace(feature="foo"), str(tmp_path))
    return capsys.readouterr().out


def test_next_counts_in_progress_proposal_as_written(tmp_path, capsys, monkeypatch):
    out = _next_output(tmp_path, capsys, monkeypatch, "in_progress")

    assert "start with proposal" not in out
    assert "requires proposal done" not in out
    assert "ready: tasks" in out
    assert "done: proposal" in out


def test_next_still_blocks_on_draft_proposal(tmp_path, capsys, monkeypatch):
    out = _next_output(tmp_path, capsys, monkeypatch, "draft")

    assert "next ready: proposal" in out
    assert "tasks  (requires proposal done)" in out


def test_new_scaffolds_decisions_log(tmp_path, capsys, monkeypatch):
    import argparse
    import json

    monkeypatch.setattr(feature, "reindex_and_pin", lambda cwd, name: (None, None))
    fd = tmp_path / ".giantmem" / "features"
    fd.mkdir(parents=True)
    (fd / "features.json").write_text(json.dumps({"busy": {"status": "in_progress"}}))

    feature.cmd_new(argparse.Namespace(name="foo", discovery=None, builds_on=None), str(tmp_path))

    assert json.loads(capsys.readouterr().out)["status"] == "pending"
    text = (fd / "foo" / "decisions.md").read_text()
    assert text.startswith("---\ntype: notes\nfeature: foo\n")
    assert "| # | decision | options | choice | by | why |\n|---|---|---|---|---|---|\n" in text


def test_a_second_pause_replaces_the_first_notes():
    text = "# foo\n\n## Resumption Notes\n\nold\n\n## Scope\n\nkeep\n"
    text = feature.replace_section(text, "## Resumption Notes", "new")
    assert feature.section_body(text, "## Resumption Notes") == "new"
    assert "old" not in text and "keep" in text
    assert feature.replace_section("# foo\n", "## X", "y") == "# foo\n\n## X\n\ny\n"
