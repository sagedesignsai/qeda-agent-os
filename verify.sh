#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

echo "=== schema sanity (before tests) ==="
python3 - <<'PY'
from pathlib import Path
import re

schema_dir = Path('packages/db-core/src/schema')
registry = Path('packages/db-core/src/registry.ts').read_text()

# Ordered names from the composed registry.
names_block = registry.split('export const MIGRATION_STATEMENT_NAMES', 1)[1]
got = re.findall(r"'(CREATE_[A-Z0-9_]+)'", names_block)

if len(got) != len(set(got)):
    duplicates = sorted({name for name in got if got.count(name) > 1})
    print('FAIL: MIGRATION_STATEMENTS contains duplicates:', ', '.join(duplicates))
    raise SystemExit(1)

exported = set()
for path in sorted(schema_dir.glob('*.ts')):
    exported.update(re.findall(r'^export const (CREATE_[A-Z0-9_]+) =', path.read_text(), re.M))

# These are helpers, not tables in the ordered migration list.
managed = exported - {'CREATE_EMBEDDINGS', 'CREATE_MIGRATIONS'}

missing = sorted(managed - set(got))
extra = sorted(set(got) - managed)
if missing or extra:
    print('FAIL: MIGRATION_STATEMENTS out of sync with exported DDL')
    if missing:
        print('  missing from the array:', ', '.join(missing))
    if extra:
        print('  not exported by @qeda/db-core schema slices:', ', '.join(extra))
    raise SystemExit(1)

# The statement array must reference the same names in the same order.
stmt_block = registry.split('export const MIGRATION_STATEMENTS', 1)[1]
stmt_block = stmt_block.split('export const MIGRATION_STATEMENT_NAMES', 1)[0]
stmt_names = re.findall(r'^\s+(CREATE_[A-Z0-9_]+),?\s*$', stmt_block, re.M)
if stmt_names != got:
    print('FAIL: MIGRATION_STATEMENTS order does not match MIGRATION_STATEMENT_NAMES')
    raise SystemExit(1)

for name in got:
    n = 0
    for path in schema_dir.glob('*.ts'):
        n += len(re.findall(rf'^export const {name} =', path.read_text(), re.M))
    assert n == 1, f'{name} exported {n} times'
print('OK: MIGRATION_STATEMENTS (%d entries, all exported exactly once)' % len(got))
PY

echo
echo "=== full test suite ==="
bun run test 2>&1 | tail -10
