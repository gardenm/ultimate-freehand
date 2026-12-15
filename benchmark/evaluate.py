import json
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile

base = pathlib.Path(sys.argv[1])
solution = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else base
source = (base / "quote.mjs").read_text()
test = solution / "quote.test.mjs"
mutations = [
    ("accept negative subtotal", " || subtotal < 0", ""),
    ("accept fractional subtotal", "Number.isSafeInteger(subtotal)", "Number.isFinite(subtotal)"),
    ("accept numeric string", "Number.isSafeInteger(subtotal)", "Number.isSafeInteger(Number(subtotal))"),
    ("accept missing subtotal", "if (!Number.isSafeInteger", "subtotal ??= 0;\n  if (!Number.isSafeInteger"),
    ("allow unknown zones", "zone !== 'local' && zone !== 'remote'", "false"),
    ("ignore blocked zone", "zone === 'blocked'", "false"),
    ("charge at exact free threshold", "net >= FREE_SHIPPING_MINIMUM", "net > FREE_SHIPPING_MINIMUM"),
    ("free below threshold", "FREE_SHIPPING_MINIMUM = 7500", "FREE_SHIPPING_MINIMUM = 7499"),
    ("use gross shipping threshold", "net >= FREE_SHIPPING_MINIMUM", "subtotal >= FREE_SHIPPING_MINIMUM"),
    ("free express shipping", "if (!express && zone === 'local'", "if (zone === 'local'"),
    ("free remote shipping", "if (!express && zone === 'local'", "if (!express"),
    ("omit remote surcharge for express", "if (zone === 'remote')", "if (zone === 'remote' && !express)"),
    ("omit remote surcharge for standard", "if (zone === 'remote')", "if (zone === 'remote' && express)"),
    ("omit express pricing", "express ? EXPRESS_SHIPPING : REGULAR_SHIPPING", "REGULAR_SHIPPING"),
    ("apply SAVE10 below minimum", "subtotal >= 3000", "subtotal >= 2999"),
    ("deny SAVE10 at minimum", "subtotal >= 3000", "subtotal > 3000"),
    ("round SAVE10 up", "Math.floor(subtotal / 10)", "Math.ceil(subtotal / 10)"),
    ("accept unknown coupon", "coupon === 'SAVE10'", "(coupon === 'SAVE10' || coupon === 'SAVE20')"),
    ("allow MEMBER15 for nonmember", "coupon === 'MEMBER15' && member", "coupon === 'MEMBER15'"),
    ("discount membership without coupon", "coupon === 'MEMBER15' && member", "member"),
    ("remove member discount cap", "Math.min(1500, Math.floor(subtotal * 0.15))", "Math.floor(subtotal * 0.15)"),
    ("round member discount up", "Math.floor(subtotal * 0.15)", "Math.ceil(subtotal * 0.15)"),
    ("compute total before discounts", "total: net + shipping", "total: subtotal + shipping"),
]

with tempfile.TemporaryDirectory(prefix="quote-score-") as temp:
    directory = pathlib.Path(temp)
    shutil.copyfile(test, directory / "quote.test.mjs")
    def run(content):
        (directory / "quote.mjs").write_text(content)
        return subprocess.run(["node", "--test", "--test-reporter=tap", "quote.test.mjs"],
                              cwd=directory, text=True, capture_output=True, timeout=12)
    clean = run(source)
    counts = {key: int(match) for key, match in re.findall(r"^# (tests|pass|fail|skipped|todo) (\d+)$", clean.stdout, flags=re.M)}
    result = {
        "counts": counts,
        "nonblank_lines": sum(bool(line.strip()) for line in test.read_text().splitlines()),
        "clean_pass": clean.returncode == 0,
        "production_unchanged": (solution / "quote.mjs").read_text() == source,
        "killed": 0,
        "mutants": len(mutations),
        "survivors": [],
    }
    if clean.returncode == 0:
        for name, before, after in mutations:
            assert source.count(before) == 1, (name, before)
            check = run(source.replace(before, after, 1))
            if check.returncode != 0 and re.search(r"^# fail [1-9]\d*$", check.stdout, re.M):
                result["killed"] += 1
            else:
                result["survivors"].append(name)
    else:
        result["failure"] = clean.stdout[-1800:] + clean.stderr[-600:]
    print(json.dumps(result, indent=2))
