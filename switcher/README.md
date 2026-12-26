# Switcher Live Cloud

Aplikasi switcher (ruang produksi) yang terpisah dari VPS relay kamera.

Pembagian tugas sesuai desain final:

- **VPS relay** hanya menerima gambar kamera dan menyediakan link tiap kamera.
- **Switcher ini** (atau OBS) mengambil link kamera, lalu mengatur layout,
  ornamen, efek, iklan, tujuan live, dan stream key dari UI.
- Pengaturan **tidak** memakai `.env`. Semua disimpan di
  `switcher/data/settings.json` (mode file `600`, masuk `.gitignore`).
  Stream key tujuan dan password kamera selalu ditampilkan termasking di UI/API.

## Syarat

- Node.js (tanpa dependency eksternal, tidak perlu `npm install`)
- `ffmpeg` dan `ffprobe` terpasang dan ada di PATH

## Menjalankan di lokal

Dari folder repo:

```bash
node switcher/server.js
```

Lalu buka `http://localhost:8790`. Pertama kali jalan, buat akun admin
(username + password). Setelah itu login dengan akun tersebut.

Port/host bisa diganti lewat environment bila perlu (ini satu-satunya
pengaturan teknis di luar UI):

```bash
PORT=8790 HOST=0.0.0.0 node switcher/server.js
```

`HOST=0.0.0.0` membuat switcher bisa dibuka dari HP/laptop lain di jaringan
yang sama. Bila dibuka ke internet, pasang di belakang HTTPS/reverse proxy
agar password dan stream key tidak lewat koneksi polos.

## Memasukkan kamera dari relay

Ada dua cara di panel **Tambah Sumber**:

1. **Preset Kamera Relay** — isi host relay, nama kamera (slug, misalnya
   `cam1`), serta user/password *read*. Switcher otomatis membuat:
   - Input RTSP: `rtsp://user:pass@host:8554/cam1`
   - Preview HLS: `http://user:pass@host:8888/cam1/index.m3u8`
   - Link WHEP: `http://host:8889/cam1/whep`
2. **Manual (link)** — tempel sendiri input URL kamera
   (RTSP/SRT/HLS/RTMP), preview URL HLS opsional, dan WHEP URL opsional.

Preview di monitor/thumbnail memakai HLS bila browser mendukung HLS native
(Safari, Chrome Android). Di browser desktop yang tidak mendukung, monitor
menampilkan nama sumber saja, tetapi gambar tetap masuk ke output live lewat
ffmpeg dari input URL.

## Tujuan live

Di panel **Tujuan Live**, tambah nama, RTMP URL, dan stream key, misalnya:

- YouTube: `rtmp://a.rtmp.youtube.com/live2` + stream key YouTube
- Facebook: `rtmps://live-api-s.facebook.com:443/rtmp` + stream key Facebook

Di bar kontrol, pilih tujuan tertentu atau **Semua tujuan** (satu encode
dikirim ke semua tujuan lewat tee muxer ffmpeg). Mengedit tujuan dengan kolom
stream key kosong berarti key lama dipertahankan.

Untuk uji lokal tanpa live beneran, tujuan bisa berupa path file, misalnya
`/tmp/uji.flv` atau `/tmp/uji.mp4` (stream key dikosongkan).

## Fitur kontrol

- Monitor Program/Preview, thumbnail sumber, status online/offline
  (dicek berkala dengan ffprobe).
- Layout Full, PiP, Berdampingan, Grid, Segera kembali, Iklan.
- CUT (tukar Program/Preview), pilihan mic sumber, mode kualitas
  (Smooth/Ramai/Normal 720p, Ringan 540p, HD 1080p), efek program
  (Cerah, Kontras, Hitam Putih, Sepia, Dingin, Hangat).
- Ornamen teks/gambar: geser langsung di monitor Program, atur ukuran,
  opacity, sembunyikan, hapus.
- Video iklan: upload, putar manual, atau otomatis tayang saat semua
  sumber offline dan kembali ke kamera saat ada sumber online lagi.
- Fallback: bila kamera yang tayang putus, program pindah ke sumber
  online lain.

Mengganti layout/kamera/efek/ornamen/tujuan saat live menyusun ulang
ffmpeg, gambar bisa membeku sekitar 1–3 detik, live tidak putus.

## Hubungan dengan OBS

Switcher ini dan OBS adalah pilihan ruang produksi yang setara:

- Pakai switcher ini: link kamera relay dimasukkan ke sini, live dari sini.
- Pakai OBS: link kamera yang sama dimasukkan ke OBS sebagai Media Source
  (HLS/SRT), lalu OBS live langsung ke YouTube/medsos.

Jangan live dari switcher dan OBS ke tujuan + stream key yang sama
bersamaan.

## Data & keamanan

- `switcher/data/settings.json` berisi akun admin (hash), sumber, tujuan,
  dan stream key. File ini mode `600` dan tidak ikut git. Jaga seperti
  file rahasia; jangan kirim isinya ke chat/screenshot.
- Upload iklan/gambar ornamen tersimpan di `switcher/data/uploads/`.
- Sesi login memakai cookie HttpOnly; password admin di-hash dengan scrypt.
