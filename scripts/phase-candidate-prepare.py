#!/usr/bin/env python3
"""Prepare a disposable Mesa checkout for a Phase 7799 compilation probe.

This is not an adoption or a migration. The real checkout and upstream remain
untouched; CI runs the pin audit before this script and never publishes these
outputs as a production cache. Compile failures remain visible.
"""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

CANDIDATE = '7799bb6fca248b98a1ae7812edbf4e9d77c203aa'
BASE = 'ed241e9a2f79e0483a4bd0963d1d3a247ce59d69'
TREES = [('crates/engine/src', 'crates/phase-engine/src'),
         ('crates/engine/data', 'crates/phase-engine/data'),
         ('crates/phase-ast/src', 'crates/phase-ast/src'),
         ('crates/phase-ast/data', 'crates/phase-ast/data'),
         ('crates/phase-parser/src', 'crates/phase-parser/src')]

def git(path, *args):
    return subprocess.check_output(['git', '-C', str(path), *args]).decode().strip()

def main():
    if os.environ.get('PHASE_CANDIDATE_DISPOSABLE') != '1' or len(sys.argv) != 3:
        raise SystemExit('Requires PHASE_CANDIDATE_DISPOSABLE=1 and separate disposable Mesa and Phase checkouts')
    phase, mesa = (Path(arg).resolve() for arg in sys.argv[1:])
    if phase == mesa or phase in mesa.parents or mesa in phase.parents:
        raise SystemExit('Checkouts must be separate')
    if git(phase, 'rev-parse', 'HEAD') != CANDIDATE or git(phase, 'status', '--porcelain'):
        raise SystemExit('Candidate checkout must be exact and pristine')
    pin_file = mesa / 'docs/PHASE-UPSTREAM-PIN.json'
    pin = json.loads(pin_file.read_text())
    if git(mesa, 'status', '--porcelain'):
        raise SystemExit('Disposable Mesa must be clean')
    if pin['commit'] == CANDIDATE:
        # The probe can still be dispatched after adoption: never rewrite the
        # imported tree or its audited manifest in this case.
        for upstream, local in TREES:
            if subprocess.run(['diff', '-qr', str(phase / upstream), str(mesa / local)], stdout=subprocess.DEVNULL).returncode:
                raise SystemExit(f'Adopted tree differs: {upstream} vs {local}')
        print(f'Candidate already adopted and trees match: {CANDIDATE}')
        return
    if pin['commit'] != BASE:
        raise SystemExit('Disposable Mesa must use the expected base or candidate pin')
    for upstream, local in TREES:
        source, target = phase / upstream, mesa / local
        if not source.is_dir() or not target.is_dir():
            raise SystemExit(f'Missing tree: {source} or {target}')
        shutil.rmtree(target)
        shutil.copytree(source, target)
        print(f'{upstream} -> {local}')
    # Mark every build manifest made by the probe as candidate, never as the old pin.
    # The remaining audit hashes are deliberately NOT used to certify the candidate.
    pin['commit'] = CANDIDATE
    pin_file.write_text(json.dumps(pin, indent=2) + '\n')
    print(f'Disposable candidate only: {BASE} -> {CANDIDATE}; manifests and retained tests are not updated.')

if __name__ == '__main__':
    main()
