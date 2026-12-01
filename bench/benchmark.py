#!/usr/bin/env python3
"""Benchmark BFS / DFS / A* on a 100k-cell grid (Python stdlib only, no dependencies).

The graph mirrors the game: a 320x320 grid (102.400 cells, 4 m each), weighted cells
(grass 1 ... swamp 5, 0 = wall), 4-neighbour movement, step cost = c(a) + c(b)
(i.e. twice the mean cell cost, kept integral). Minimum step cost is therefore 2,
so h = 2 * Manhattan distance is admissible and consistent.

Usage:
  python bench/benchmark.py                      # 320x320, 3 repetitions, 2 scenarios
  python bench/benchmark.py --size 320 --reps 5
  python bench/benchmark.py --svg                # also writes bench/chart.svg
  python bench/benchmark.py --out bench/results.csv
"""

from __future__ import annotations

import argparse
import csv
import heapq
import random
import statistics
import sys
import time
import tracemalloc
from collections import deque
from pathlib import Path

WALL = 0
# grass, sand, forest, swamp, shallow water (same ratios as the web app)
WEIGHTS = (1, 2, 3, 5, 4)


# ---------------------------------------------------------------- data
def build_grid(size: int, seed: int, wall_pct: float = 0.12):
    """Returns (cost, start, goal). Cells are row-major: i = y * size + x."""
    rng = random.Random(seed)
    total = size * size
    cost = [0] * total
    for i in range(total):
        if rng.random() < wall_pct:
            continue
        cost[i] = rng.choice(WEIGHTS)

    def free_cell() -> int:
        while True:
            i = rng.randrange(total)
            if cost[i] > 0:
                return i

    start = free_cell()
    # goal: pick a reachable free cell far away (so the search has to work)
    reach = _reachable(cost, size, start)
    sx, sy = start % size, start // size
    far = max(reach, key=lambda i: abs(i % size - sx) + abs(i // size - sy))
    return cost, start, far


def _reachable(cost, size, start):
    seen = bytearray(len(cost))
    seen[start] = 1
    q = deque([start])
    while q:
        n = q.popleft()
        x, y = n % size, n // size
        for dx, dy in ((0, -1), (1, 0), (0, 1), (-1, 0)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < size and 0 <= ny < size:
                m = ny * size + nx
                if cost[m] > 0 and not seen[m]:
                    seen[m] = 1
                    q.append(m)
    return [i for i, s in enumerate(seen) if s]


def step_cost(cost, a, b):
    """Twice the mean cell cost; integral so the comparison is exact."""
    return cost[a] + cost[b]


def walk(cost, size, i):
    x, y = i % size, i // size
    if y > 0 and cost[i - size]:
        yield i - size
    if x + 1 < size and cost[i + 1]:
        yield i + 1
    if y + 1 < size and cost[i + size]:
        yield i + size
    if x > 0 and cost[i - 1]:
        yield i - 1


# ---------------------------------------------------------------- algorithms
def reconstruct(parent, start, goal):
    path = []
    n = goal
    while n != -1:
        path.append(n)
        if n == start:
            break
        n = parent[n]
    path.reverse()
    return path if path and path[0] == start else []


def bfs(cost, size, start, goal):
    total = len(cost)
    parent = [-1] * total
    seen = bytearray(total)
    seen[start] = 1
    q = deque([start])
    visited = 0
    while q:
        n = q.popleft()
        visited += 1
        if n == goal:
            return reconstruct(parent, start, goal), visited
        for m in walk(cost, size, n):
            if not seen[m]:
                seen[m] = 1
                parent[m] = n
                q.append(m)
    return [], visited


def dfs(cost, size, start, goal):
    total = len(cost)
    parent = [-1] * total
    seen = bytearray(total)
    stack = [start]
    visited = 0
    # neighbours are pushed in reverse so the pop order is Up, Right, Down, Left
    while stack:
        n = stack.pop()
        if seen[n]:
            continue
        seen[n] = 1
        visited += 1
        if n == goal:
            return reconstruct(parent, start, goal), visited
        x, y = n % size, n // size
        for m in reversed(list(walk(cost, size, n))):
            if not seen[m]:
                parent[m] = n
                stack.append(m)
    return [], visited


def astar(cost, size, start, goal):
    gx, gy = goal % size, goal // size
    total = len(cost)
    g = [float("inf")] * total
    parent = [-1] * total
    closed = bytearray(total)
    g[start] = 0
    # every step costs at least 2, so 2 * Manhattan never overestimates
    h0 = 2 * (abs(start % size - gx) + abs(start // size - gy))
    heap = [(h0, 0, start)]  # (f, h, node) -> tie-break on h
    seq = 0
    visited = 0
    while heap:
        _, _, n = heapq.heappop(heap)
        if closed[n]:
            continue
        closed[n] = 1
        visited += 1
        if n == goal:
            return reconstruct(parent, start, goal), visited
        gn = g[n]
        x, y = n % size, n // size
        for m in walk(cost, size, n):
            if closed[m]:
                continue
            t = gn + step_cost(cost, n, m)
            if t < g[m]:
                g[m] = t
                parent[m] = n
                seq += 1
                h = 2 * (abs(m % size - gx) + abs(m // size - gy))
                heapq.heappush(heap, (t + h, h, m))
    return [], visited


ALGOS = {"BFS": bfs, "DFS": dfs, "A-star": astar}


# ---------------------------------------------------------------- checks
def path_stats(cost, path):
    if len(path) < 2:
        return 0, 0
    total = sum(step_cost(cost, path[i - 1], path[i]) for i in range(1, len(path)))
    return len(path) - 1, total // 2


def verify(cost, size, path, start, goal):
    if not path or path[0] != start or path[-1] != goal:
        return False
    for a, b in zip(path, path[1:]):
        if cost[b] == 0:
            return False
        if abs(a % size - b % size) + abs(a // size - b // size) != 1:
            return False
    return True


# ---------------------------------------------------------------- runner
def run_once(algo, cost, size, start, goal):
    t0 = time.perf_counter()
    path, visited = ALGOS[algo](cost, size, start, goal)
    ms = (time.perf_counter() - t0) * 1000
    length, price = path_stats(cost, path)
    return {
        "ms": ms,
        "visited": visited,
        "length": length,
        "cost": price,
        "legal": verify(cost, size, path, start, goal),
    }


def measure_memory(algo, cost, size, start, goal):
    tracemalloc.start()
    ALGOS[algo](cost, size, start, goal)
    peak = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    return peak / 1024


def scenario(cost, size, start, goal, reps):
    rows = []
    for name in ALGOS:
        for run in range(reps):
            rows.append({"algo": name, "run": run + 1, **run_once(name, cost, size, start, goal)})
    return rows


def summarise(rows):
    out = {}
    for name in ALGOS:
        mine = [r for r in rows if r["algo"] == name]
        out[name] = {
            "ms": statistics.median(r["ms"] for r in mine),
            "visited": statistics.median(r["visited"] for r in mine),
            "length": mine[0]["length"],
            "cost": mine[0]["cost"],
            "legal": all(r["legal"] for r in mine),
        }
    return out


def table(title, summary):
    print(f"\n### {title}\n")
    print("| Algoritma | Waktu (ms) | Node dijelajah | Panjang jalur | Biaya jalur | Jalur legal |")
    print("|---|---:|---:|---:|---:|:--:|")
    for name, s in summary.items():
        print(f"| {name} | {s['ms']:.1f} | {s['visited']:,} | {s['length']:,} | {s['cost']:,} | "
              f"{'ya' if s['legal'] else 'TIDAK'} |")


def svg_chart(path, summaries):
    """Grouped bars: median time and visited nodes, one group per scenario. No matplotlib."""
    algos = list(ALGOS)
    colors = {"BFS": "#39c7d6", "DFS": "#d45ce0", "A-star": "#ff8a2b"}
    short = ["seragam", "medan"]
    panels = [("Waktu (ms, median)", "ms"), ("Node dijelajah (median)", "visited")]
    w, row_h, pad_left, top, panel_gap = 760, 28, 170, 22, 30
    rows = len(algos) * len(summaries)
    panel_h = rows * row_h + 24
    h = top + len(panels) * (panel_h + panel_gap)
    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" '
             f'font-family="Inter,Segoe UI,sans-serif" font-size="12">',
             '<rect width="100%" height="100%" fill="#0e1116"/>']
    y = top
    for title, key in panels:
        parts.append(f'<text x="16" y="{y}" fill="#e6e9ee" font-size="13" font-weight="600">{title}</text>')
        y += 18
        peak = max(s[key] for sc in summaries.values() for s in sc.values()) or 1
        for si, (label, summary) in enumerate(summaries.items()):
            for name in algos:
                value = summary[name][key]
                bar = max(2.0, (w - pad_left - 90) * value / peak)
                parts.append(f'<text x="16" y="{y + 16}" fill="#9aa3ad">{name} · {short[si]}</text>')
                parts.append(f'<rect x="{pad_left}" y="{y + 4}" width="{bar:.1f}" height="{row_h - 10}" '
                             f'rx="3" fill="{colors[name]}" opacity="0.9"/>')
                parts.append(f'<text x="{pad_left + bar + 8}" y="{y + 16}" fill="#e6e9ee">'
                             f'{value:,.1f}</text>')
                y += row_h
            y += 6
        y += panel_gap
    parts.append("</svg>")
    Path(path).write_text("\n".join(parts), encoding="utf-8")


# ---------------------------------------------------------------- main
def main(argv=None):
    ap = argparse.ArgumentParser(description="Benchmark BFS/DFS/A* on a weighted grid.")
    ap.add_argument("--size", type=int, default=320, help="grid side (320 -> 102.400 sel)")
    ap.add_argument("--reps", type=int, default=3, help="repetitions per algorithm")
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--walls", type=float, default=0.12)
    ap.add_argument("--out", default="bench/results.csv")
    ap.add_argument("--svg", nargs="?", const="bench/chart.svg", default=None)
    args = ap.parse_args(argv)

    cells = args.size * args.size
    print(f"Grid {args.size}x{args.size} = {cells:,} sel · seed {args.seed} · {args.reps} pengulangan")

    cost, start, goal = build_grid(args.size, args.seed, args.walls)
    uniform = [1 if c else 0 for c in cost]
    scenarios = {
        "biaya seragam (semua sel = 1)": (uniform, start, goal),
        "biaya medan (1-5)": (cost, start, goal),
    }

    all_rows, summaries, csv_rows = [], {}, []
    for label, (grid, s, g) in scenarios.items():
        rows = scenario(grid, args.size, s, g, args.reps)
        summary = summarise(rows)
        summaries[label] = summary
        all_rows.append((label, rows))
        table(f"{label} — {cells:,} sel", summary)
        for name in ALGOS:
            peak_kb = measure_memory(name, grid, args.size, s, g)
            csv_rows.append({
                "scenario": label, "algorithm": name, "cells": cells,
                "ms_median": round(summary[name]["ms"], 3),
                "visited": summary[name]["visited"],
                "path_len": summary[name]["length"],
                "path_cost": summary[name]["cost"],
                "legal": summary[name]["legal"],
                "peak_kb": round(peak_kb, 1),
            })

    # sanity checks that make the table trustworthy
    u = summaries["biaya seragam (semua sel = 1)"]
    w = summaries["biaya medan (1-5)"]
    checks = [
        ("semua jalur legal (tidak menembus dinding)",
         all(s["legal"] for sc in summaries.values() for s in sc.values())),
        ("biaya seragam: panjang BFS == A-star",
         u["BFS"]["length"] == u["A-star"]["length"]),
        ("biaya seragam: BFS <= DFS",
         u["BFS"]["length"] <= u["DFS"]["length"]),
        ("biaya medan: biaya A-star <= BFS",
         w["A-star"]["cost"] <= w["BFS"]["cost"]),
        ("biaya medan: biaya A-star <= DFS",
         w["A-star"]["cost"] <= w["DFS"]["cost"]),
        ("A-star menjelajah lebih sedikit node dari BFS (biaya medan)",
         w["A-star"]["visited"] <= w["BFS"]["visited"]),
    ]
    print("\n### Pemeriksaan\n")
    for label, ok in checks:
        print(f"- {'LULUS' if ok else 'GAGAL'} — {label}")

    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    with open(args.out, "w", newline="", encoding="utf-8") as f:
        wr = csv.DictWriter(f, fieldnames=list(csv_rows[0]))
        wr.writeheader()
        wr.writerows(csv_rows)
    print(f"\nCSV: {args.out}")

    if args.svg:
        Path(args.svg).parent.mkdir(parents=True, exist_ok=True)
        svg_chart(args.svg, summaries)
        print(f"SVG: {args.svg}")

    failed = [label for label, ok in checks if not ok]
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
