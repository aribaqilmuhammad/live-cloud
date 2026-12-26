# Catatan Pembahasan Live Cloud

Ringkasan pembahasan dan keputusan desain sejak awal proyek ini dibuat
(25 Desember 2026 dini hari). File ini catatan keputusan, bukan transkrip chat.

## Masalah awal

- Laptop terbatas (HP 1000, AMD A4, RAM 7,2 GiB, Arch Linux XFCE) sehingga
  OBS di laptop pasti lag saat encode.
- Tujuan awal: live YouTube tanpa membebani laptop.
- Kamera laptop maksimal asli 1280x720; 1080p hanya upscale.

## Keputusan utama

1. **Kamera HP tanpa install aplikasi.** HP membuka halaman kamera di browser,
   gambar dilempar ke server sendiri (cloud relay), server yang encode dan
   meneruskan ke platform. Laptop bebas beban.
2. **Server memakai sandbox yang sudah ada** (Altare Always Free, sandbox yang
   sama dengan aplikasi lain, Singapura; pool RAM 4 GiB, CPU 125%, disk 15 GiB,
   slot aplikasi 1/1), bukan membuat aplikasi/server baru.
3. **Akses publik lewat Cloudflare Tunnel yang sudah ada**: subdomain live
   diarahkan ke `localhost:8787` di dalam sandbox. HP mengirim lewat WebSocket,
   jadi tidak perlu port masuk tambahan.
4. **Stream key dan token hanya di file `.env`** di server, diisi sendiri oleh
   pemilik, tidak pernah lewat chat dan tidak pernah masuk repo.
   Pelajaran: memasukkan key lewat prompt terminal web tidak aman (key sempat
   terlihat di screenshot dan harus di-reset); cara yang dipakai adalah file
   `.env` dengan penanda `UBAH_INI_...` yang tinggal diganti.
5. **Landscape 16:9 full tangkapan** sebagai bawaan: HP mendatar, seluruh
   tangkapan kamera tampil tanpa crop dan tanpa bar hitam. Halaman kamera
   menolak mulai live bila HP masih tegak.
6. **Tombol kecil berikon saja** di halaman kamera, bukan tulisan besar.
7. **Tujuan live diatur di `.env`** (`TARGET_1` sampai `TARGET_8`, masing-masing
   nama/URL/key) agar bisa live ke medsos lain atau YouTube beda akun.
   Halaman kamera memilih tujuan, termasuk opsi semua tujuan sekaligus dari
   satu encode. Cara lama `YOUTUBE_STREAM_KEY` tetap jalan.

## Fitur yang sudah dibuat

- Balik kamera depan/belakang
- Landscape full (fullscreen + kunci orientasi)
- Layar gelap + wake lock (browser tidak bisa memakai kamera saat layar HP
  benar-benar mati; ini alternatifnya)
- Mode kualitas: Normal 720p, Keramaian 720p ringan, Ringan 540p
- Sambung ulang otomatis bila koneksi HP putus
- Indikator durasi, bitrate terkirim, dan jumlah sambung ulang
- Mute + indikator level suara
- Zoom, senter, ketuk untuk kunci fokus (tergantung dukungan browser/HP)
- Overlay logo di pojok frame
- Scene "Segera kembali" dari server
- Peringatan baterai rendah dan jaringan lemah
- Watchdog `run.sh` + crontab `@reboot`
- Endpoint `/health` dan `/status` (status tanpa key)

## Error yang pernah terjadi dan pelajarannya

- **ffmpeg kode 251 / Input-output error**: teks perintah terminal menempel
  setelah stream key sehingga alamat RTMP rusak. Perbaikan: server memotong
  nilai `.env` di spasi pertama dan `.env` selalu menang atas variabel shell.
- **502 dari Cloudflare**: rute tunnel sudah benar, server di port tujuan
  belum jalan. Itu tanda rute berhasil, bukan tanda rusak.

## Soal keramaian dan lag

- Banyak orang bergerak tidak otomatis lag; yang kena duluan adalah
  kejernihan gambar karena bitrate terbatas. Mode Keramaian/540p untuk itu.
- Live terakhir terasa lag/tidak smooth dibanding streamer besar. Penyebab
  yang diduga: rantai panjang (encode browser HP -> WebSocket TCP lewat
  tunnel -> decode -> overlay -> encode ulang -> YouTube), frame rate browser
  HP yang tidak konstan, TCP yang menunggu paket terlambat, dan CPU sandbox
  yang kecil.
- **Mode Smooth** dibuat untuk uji A/B: potongan kiriman 100ms, overlay mati
  khusus mode ini, encode ultrafast + zerolatency, probe awal dipendekkan.
  Opsi `nobuffer` sengaja tidak dipakai karena merusak frame WebM/VP8.
  Detailnya di `CATATAN-MODE-SMOOTH.md`.
- Mode Smooth disimpan di repo dulu, belum dipasang ke server.

## Switcher 5 slot kamera (sudah dibuat di repo, belum dipasang ke VPS)

Desain yang sudah disepakati dalam pembahasan:

- **5 slot kamera HP tetap**, tetapi kamera yang aktif dipakai sesuai
  kebutuhan saat itu, misalnya hanya 2 atau 3. Slot kosong tidak membebani
  server.
- **Switcher adalah pengganti OBS untuk live**: pakai switcher tidak perlu
  OBS, dan sebaliknya OBS bisa dipakai tanpa switcher. Fondasinya sama:
  kamera HP masuk ke server sebagai pusat kamera.
- **Kontrol dari HP terpisah** saat di luar dan lupa membawa laptop: HP-HP
  kamera mengisi slotnya, satu HP kontrol membuka halaman kendali untuk
  mengatur perpindahan kamera, layout, dan mic. HP kontrol tidak ikut jadi
  kamera dan tidak meng-encode.
- **Tampilan kendali adaptif**:
  - Laptop: layar Program besar, layar Preview besar, tombol CUT, 5 thumbnail
    kamera di bawahnya, tombol layout dan mic.
  - HP: layar Program di atas, thumbnail grid 2 kolom (ketuk untuk langsung
    tayang), tombol layout dan mic menempel di bawah.
- **Layout**: full, PiP, berdampingan, grid, scene segera kembali.
  Mengganti layout di tengah live membuat kiriman restart sebentar
  (sekitar 1-3 detik), live tidak putus.
- **Beban mengikuti kamera aktif**: 1-2 kamera aman di sandbox sekarang
  (utama 720p, sisanya 480p), 3 kamera perlu uji, 4-5 kamera kemungkinan
  perlu server yang lebih besar.
- **Keluaran per kamera untuk OBS** direncanakan di atas fondasi yang sama
  (misalnya `cam/1.m3u8` sampai `cam/5.m3u8` sebagai Media Source), supaya
  OBS dan switcher bisa dipakai bersamaan atau bergantian. Catatan: OBS di
  laptop yang mengambil 5 kamera akan membebani laptop lagi; delay HLS
  sekitar 2-4 detik. Jangan live ke tujuan yang sama dengan key yang sama
  dari switcher dan OBS sekaligus.

## Urutan pengembangan yang disarankan

1. Uji mode Smooth melawan mode Ramai (A/B, posisi dan jaringan sama).
2. Bangun switcher 5 slot + halaman kendali adaptif, uji mulai dari 2 HP.
3. Tambahkan keluaran per kamera untuk OBS setelah switcher stabil.
4. Pindah server yang lebih besar hanya bila 4-5 kamera rutin dipakai.


## Satu file server

Repo ini hanya punya satu `server.js`: versi lengkap live cloud sejak awal
dibuat, ditambah mode Smooth. Versi yang berjalan di VPS saat ini adalah
versi yang sama tanpa mode Smooth; mode Smooth belum dipasang ke VPS.
Langkah menjalankan di lokal ada di `README.md`.
Aplikasi switcher sudah dimasukkan ke repo ini, di file `server.js` yang
sama, bukan repo atau file server terpisah. Uji lokal dengan 2 kamera
palsu (grid, mic kamera 1) lolos sampai tahap membuka koneksi RTMP;
uji HP beneran dan pemasangan ke VPS belum dilakukan.

Keputusan 25 Desember 2026 malam: perbaikan switcher diuji di lokal dulu,
tidak memikirkan VPS yang sekarang. Nanti kemungkinan dibuat VPS baru yang
khusus untuk live cloud ini, terpisah dari sandbox HR-App.

## Ornamen, efek, video iklan

Atas permintaan arib (26 Desember 2026 dini hari), halaman kontrol
switcher ditambah kemampuan ala OBS/vMix, tetap di `server.js` yang sama
dan design clean tombol kecil: ornamen teks/gambar yang bisa digeser di
layar Program (posisi relatif frame, ukuran, opacity, tampil/sembunyi,
hapus; diterapkan saat drag selesai, live membeku 1-3 detik), preset
efek video (Normal/Cerah/Kontras/Hitam Putih/Sepia/Dingin/Hangat), dan
video iklan upload yang bisa diputar manual loop beserta audio, atau
otomatis menggantikan scene Segera kembali saat semua kamera putus dan
kembali ke kamera saat ada yang online lagi. Upload tersimpan di
`uploads/` (di-.gitignore), semua endpoint wajib token. Teruji lokal
dengan kamera palsu: ornamen+efek terbukti ada di frame output, fallback
semua kamera putus ke iklan dan kembali lagi jalan. Belum diuji HP
beneran, belum dipasang ke VPS.

## Desain final all-device (26 Desember 2026 malam)

Arib mengoreksi arsitektur: pengaturan tidak lagi di `.env`, dan VPS tidak
menjadi ruang produksi. Pembagian final:

- **VPS relay hanya jembatan kamera.** Semua device masuk lewat protokol yang
  sesuai: HP browser WebRTC/WHIP, HP aplikasi SRT/SRTLA, kamera profesional
  lewat encoder SRT, drone/action cam/OBS sumber lewat RTMP/SRT/RTSP.
- Relay menyediakan **link read tiap kamera** (WHEP, SRT, RTSP, HLS, RTMP)
  dengan kredensial publish/read terpisah per kamera.
- **Switcher buatan sendiri atau OBS** memasukkan link kamera tersebut dan
  memegang layout, ornamen, efek, iklan, tujuan live, serta stream key.
- Pengaturan harian relay dan switcher dilakukan dari UI masing-masing dan
  disimpan di `data/settings.json` mode 600, bukan `.env`.
- Implementasi lama WebSocket satu file dipindah ke `legacy/` sebagai
  cadangan. Desain final dibangun di `relay/` dan `switcher/`.
- Uji lokal end-to-end dengan MediaMTX asli lolos untuk publish RTMP + RTSP,
  read RTSP/HLS, lalu switcher mengambil dua kamera relay layout PiP ke output
  H.264 720p + AAC. Belum dipasang ke VPS dan belum diuji HP/kamera/OBS
  beneran atau bonding SRTLA.
