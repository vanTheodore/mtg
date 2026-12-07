#!/usr/bin/env python3
"""Apply the official release-to-candidate delta to a *disposable* Mesa checkout.

This is a compatibility experiment, not a pin update or a save migration. Refuse
unexpected input before writing anything; the upstream checkout is read-only.
"""
import os
from pathlib import Path
import re
import subprocess
import sys
import tomllib

CANDIDATE = 'f55f6277211ea556b359d83d97b883ad557bbc71'
RELEASE = '064a52081793ded906278ee51ffecb4c02e35818'


def git(phase, *args):
    return subprocess.check_output(['git', '-C', str(phase), *args])


def main():
    if os.environ.get('PHASE_CANDIDATE_DISPOSABLE') != '1' or len(sys.argv) != 3:
        raise SystemExit('Use only on a disposable checkout: PHASE_CANDIDATE_DISPOSABLE=1 script PHASE MESA')
    phase, mesa = map(lambda p: Path(p).resolve(), sys.argv[1:])
    if phase == mesa or phase in mesa.parents or mesa in phase.parents:
        raise SystemExit('Phase and Mesa must be separate checkouts')
    if git(phase, 'rev-parse', 'HEAD').decode().strip() != CANDIDATE or git(phase, 'rev-parse', 'HEAD^').decode().strip() != RELEASE:
        raise SystemExit('Unexpected Phase candidate or parent')
    if git(phase, 'status', '--porcelain'):
        raise SystemExit('Phase checkout must be pristine')
    version = tomllib.loads((phase / 'Cargo.toml').read_text())['workspace']['package']['version']
    if version != '0.141.0':
        raise SystemExit('Unexpected upstream workspace version')
    changed = git(phase, 'diff', '--name-only', '-z', RELEASE, CANDIDATE).decode().split('\0')
    writes = []
    for upstream in filter(None, changed):
        if upstream.startswith('crates/engine/tests/'):
            local = upstream.replace('crates/engine/', 'crates/phase-engine/', 1)
        elif upstream.startswith('crates/phase-ast/src/'):
            local = upstream
        else:
            continue
        target = mesa / local
        if not target.is_file():
            raise SystemExit(f'Mesa is missing upstream delta file: {local}')
        baseline = git(phase, 'show', f'{RELEASE}:{upstream}')
        if target.read_bytes() != baseline:
            raise SystemExit(f'Mesa file differs from release baseline: {local}')
        writes.append((target, (phase / upstream).read_bytes()))
    if len(writes) != 23:
        raise SystemExit(f'Unexpected retained delta: {len(writes)} files')
    for crate in ('phase-ast', 'phase-parser', 'phase-engine'):
        path = mesa / 'crates' / crate / 'Cargo.toml'
        content, count = re.subn(r'(?m)^version = "0\.140\.0"$', f'version = "{version}"', path.read_text())
        if count != 1:
            raise SystemExit(f'Unexpected version in {path}')
        writes.append((path, content.encode()))
    lock = mesa / 'Cargo.lock'
    text = lock.read_text()
    for crate in ('phase-ast', 'phase-parser', 'phase-engine'):
        text, count = re.subn(rf'(?m)(^name = "{crate}"\nversion = )"0\.140\.0"$', rf'\g<1>"{version}"', text)
        if count != 1:
            raise SystemExit(f'Unexpected lockfile version for {crate}')
    writes.append((lock, text.encode()))
    for path, data in writes:
        path.write_bytes(data)
        print(path.relative_to(mesa))
    print(f'Applied {len(writes) - 4} upstream files at real version {version}; candidate experiment only.')


if __name__ == '__main__':
    main()
