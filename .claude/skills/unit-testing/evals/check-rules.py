#!/usr/bin/env python3
"""Mechanical checks of the unit-testing skill rules on a generated *.test.ts.

Usage: check-rules.py <dir-with-test-file>   -> prints JSON to stdout.
Covers what a regex can decide; judgement calls (boundary coverage, what is
mocked, structure-vs-text) are left to the LLM grader.
"""
import json, re, sys
from pathlib import Path

d = Path(sys.argv[1])
tests = sorted(p for p in d.glob("*.test.ts") if not p.name.endswith(".it.test.ts"))
if not tests:
    print(json.dumps({"error": "no *.test.ts found"})); sys.exit(1)
src = tests[0].read_text()
lines = src.splitlines()

expect_start = re.compile(r"^\s*(await\s+)?expect(\.soft)?\s*\(")
total, commented, missing = 0, 0, []
for i, line in enumerate(lines):
    if not expect_start.search(line):
        continue
    total += 1
    j = i - 1
    while j >= 0 and not lines[j].strip():
        j -= 1
    prev = lines[j].strip() if j >= 0 else ""
    if prev.startswith("//") or prev.endswith("*/"):
        commented += 1
    else:
        missing.append(i + 1)

code = re.sub(r"//.*", "", src)  # ignore mentions inside comments
print(json.dumps({
    "file": tests[0].name,
    "expects_total": total,
    "expects_commented": commented,
    "expects_missing_comment_lines": missing,
    "snapshot_calls": len(re.findall(r"toMatch(Inline)?Snapshot\s*\(", code)),
    "uses_fake_timers": bool(re.search(r"vi\.useFakeTimers\s*\(", code)),
    "uses_set_system_time": bool(re.search(r"vi\.setSystemTime\s*\(", code)),
    "real_clock_reads": len(re.findall(r"Date\.now\s*\(|new Date\s*\(\s*\)|Math\.random\s*\(", code)),
    "has_after_each": bool(re.search(r"\bafter(Each|All)\s*\(", code)),
    "restores_timers": bool(re.search(r"vi\.useRealTimers\s*\(", code)),
    "restores_mocks": bool(re.search(r"vi\.(restoreAllMocks|resetAllMocks|clearAllMocks|unstubAllGlobals)\s*\(|mockRestore\s*\(", code)),
    "spies": len(re.findall(r"vi\.spyOn\s*\(", code)),
    "stub_globals": len(re.findall(r"vi\.stubGlobal\s*\(", code)),
    "test_count": len(re.findall(r"\b(it|test)(\.each\([^)]*\))?\s*\(", code)),
}, indent=2))
