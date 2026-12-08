"""link_instance mirrors enabled plugs' pages and dbt models into gitignored places and writes the web's
generated instance file. It owns only what it marked (.ons-plug), so core routes are never touched."""
from __future__ import annotations

import dataclasses
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

from link_instance import link  # noqa: E402

from api.instance import DEFAULT, load_instance  # noqa: E402
from api.plugs import load_plugs  # noqa: E402

FIXTURE = Path(__file__).parent / "fixtures" / "instance"
APP = Path("web/app/(app)")


def _root(tmp_path: Path) -> Path:
    root = tmp_path / "repo"
    (root / APP / "habits").mkdir(parents=True)
    (root / APP / "habits" / "page.tsx").write_text("core habits")
    for d in ("web/lib", "dbt/models", "dbt/seeds"):
        (root / d).mkdir(parents=True)
    return root


def _inst(path: Path = FIXTURE, plugs=("hello",), **kw):
    return dataclasses.replace(DEFAULT, path=path, plugs=plugs, site_name="Test ONS", **kw)


def _link(root, inst):
    return link(root, inst, load_plugs(inst)[0])


def test_hello_page_and_model_are_mirrored(tmp_path):
    root = _root(tmp_path)
    report = _link(root, _inst())
    assert (root / APP / "hello" / "page.tsx").exists()
    assert (root / APP / "hello" / ".ons-plug").read_text().strip() == "hello"
    assert (root / "dbt/models/plugs/hello/brief_ctx_hello.sql").exists()
    assert report.mirrored == ["hello"]


def test_generated_ts_lists_plug_nav(tmp_path):
    root = _root(tmp_path)
    _link(root, _inst())
    ts = (root / "web/lib/instance.generated.ts").read_text()
    assert '"href": "/hello"' in ts
    assert 'siteName: "Test ONS"' in ts


def test_no_instance_writes_empty_generated_ts(tmp_path):
    root = _root(tmp_path)
    link(root, DEFAULT, [])
    ts = (root / "web/lib/instance.generated.ts").read_text()
    assert "PLUG_NAV: PlugNav[] = []" in ts
    assert 'siteName: "ONS"' in ts


def test_disabling_a_plug_removes_its_mirrors(tmp_path):
    root = _root(tmp_path)
    _link(root, _inst())
    report = _link(root, _inst(plugs=()))
    assert not (root / APP / "hello").exists()
    assert not (root / "dbt/models/plugs/hello").exists()
    assert report.removed == ["hello"]


def test_plug_page_cannot_replace_a_core_route(tmp_path):
    inst_dir = tmp_path / "inst"
    shutil.copytree(FIXTURE / "plugs" / "hello", inst_dir / "plugs" / "hello")
    (inst_dir / "plugs/hello/web/pages/hello").rename(inst_dir / "plugs/hello/web/pages/habits")
    manifest = inst_dir / "plugs/hello/plug.yaml"
    manifest.write_text(manifest.read_text().replace("pages: [hello]", "pages: [habits]"))
    root = _root(tmp_path)
    report = _link(root, _inst(path=inst_dir))
    assert report.refused == ["habits"]
    assert (root / APP / "habits" / "page.tsx").read_text() == "core habits"
    assert not (root / APP / "habits" / ".ons-plug").exists()


def test_relink_is_idempotent(tmp_path, monkeypatch):
    monkeypatch.setenv("ONS_INSTANCE_DIR", str(FIXTURE))
    load_instance.cache_clear()
    root = _root(tmp_path)
    first = _link(root, load_instance())
    second = _link(root, load_instance())
    load_instance.cache_clear()
    assert second.mirrored == first.mirrored and second.removed == []
    check = subprocess.run([sys.executable, str(ROOT / "scripts/link_instance.py"), "--check", "--root", str(root)],
                           capture_output=True, text=True)
    assert check.returncode == 0, check.stdout + check.stderr


def test_check_reports_pending_changes(tmp_path, monkeypatch):
    root = _root(tmp_path)
    monkeypatch.setenv("ONS_INSTANCE_DIR", str(FIXTURE))
    check = subprocess.run([sys.executable, str(ROOT / "scripts/link_instance.py"), "--check", "--root", str(root)],
                           capture_output=True, text=True)
    assert check.returncode == 1
    assert not (root / APP / "hello").exists()


def test_gitignore_block_lists_mirrored_routes(tmp_path):
    root = _root(tmp_path)
    (root / APP / ".gitignore").write_text("# header kept\n# ons-plug begin\n# ons-plug end\n")
    _link(root, _inst())
    text = (root / APP / ".gitignore").read_text()
    assert text.startswith("# header kept\n")
    assert "# ons-plug begin\n/hello/\n# ons-plug end" in text
    _link(root, _inst(plugs=()))
    assert "/hello/" not in (root / APP / ".gitignore").read_text()


def test_brief_ctx_macro_lists_plug_context_models(tmp_path):
    root = _root(tmp_path)
    _link(root, _inst())
    macro = (root / "dbt/macros/plugs/brief_ctx_plug_models.sql").read_text()
    assert "{% macro brief_ctx_plug_models() %}" in macro
    assert "return(['brief_ctx_hello'])" in macro


def test_brief_ctx_macro_is_empty_without_plugs(tmp_path):
    root = _root(tmp_path)
    link(root, DEFAULT, [])
    assert "return([])" in (root / "dbt/macros/plugs/brief_ctx_plug_models.sql").read_text()


def _broken_instance(tmp_path: Path) -> Path:
    inst = tmp_path / "inst"
    shutil.copytree(FIXTURE, inst)
    (inst / "instance.yaml").write_text("plugs: [hello, broken]\n")
    (inst / "plugs/broken").mkdir()
    (inst / "plugs/broken/plug.yaml").write_text("name: [unclosed")
    return inst


def test_broken_plug_does_not_fail_a_build(tmp_path, monkeypatch):
    """npm's prebuild runs this: one broken plug must not block deploying the site."""
    root = _root(tmp_path)
    monkeypatch.setenv("ONS_INSTANCE_DIR", str(_broken_instance(tmp_path)))
    proc = subprocess.run([sys.executable, str(ROOT / "scripts/link_instance.py"), "--root", str(root)],
                          capture_output=True, text=True)
    assert proc.returncode == 0, proc.stdout + proc.stderr
    assert "plug broken skipped" in proc.stdout
    assert (root / APP / "hello" / "page.tsx").exists()


def test_strict_reports_a_broken_plug(tmp_path, monkeypatch):
    """The daily sync runs --strict, so a broken plug shows as a failed step in health.txt."""
    root = _root(tmp_path)
    monkeypatch.setenv("ONS_INSTANCE_DIR", str(_broken_instance(tmp_path)))
    proc = subprocess.run([sys.executable, str(ROOT / "scripts/link_instance.py"), "--root", str(root), "--strict"],
                          capture_output=True, text=True)
    assert proc.returncode == 1


def test_linking_plugs_leaves_the_checkout_clean(tmp_path):
    """Production deploys with `git pull --ff-only`, so linking must never modify a tracked file."""
    root = _root(tmp_path)
    shutil.copy2(ROOT / ".gitignore", root / ".gitignore")
    routes_ignore = APP / ".gitignore"
    if subprocess.run(["git", "ls-files", "--error-unmatch", str(routes_ignore)], cwd=ROOT,
                      capture_output=True).returncode == 0:
        shutil.copy2(ROOT / routes_ignore, root / routes_ignore)   # tracked in the repo: track it here too
    git = ["git", "-c", "user.name=t", "-c", "user.email=t@t"]
    subprocess.run(git + ["init", "-q"], cwd=root, check=True)
    subprocess.run(git + ["add", "-A"], cwd=root, check=True)
    subprocess.run(git + ["commit", "-qm", "base"], cwd=root, check=True)
    _link(root, _inst())
    assert (root / APP / "hello" / "page.tsx").exists()
    status = subprocess.run(["git", "status", "--porcelain"], cwd=root, capture_output=True, text=True).stdout
    assert status == "", status
