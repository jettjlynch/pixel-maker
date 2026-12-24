"""The package, Mac app, command line and changelog must agree on the version."""

import plistlib
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_release_versions_agree():
    pyproject = (ROOT / "pyproject.toml").read_text()
    version = re.search(r'^version = "([^"]+)"', pyproject, re.M)[1]
    plist = plistlib.loads((ROOT / "app/Info.plist").read_bytes())
    changelog = (ROOT / "CHANGELOG.md").read_text()
    cli = subprocess.run(
        [sys.executable, "-m", "pixel_maker", "--version"],
        capture_output=True,
        text=True,
        check=True,
    )
    assert plist["CFBundleShortVersionString"] == version
    assert re.search(r"^## (\S+)", changelog, re.M)[1] == version
    assert cli.stdout.strip() == version
