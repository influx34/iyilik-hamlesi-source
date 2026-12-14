#!/usr/bin/env python3
"""Keep every distributed İyilik Hamlesi rulebook in sync with src/data.json.

The game cards and v1.4 engine are NOT regenerated or modified here.
Usage:
  python3 scripts/sync_rules.py --check
  python3 scripts/sync_rules.py --write
"""
from __future__ import annotations
import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "src" / "data.json"


def pretty_json(value: object) -> str:
    return json.dumps(value, indent=2, ensure_ascii=False) + "\n"


def markdown(sections: list[dict]) -> str:
    lines = ["# İyilik Hamlesi — Oyun Kuralları", "", "2–8 oyuncu · 7–13 yaş", ""]
    for section in sections:
        lines += ["## " + section["title"], ""]
        blocks = section["blocks"]
        for index, block in enumerate(blocks):
            kind = block["type"]
            if kind == "bullet":
                lines.append("- " + block["text"])
                if index + 1 == len(blocks) or blocks[index + 1]["type"] != "bullet":
                    lines.append("")
            elif kind == "table":
                rows = block["rows"]
                lines.append("| " + " | ".join(rows[0]) + " |")
                lines.append("| " + " | ".join("---" for _ in rows[0]) + " |")
                for row in rows[1:]:
                    lines.append("| " + " | ".join(row) + " |")
                lines.append("")
            elif kind == "h3":
                lines += ["### " + block["text"], ""]
            else:
                lines += [block["text"], ""]
    return "\n".join(lines).rstrip() + "\n"


def generated_files() -> dict[Path, str]:
    source = json.loads(SOURCE.read_text(encoding="utf-8"))
    rules = source["rules"]
    return {
        ROOT / "docs" / "Iyilik_Hamlesi_Kural_Kitapcigi_v1_4.md": markdown(rules),
        ROOT / "online" / "public" / "rules.json": pretty_json({"sections": rules}),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--check", action="store_true", help="Fail if copies differ")
    group.add_argument("--write", action="store_true", help="Regenerate copies")
    args = parser.parse_args()
    outdated = []
    for path, target in generated_files().items():
        relative = path.relative_to(ROOT)
        actual = path.read_text(encoding="utf-8") if path.exists() else None
        if actual == target:
            print(f"OK: {relative}")
        elif args.check:
            outdated.append(str(relative))
            print(f"OUT OF SYNC: {relative}", file=sys.stderr)
        else:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(target, encoding="utf-8")
            print(f"UPDATED: {relative}")
    if outdated:
        print("Run python3 scripts/sync_rules.py --write and commit the results.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
