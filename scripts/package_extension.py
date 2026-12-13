"""Build the same store-ready package on a developer machine and in CI."""
import argparse
import hashlib
import json
from pathlib import Path
import re
from zipfile import ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "src"
OUTPUT = ROOT / "dist"


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def check(ok, message):
    if not ok:
        raise SystemExit(message)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--tag", help="Require a matching vX.Y.Z release tag")
    args = parser.parse_args()
    manifest = read_json(SOURCE / "manifest.json")
    version = manifest["version"]
    check(re.fullmatch(r"\d+\.\d+\.\d+", version), "Expected a stable version")
    check(manifest["manifest_version"] == 3, "Expected Manifest V3")
    check(version == read_json(ROOT / "package.json")["version"], "Version mismatch")
    if args.tag:
        check(args.tag == "v" + version, "Tag does not match the manifest")
    log = (ROOT / "CHANGELOG.md").read_text(encoding="utf-8")
    notes = re.search(rf"^## \[{re.escape(version)}\] - \d{{4}}-\d{{2}}-\d{{2}}\n(.*?)(?=^## |\Z)", log, re.M | re.S)
    check(notes and notes[1].strip(), "Missing versioned release notes")

    files = {"manifest.json": SOURCE / "manifest.json"}
    for pattern in ("_locales/*/messages.json", "assets/icons/*.png", "background/*.js",
                    "options/*.js", "options/*.html", "options/*.css", "popup/*.js",
                    "popup/*.html", "popup/*.css", "utils/*.js"):
        for path in SOURCE.glob(pattern):
            check(not path.is_symlink() and path.resolve().is_relative_to(SOURCE), "Invalid source path")
            files[path.relative_to(SOURCE).as_posix()] = path
    for name in (manifest["background"]["service_worker"], manifest["options_ui"]["page"],
                 manifest["action"]["default_popup"], *manifest["icons"].values(),
                 *manifest["action"]["default_icon"].values()):
        check(name in files, f"Missing extension resource: {name}")
    for locale in ("zh_CN", "en"):
        messages = read_json(files[f"_locales/{locale}/messages.json"])
        for key in ("extensionName", "extTitle", "popupTitle", "optionsTitle", "extensionDescription"):
            label = messages[key]["message"]
            check(label and not re.search(r"preview|预览版", label, re.I), f"Invalid release label: {key}")
        check(len(messages["extensionDescription"]["message"]) <= 132, "Summary too long")

    OUTPUT.mkdir(exist_ok=True)
    package = OUTPUT / f"qingniao-{version}.zip"
    # Fixed timestamps, sorted paths, and stored entries make the SHA-256 reproducible.
    with ZipFile(package, "w") as archive:
        for name, path in sorted(files.items()):
            entry = ZipInfo(name)
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, path.read_bytes())
    with ZipFile(package) as archive:
        check(archive.testzip() is None, "ZIP integrity check failed")
        check(archive.namelist() == sorted(files), "Unexpected package contents")
        check(json.loads(archive.read("manifest.json")) == manifest, "Invalid root manifest")
    digest = hashlib.sha256(package.read_bytes()).hexdigest()
    checksum = f"{digest}  {package.name}"
    package.with_suffix(".zip.sha256").write_text(checksum + "\n", encoding="ascii")
    (OUTPUT / "release-notes.md").write_text(notes[1].strip() + "\n", encoding="utf-8")
    print(f"{len(files)} files in {package.relative_to(ROOT)}")
    print(checksum)


if __name__ == "__main__":
    main()
