"""Run the Pages staging step on a copy of web/ and check what it would publish."""

import re
import shutil
import subprocess
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WORKFLOW = ROOT / ".github/workflows/pages.yml"


class LocalFiles(HTMLParser):
    """Collect the relative files an HTML page loads."""

    def __init__(self, html):
        super().__init__()
        self.paths = []
        self.feed(html)

    def handle_starttag(self, tag, attrs):
        for key, value in attrs:
            if key in ("src", "href") and value and not re.match(r"\w+:|//|#", value):
                self.paths.append(value)


def stage_command():
    step = WORKFLOW.read_text().split("- name: Stage only the public app\n", 1)[1]
    script = step.split("run: |\n", 1)[1].split("      - uses:", 1)[0]
    return "\n".join(line.strip() for line in script.splitlines())


def files_in(folder):
    return {p.relative_to(folder) for p in folder.rglob("*") if p.is_file()}


def test_pages_publishes_every_web_file(tmp_path):
    web = tmp_path / "web"
    shutil.copytree(ROOT / "web", web, ignore=shutil.ignore_patterns("_bak"))
    (web / "assets").mkdir()
    (web / "assets/nested.bin").write_bytes(b"nested")
    expected = files_in(web)
    (web / "_bak").mkdir()
    (web / "_bak/old.js").write_text("not public")

    subprocess.run(["bash", "-euc", stage_command()], cwd=tmp_path, check=True)

    public = tmp_path / "public"
    assert files_in(public) == expected
    loaded = LocalFiles((public / "index.html").read_text()).paths
    assert "app.js" in loaded
    assert [path for path in loaded if not (public / path).is_file()] == []
