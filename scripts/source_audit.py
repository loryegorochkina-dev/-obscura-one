"""Basic publication screening; values are never printed. Not a full security audit."""
import pathlib
import re
import subprocess

root = pathlib.Path(__file__).resolve().parents[1]
paths = subprocess.check_output(
    ['git', 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], cwd=root
).decode().split('\0')
patterns = [
    rb'sk-(?:proj-)?[A-Za-z0-9_-]{20,}',
    rb'[0-9]{7,12}:[A-Za-z0-9_-]{30,}',
    rb'-----BEGIN [A-Z ]*PRIVATE KEY-----',
    rb'gh[pousr]_[A-Za-z0-9]{30,}',
    rb'github_pat_[A-Za-z0-9_]{40,}',
    rb'AKIA[0-9A-Z]{16}',
]
flagged = []
for name in sorted(set(filter(None, paths))):
    path = root / name
    if path.is_symlink():
        flagged.append(name)
        continue
    if not path.exists():
        continue  # A tracked archive can be deleted during the local migration.
    if not path.is_file():
        flagged.append(name)
        continue
    sensitive_name = (path.name.startswith('.env') and path.name != '.env.example') or path.suffix in {'.key', '.pem', '.p12', '.pfx'}
    if sensitive_name or any(re.search(pattern, path.read_bytes()) for pattern in patterns):
        flagged.append(name)
if flagged:
    print('Potential secrets or sensitive files detected; values suppressed:')
    print('\n'.join(flagged))
    raise SystemExit(1)
print('Basic source secret screening passed; not a comprehensive audit.')
