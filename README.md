# Live Cloud — Kamera HP ke YouTube / Medsos Lain

Live streaming tanpa OBS dan tanpa install aplikasi di HP.
HP membuka halaman kamera di browser, gambar dikirim ke server (sandbox/VPS),
server yang meng-encode dengan ffmpeg dan meneruskan ke platform tujuan
(YouTube, Facebook, TikTok, Instagram, dll). Laptop bebas beban.

```text
HP (browser) --WebSocket--> server.js + ffmpeg --RTMP--> YouTube / Facebook / TikTok / ...
```

## Fitur

- Landscape 16:9 full tangkapan kamera (tanpa crop, tanpa bar hitam)
- Tombol kecil berikon: kamera, balik kamera, landscape full, mute,
  zoom masuk/keluar, senter, scene, layar gelap, mulai live, stop
- Indikator suara (level meter) dan mute
- Zoom, senter, ketuk untuk kunci fokus (tergantung dukungan browser/HP)
- Overlay logo di pojok kanan atas frame
- Scene "Segera kembali" dari server
- Peringatan baterai rendah dan jaringan lemah
- Mode kualitas: Normal 720p, Keramaian 720p ringan, Ringan 540p
- Sambung ulang otomatis bila koneksi HP putus
- Tujuan live diatur di `.env`, sampai 8 tujuan, bisa live ke semuanya sekaligus
- Watchdog `run.sh` + crontab `@reboot` agar server hidup lagi setelah restart

## Syarat

- Server Linux dengan Node.js >= 18 dan ffmpeg
- HTTPS untuk halaman kamera (browser hanya mengizinkan kamera di HTTPS).
  Contoh yang dipakai: Cloudflare Tunnel mengarahkan subdomain ke `localhost:8787`.

## Menjalankan di lokal (laptop/PC sendiri)

Satu file `server.js` ini adalah versi lengkapnya: semua fitur live cloud
termasuk mode Smooth. File yang sama bisa jalan di lokal maupun di VPS.

Syarat: Node.js >= 18, ffmpeg, dan git.

```bash
# 1. Ambil repo
git clone https://github.com/aribaqilmuhammad/live-cloud.git
cd live-cloud

# 2. Pasang ffmpeg bila belum ada
# Arch Linux:
sudo pacman -S ffmpeg
# Ubuntu/Debian:
# sudo apt-get update && sudo apt-get install -y ffmpeg

# 3. Pasang dependensi
npm install --omit=dev

# 4. Buat file .env dari contoh, lalu edit isinya
cp .env.example .env
nano .env
```

Di `.env`, ganti hanya tulisan `UBAH_INI_...`:
`ACCESS_TOKEN` dengan token buatanmu sendiri (minimal 16 karakter, tanpa
spasi), dan `TARGET_1_KEY` dengan stream key dari YouTube Studio
(Buat -> Go Live -> Streaming software). Jangan commit `.env`.

```bash
# 5. Jalankan server
node server.js
```

Server jalan di `http://127.0.0.1:8787`. Cek dari terminal lain:

```bash
curl -s http://127.0.0.1:8787/health   # harus menjawab: ok
curl -s http://127.0.0.1:8787/status   # JSON status + nama tujuan
```

Membuka halaman kamera:

- **Dari laptop yang sama:** buka `http://localhost:8787/kamera`.
  Browser mengizinkan kamera di localhost walau tanpa HTTPS.
- **Dari HP:** browser HP hanya mengizinkan kamera di HTTPS, jadi alamat
  `http://IP-laptop:8787/kamera` tidak akan bisa menyalakan kamera.
  Pakai tunnel HTTPS ke port 8787, misalnya Cloudflare Tunnel:

  ```bash
  cloudflared tunnel --url http://localhost:8787
  ```

  Perintah itu memberi alamat `https://....trycloudflare.com`; buka alamat
  itu ditambah `/kamera` di browser HP.

Catatan lokal: encode berjalan di laptop/PC yang menjalankan server, jadi
beban CPU ada di mesin itu. Untuk live tanpa membebani laptop, jalankan
server ini di VPS/sandbox seperti pada bagian Instalasi di bawah.

## Instalasi di VPS/sandbox

```bash
apt-get update && apt-get install -y ffmpeg unzip
mkdir -p /root/live-cloud-altare && cd /root/live-cloud-altare
# upload / salin file paket ini ke folder tersebut, lalu:
npm install --omit=dev
cp .env.example .env
# edit .env: isi ACCESS_TOKEN dan tujuan live (lihat di bawah)
chmod +x run.sh
nohup ./run.sh > /dev/null 2>&1 &
curl -s http://127.0.0.1:8787/health   # harus menjawab: ok
curl -s http://127.0.0.1:8787/status   # JSON status + nama tujuan yang terbaca
```

Agar server jalan otomatis setelah reboot:

```bash
(crontab -l 2>/dev/null | grep -v "live-cloud-altare/run.sh"; echo "@reboot /root/live-cloud-altare/run.sh") | crontab -
```

## Konfigurasi `.env`

```text
ACCESS_TOKEN=UBAH_INI_JADI_TOKEN_PANJANG_BUATANMU

TARGET_1_NAME=YouTube Akun 1
TARGET_1_URL=rtmp://a.rtmp.youtube.com/live2
TARGET_1_KEY=UBAH_INI_JADI_STREAMKEY

TARGET_2_NAME=Facebook
TARGET_2_URL=rtmps://live-api-s.facebook.com:443/rtmp
TARGET_2_KEY=UBAH_INI_JADI_STREAMKEY
```

- `ACCESS_TOKEN`: kata sandi buatan sendiri, minimal 16 karakter, tanpa spasi.
  Token ini diminta halaman kamera sebelum mulai live.
- Tujuan ditulis `TARGET_1` sampai `TARGET_8`, masing-masing `_NAME`, `_URL`, `_KEY`.
- Ganti hanya tulisan `UBAH_INI_...` dengan nilai asli. Tujuan yang key-nya
  masih placeholder otomatis dilewati.
- Cara lama `YOUTUBE_STREAM_KEY=...` tetap jalan sebagai tujuan "YouTube".
- Setelah mengubah `.env`, restart server:
  `pkill -f "node server.js"` (watchdog menyalakannya lagi), atau jalankan ulang `run.sh`.
- URL server tiap platform:
  - YouTube: `rtmp://a.rtmp.youtube.com/live2`
  - Facebook: `rtmps://live-api-s.facebook.com:443/rtmp`
  - TikTok / Instagram: URL diberikan platform saat membuat live (LIVE Center / Live Producer),
    salin persis dari sana.

> **Jangan pernah** meng-commit file `.env` ke GitHub. File `.gitignore` di paket ini
> sudah mengecualikannya. Stream key yang bocor harus di-reset di platformnya.

## Cara live dari HP

1. Buka `https://domainmu/kamera` di browser HP.
2. Tekan ikon landscape/fullscreen, putar HP mendatar.
3. Tekan ikon kamera, izinkan kamera dan mikrofon.
   Status harus menyebut landscape 16:9; live ditolak bila HP masih tegak.
4. Pilih tujuan live dan mode kualitas (mode **Ramai** untuk keramaian/banyak gerakan).
5. Tekan lingkaran merah, masukkan `ACCESS_TOKEN`.
6. Cek pratinjau di dashboard platform, lalu Go Live dari sana.

Catatan:
- Browser tidak bisa memakai kamera saat layar HP benar-benar mati.
  Pakai ikon bulan (layar gelap + wake lock) sebagai gantinya.
- Banyak orang bergerak tidak otomatis lag; yang kena duluan adalah kejernihan
  gambar. Turunkan mode ke Ramai atau 540p bila gambar pecah.
- Scene "Segera kembali": tekan ikon pause saat live, tekan lagi untuk kembali
  ke kamera. Sumber berganti di server, live tidak putus dari sisi platform.

## Endpoint

| Path | Fungsi |
| --- | --- |
| `/kamera` | Halaman kamera HP |
| `/health` | Menjawab `ok` bila server hidup |
| `/status` | JSON: uptime, live aktif, mode, tujuan (tanpa key) |

## Troubleshooting

- **502 dari Cloudflare**: rute tunnel sudah benar, server di port 8787 belum jalan.
- **ffmpeg berhenti kode 251 / Input-output error**: stream key salah atau ada teks
  nyelip setelah key di `.env`. Pastikan baris key hanya berisi key, tanpa teks lain.
- **Log**: `tail -50 live.log`. Untuk membagikan log tanpa membocorkan key:

  ```bash
  sed -E 's#(rtmp[s]?://[^ /]+/[^ /]+/)[^ ]+#\1KEY-DISEMBUNYIKAN#g' live.log | tail -50
  ```

## Switcher 5 slot kamera

Satu `server.js` yang sama juga berisi switcher:

- HP kamera membuka `/kamera`, memilih **slot Kamera 1-5**, lalu menekan
  tombol merah untuk masuk slot. HP kamera tidak menentukan tujuan live.
- Laptop atau HP kontrol terpisah membuka `/kontrol`, memasukkan token yang
  sama, lalu mengatur kamera utama, layout **Full / PiP / Berdampingan /
  Grid / Segera kembali**, mic, tujuan, dan mode, lalu **Mulai live**.
- Di laptop halaman kontrol menampilkan Program dan Preview besar plus
  5 thumbnail. Di HP tampilannya ringkas: Program di atas, thumbnail grid
  2 kolom, ketuk thumbnail untuk langsung menayangkannya saat live.
- Slot kosong tidak membebani server. Kamera yang dipakai bisa 1-5 sesuai
  kebutuhan; 1-2 kamera aman di server kecil, 3 perlu uji, 4-5 kemungkinan
  perlu server yang lebih besar.
- Mengganti layout/kamera utama saat live menyusun ulang program di server,
  jadi gambar bisa membeku sekitar 1-3 detik. Live tidak putus.
- HP kontrol sebaiknya terpisah dari HP kamera, karena browser HP kamera
  harus tetap membuka halaman kamera.

### Keluaran per kamera untuk OBS

Server juga menyediakan keluaran tiap slot untuk OBS, tanpa lewat switcher:

```text
http://127.0.0.1:8787/cam/1.m3u8?token=TOKEN_KAMU
http://127.0.0.1:8787/cam/2.m3u8?token=TOKEN_KAMU
... sampai cam/5.m3u8
```

Di OBS: Sources -> + -> Media Source -> hilangkan centang Local File ->
isi Input dengan alamat di atas. HP tetap mengirim sekali ke server;
OBS mengambil dari server, bukan dari HP langsung. Delay HLS sekitar
2-4 detik. Tanpa OBS, switcher tetap bisa live sendiri seperti biasa.
Keduanya juga bisa jalan bersamaan, asal tidak live ke tujuan dan
stream key yang sama.

Bila kamera yang sedang tayang putus, program otomatis pindah ke kamera
lain yang masih online, atau ke scene Segera kembali bila semua putus.

### Ornamen, efek, dan video iklan (ala OBS/vMix)

Dari halaman `/kontrol` juga bisa:

- **Ornamen yang bisa digeser**: tombol **+ Teks** dan **+ Gambar**
  (upload png/jpg/webp/gif, maks 5 MB) menambahkan layer di atas layar
  Program. Seret ornamennya langsung di layar Program (mouse/sentuh),
  atur ukuran dan opacity, tampil/sembunyi, atau hapus dari panel yang
  muncul saat ornamen dipilih. Posisi relatif terhadap frame 1280x720,
  jadi sama persis di output live. Perubahan diterapkan ke program saat
  seretan dilepas / pengaturan selesai; saat live gambar membeku
  1-3 detik karena program disusun ulang, sama seperti ganti layout.
- **Efek video**: pilihan Normal, Cerah, Kontras, Hitam Putih, Sepia,
  Dingin, Hangat. Diterapkan ke output program (termasuk iklan),
  menggantinya saat live juga menyusun ulang program 1-3 detik.
- **Video iklan**: tombol **Upload iklan** (mp4/webm/mov, maks 100 MB),
  lalu **Putar iklan** menayangkannya sebagai sumber program penuh
  berulang (loop) beserta audionya, **Kembali kamera** untuk balik.
  Bila centang **Iklan otomatis saat semua kamera putus** aktif dan
  semua kamera putus di tengah live, program otomatis pindah ke video
  iklan menggantikan scene Segera kembali; begitu ada kamera kembali
  online, program kembali ke kamera/layout sebelumnya.

File upload dan pengaturan ornamen/efek/iklan tersimpan di folder
`uploads/` di server (sudah masuk `.gitignore`, jangan di-commit).
Semua endpoint upload dan pengaturan wajib token yang sama.
