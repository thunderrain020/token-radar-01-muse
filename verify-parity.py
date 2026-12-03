#!/usr/bin/env python3
"""Verify 10-step cost/time sum parity for every board row, using the same parse rules the
dashboard's splitStep() uses: a step's Cost/Time clause carries 'a week' ONLY when the clause
itself says so, and a weekly step is multiplied by the horizon (12). One-off steps count once."""
import json
import re
import sys

HORIZON = 12
board = json.load(open('out/board.json'))['rows']
bad = []
for row in board:
    total_cost = 0.0
    total_min = 0.0
    for s in row['farm_steps']:
        m = re.search(r'Cost: \$([0-9.]+)(?: of gas(?: and bridge)?)?( a week)?\.', s)
        t = re.search(r'Time: ([0-9.]+) minutes( a week)?\.', s)
        assert m and t, f"{row['slug']}: unparsable step: {s}"
        weekly = bool(m.group(2)) or bool(t.group(2))
        mult = HORIZON if weekly else 1
        total_cost += float(m.group(1)) * mult
        total_min += float(t.group(1)) * mult
    hours = total_min / 60
    if abs(total_cost - row['plan_cost_usd']) > 0.011 or abs(hours - row['plan_hours']) > 0.011:
        bad.append((row['slug'], row['plan_steps'], total_cost, row['plan_cost_usd'], hours, row['plan_hours']))
    if row['plan_steps'] != 10:
        bad.append((row['slug'], 'steps != 10', row['plan_steps']))
print(f"rows checked: {len(board)}")
print(f"parity failures: {len(bad)}")
for b in bad[:10]:
    print('  ', b)
# Also: every step string is 20..600 chars and there are exactly 10 per row.
long_steps = [(r['slug'], len(s)) for r in board for s in r['farm_steps'] if not (20 <= len(s) <= 600)]
print(f"steps outside 20..600 chars: {len(long_steps)}", long_steps[:5])
sys.exit(1 if bad or long_steps else 0)
