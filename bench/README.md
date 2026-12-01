# Benchmark BFS / DFS / A-star (Python)

Skrip pembanding tiga algoritma pada grid berbobot **102.400 sel** (320 × 320, 4 m per sel) —
model yang sama dengan game: 4 tetangga, sel berbobot 1–5 (rumput…rawa), 12% dinding,
biaya langkah = c(a) + c(b) (dua kali rata-rata biaya sel, dijaga bilangan bulat).
Heuristik A-star `h = 2 × Manhattan` (admissible: biaya langkah minimum = 2).
Hanya stdlib — tanpa numpy/matplotlib.

## Menjalankan

```bash
python bench/benchmark.py                    # 320x320, 3 pengulangan, 2 skenario
python bench/benchmark.py --reps 5 --svg     # + grafik bench/chart.svg
python bench/benchmark.py --size 256 --seed 42 --out /tmp/results.csv
```

Opsi: `--size` (sisi grid), `--reps`, `--seed`, `--walls` (fraksi dinding), `--out`, `--svg [path]`.
Keluaran: tabel markdown di stdout, CSV, dan (opsional) SVG. Exit code 1 kalau ada pemeriksaan gagal.

## Hasil (Intel i5/Windows, Python 3.14, seed 7, median 3 run)

### Biaya seragam (semua sel = 1)

| Algoritma | Waktu (ms) | Node dijelajah | Panjang jalur | Biaya jalur |
|---|---:|---:|---:|---:|
| BFS | 119,0 | 90.132 | 439 | 439 |
| DFS | 175,0 | 80.397 | 71.947 | 71.947 |
| A-star | 28,4 | **5.948** | 439 | 439 |

### Biaya medan (1–5)

| Algoritma | Waktu (ms) | Node dijelajah | Panjang jalur | Biaya jalur |
|---|---:|---:|---:|---:|
| BFS | 142,7 | 90.132 | 439 | 1.355 |
| DFS | 250,7 | 80.397 | 71.947 | 216.169 |
| A-star | 399,4 | 71.829 | 449 | **897** |

Pemeriksaan otomatis (semua LULUS): jalur legal, panjang BFS = A-star saat biaya seragam,
BFS ≤ DFS, biaya A-star ≤ BFS dan ≤ DFS, A-star menjelajah lebih sedikit node daripada BFS.

## Membaca hasilnya

- **BFS** selalu menjelajah hampir seluruh komponen (90.132 sel) karena harus "menggelembung" rata
  sebelum sampai; jalurnya optimal dalam jumlah langkah, tetapi biaya medannya 1.355 vs 897 (A-star).
- **DFS** menyentuh lebih sedikit node (80.397) tapi jalurnya **71.947 langkah** — praktis seluruh
  rantai kedalaman, karena DFS hanya menyimpan satu induk per sel dan tidak pernah memperbaiki jalur.
  Biayanya 216.169, sekitar 240× A-star. Ini bukan bug: ciri DFS.
- **A-star** unggul jauh saat biaya seragam (5.948 node, 15× lebih hemat dari BFS) karena heuristiknya
  sangat ketat. Saat medan berbobot 1–5, `h = 2 × Manhattan` jadi terlalu optimistis (biaya langkah
  nyata 2–10), sehingga A-star menjelajah 71.829 node dan waktunya naik — tapi biaya jalurnya tetap
  yang terendah (897) dan tetap lebih hemat node daripada BFS.
- Jumlah node BFS/DFS identik di kedua skenario karena keduanya mengabaikan bobot; hanya jalur/waktu
  A-star yang berubah. Itu justru bukti bahwa bobot benar-benar hanya dipakai A-star.

## Catatan

- Waktu memakai `time.perf_counter()` (median beberapa run); memori terpisah dengan `tracemalloc`
  karena tracemalloc memperlambat eksekusi.
- Grid dibangkitkan deterministik dari `--seed`, jadi hasil bisa diulang persis.
- `bench/chart.svg` digambar tanpa dependensi; rasterkan dengan
  `node tools/svg2png.mjs bench/chart.svg bench/chart.png` bila butuh PNG.
