# PathFinder 3D

Game 3D open world berbasis web untuk memperlihatkan cara kerja **BFS**, **DFS**, dan **A-star**
di dunia pulau prosedural: 256 × 256 sel (4 m per sel), biaya medan, overlay pencarian yang
digambar oleh shader di tanah, dan statistik yang bisa dibandingkan.

Demo: **https://mreuwn.github.io/pathfinder3d/**

Dibuat untuk demo tugas kuliah; seluruh dunia dan hasil pencarian deterministik dari sebuah seed.

![PathFinder 3D](docs/screenshots/day.png)

## Menjalankan

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # dist/ statis, bisa dibuka dari file:// atau GitHub Pages
npm run preview    # serve hasil build di :4173
npm test           # 18 unit test algoritma + dunia (Vitest)
```

Butuh Node 20+ dan browser dengan WebGL2 (Chrome/Edge/Firefox/Safari dua versi terakhir).

## Kontrol

| Aksi | Kontrol |
|---|---|
| Jalan / lari (Eksplorasi) | `WASD`, `Shift` |
| Tandai tujuan | klik kiri di dunia |
| Play / Pause | `Spasi` |
| Step satu event | `N` |
| Reset | `R` |
| Pilih algoritma | `1` / `2` / `3` |
| Eksplorasi ⇄ Lab | `Tab` |
| Kamera top-down | `T` |
| Lensa biaya | `C` |
| Bandingkan ketiganya | `B` |
| Bantuan | `H` |
| Penjelasan sel | hover mouse di dunia |

Di **Mode Lab**: start dan goal diatur manual (Set Start / Set Goal). Klik kiri melukis dengan kuas aktif, klik kanan menghapus. Memindahkan start/goal
ada dua cara: tekan **Set Start** / **Set Goal** lalu klik sel mana pun yang bisa dilewati, atau
drag pilar hijau/merah (toleransi klik 18 px di sekitar pilar). Sel terblokir ditolak dengan pesan.
Klik tombol kuas yang sedang aktif untuk mematikannya, lalu klik dunia untuk memilih goal.

## Seed demo

| Seed | Catatan |
|---|---|
| `20261130` | pulau default, dipakai di smoke test |
| `7` | lebih banyak air dangkal |
| `424242` | pulau rapat, jalur A-star jelas memutari rawa |

Tombol **Preset Demo** memutar ketiga seed di atas.

## Apa yang sudah jalan

- Dunia prosedural di Web Worker: heightmap fBm 5 oktaf + mask pulau, bioma (rumput, pasir, hutan,
  rawa, air dangkal, air dalam, tebing), danau/sungai alami dari noise, konektivitas komponen
  terbesar, spawn + goal awal dipilih dari komponen itu.
- Navgrid biaya fixed-point (×100), aturan kemiringan 0,8, larangan memotong sudut diagonal.
- BFS / DFS / A-star sebagai generator event, dijalankan penuh di Web Worker, diputar kembali di
  thread utama (1× = 300 event/detik, 1×–10×) dengan Play / Pause / Step / Reset / Lompat ke Akhir.
- Overlay pencarian: satu mesh per algoritma dengan `DataTexture` RGBA 256 × 256 — frontier kuning
  berdenyut, visited indigo bergradasi urutan, jalur oranye dengan cahaya mengalir.
- Shader terrain "HD": noise dua skala, normal halus dari heightmap, campuran bioma kontinu
  (pasir→rumput→hutan→rawa), batu di lereng, sheen basah, busa garis pantai, AO lembah.
- Shader air: tiga lapis riak → normal permukaan, kilau matahari, warna per kedalaman, busa di air
  tipis. Langit: gradien + awan fBm yang bergerak + piringan matahari + bintang. Siklus siang-malam
  dengan slider jam.
- Mode **Eksplorasi** adalah tampilan utama: karakter orang ketiga, WASD, klik untuk tujuan.
  Pencarian **selalu dimulai dari sel tempat karakter berdiri** — jalan dulu, lalu klik tujuan.
  Arahkan
  mouse ke sel mana pun untuk penjelasan langsung di dunia: jenis medan, biaya, status BFS/DFS/A-star
  (frontier / sudah dijelajah ke-N / bagian jalur) plus satu kalimat cara kerja algoritmanya.
- Lensa biaya (heatmap hijau→merah, sel terblokir gelap), garis besar sel, legenda warna.
- Karakter orang ketiga bergaya Roblox R6 "noob" (kepala kuning berwajah, torso hijau, lengan kuning,
  kaki biru) — dibangun dari 6 kotak, tanpa file model. Animasi ayun tangan/kaki, badan menghadap
  arah gerak, bayangan kontak lembut. Jalan/lari dengan WASD, berjalan otomatis mengikuti jalur dan
  melambat di rawa.
- Mode Lab: kuas (penghalang/lumpur/air/hapus, radius 1–8), drag start/goal, Hapus Semua.
- Mode Bandingkan: tiga hasil pada start/goal yang sama, tabel statistik, dan satu peta bersih dari
  algoritma yang sedang dipilih. Centang algoritma lain untuk menumpuk jalurnya (mode path-only);
  dengan satu layer aktif, peta visited-nya tampil penuh.
- Statistik: node dijelajah, frontier saat ini & puncak, panjang jalur (sel & meter), total biaya,
  waktu komputasi, area terjelajah.
- Preset kualitas Low/Medium/High, penghitung FPS, pesan jelas bila jalur tidak ada.

## Yang dipotong (dan kenapa)

| Dipotong | Alasan | Tambahkan bila |
|---|---|---|
| Chunk streaming + 3 LOD | dunia 1 km² hanya ±130 k segitiga; streaming tidak membeli apa pun | dunia diperbesar >4 km² |
| Vegetasi + shader angin | tidak menambah pemahaman algoritma, ~3 hari kerja | ada waktu setelah M5 |
| Post-processing (bloom/FXAA), awan fBm | biaya GPU di laptop demo | target perangkat lebih tinggi |
| Mode Tantangan, skor, minimap, ekspor/impor | prioritas *Could* di PRD | M6 selesai lebih awal |
| Bayangan, sentuh/joystick mobile | demo di laptop; bayangan mahal di GPU terintegrasi | demo pindah ke HP |
| Sungai eksplisit | danau/air muncul alami dari noise; pengukiran sungai butuh tes sendiri | medan perlu terlihat "dikikis" |

## Struktur

```
src/core/      rng.js noise.js world.js heap.js search.js   // tanpa three.js & DOM, diuji di Node
src/workers/   worldgen.worker.js pathfinding.worker.js
src/render/    scene.js shaders.js                          // three.js: terrain, air, langit, overlay, karakter
src/ui/        style.css
src/main.js    state machine, replay log, kuas, bandingkan, UI
bench/         benchmark.py README.md chart.svg              // benchmark BFS/DFS/A* di Python (100k sel)
tests/         core.test.js                                 // 18 test Vitest
tools/         cdp.mjs smoke/functional/scenario/shots/perf // pengujian di Chrome sungguhan via CDP
```

Prinsip: `core/` tidak mengenal three.js maupun DOM; navgrid milik core adalah satu-satunya sumber
kebenaran, render dan UI hanya membaca.

## Benchmark Python

`python bench/benchmark.py --svg` membandingkan ketiga algoritma pada grid berbobot 320 × 320
(102.400 sel) memakai model biaya yang sama dengan game. Hasil lengkap + cara membaca angkanya:
[`bench/README.md`](bench/README.md).

## Hasil uji (mesin pengembangan)

| Uji | Hasil |
|---|---|
| Unit test (`npm test`) | 18/18 lulus: jalur legal, BFS = A-star saat biaya off (40 seed), A* ≤ BFS biaya (12 seed), heuristik admissible (10 seed), heap, determinisme, aturan navgrid, kuas |
| Determinitas seed | hash heightmap+navgrid sama untuk seed sama setelah reload, beda untuk seed lain |
| Fungsional (Chrome via CDP) | klik tujuan→cari→jalan, kuas menambah 29 sel, shortcut, layer bandingkan, tanpa error konsol |
| Performa (Intel iGPU, 1440×900, tanpa vsync) | 114–349 FPS (MSAA 4× aktif); 136.688 segitiga; 11 draw call; worldgen 45–235 ms |
| Waktu pencarian | A* 256² : 10–80 ms di worker (UI tidak membeku) |

Angka FPS diukur dengan `--disable-frame-rate-limit`; dengan vsync normal terkunci 60 FPS.

## Catatan teknis

- Determinisme: PRNG/hash bilangan bulat, biaya langkah fixed-point dibulatkan, urutan tetangga
  selalu Atas–Kanan–Bawah–Kiri (+diagonal), sehingga hasil identik antar browser.
- Overlay berada di mesh terpisah di atas terrain (`polygonOffset`), bukan di dalam shader terrain:
  terrain shader tetap murni, dan overlay otomatis mengikuti kontur.
- Texturisasi: dua `DataTexture` (jenis medan, biaya) + tiga `DataTexture` overlay. Tanpa file gambar.
- `window.__pf` adalah kait diagnostik untuk skrip di `tools/` (seed, world, session, renderer info).
