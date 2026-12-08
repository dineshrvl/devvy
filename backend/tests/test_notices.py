"""The licence check of scripts/notices.py: the GPL family is found in every spelling, and a dual
licence passes only through a permissive choice."""
import importlib.util
from pathlib import Path

import pytest

_spec = importlib.util.spec_from_file_location("notices", Path(__file__).resolve().parent.parent / "scripts" / "notices.py")
notices = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(notices)


@pytest.mark.parametrize("lic", [
    "GPL-3.0-only", "LGPL-2.1-or-later", "AGPL-3.0", "GPLv3", "LGPLv2+",
    "GNU General Public License v3 (GPLv3)", "GNU General Public License v2 or later (GPLv2+)",
    "gnu lesser general public license", "GNU Affero General Public License v3", "GNU Library or Lesser General Public License (LGPL)",
    "SSPL-1.0", "Server Side Public License",
])
def test_the_gpl_family_is_found_in_every_spelling(lic):
    assert notices.copyleft(lic)
    assert not notices.acceptable(lic)


@pytest.mark.parametrize("lic", ["MIT", "Apache-2.0", "BSD License", "MIT License; Python Software Foundation License", "MPL-2.0"])
def test_permissive_licences_pass(lic):
    assert notices.acceptable(lic)


def test_dual_licences_pass_only_through_a_permissive_choice():
    assert notices.acceptable("MIT OR GPL-2.0-or-later")
    assert notices.acceptable("(Apache-2.0 OR GPL-3.0)")
    assert notices.acceptable("GNU General Public License v2 (GPLv2); MIT License")
    assert not notices.acceptable("GPL-2.0-only OR LGPL-3.0-only")
    assert not notices.acceptable("GNU General Public License v3 (GPLv3); GNU Lesser General Public License v3 (LGPLv3)")
    # The permissive side still requires a copyleft licence alongside: not a way out.
    assert not notices.acceptable("(MIT AND GPL-3.0) OR LGPL-2.1")
    assert not notices.acceptable("MIT AND GPL-3.0")
    assert notices.acceptable("(MIT OR GPL-3.0) AND BSD-3-Clause")
