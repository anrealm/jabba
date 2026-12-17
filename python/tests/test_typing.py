"""The wiring of a @graph function is checked by a type checker like ordinary calls."""

import re
from pathlib import Path

import pytest

mypy_api = pytest.importorskip("mypy.api")

TYPING = Path(__file__).parent / "typecheck"


def _error_lines(path: Path) -> set[int]:
    out, err, _ = mypy_api.run(
        ["--follow-imports=silent", "--no-error-summary", "--no-incremental", str(path)]
    )
    assert not err, err
    errors = [line for line in out.splitlines() if ": error" in line]
    lines = set()
    for line in errors:
        match = re.match(r"(.+?):(\d+): error", line)
        assert match and Path(match.group(1)).name == path.name, f"unexpected mypy error: {line}"
        lines.add(int(match.group(2)))
    return lines


def test_correct_wiring_has_no_type_errors():
    assert _error_lines(TYPING / "wiring_ok.py") == set()


def test_wrong_wiring_is_a_type_error_on_exactly_the_marked_lines():
    path = TYPING / "wiring_bad.py"
    expected = {
        number
        for number, line in enumerate(path.read_text().splitlines(), start=1)
        if "# expect-error" in line
    }
    assert expected
    assert _error_lines(path) == expected
