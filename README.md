# Live Cloud All-Device

Sistem live multi-device dengan pembagian tugas yang tegas:

```text
HP browser / HP aplikasi / kamera profesional / drone / OBS sumber
                              │
                              │ WebRTC · SRT/SRTLA · RTMP · RTSP
                              ▼
                    VPS Relay Kamera
                    hanya jembatan gambar
                              │
                              │ link tiap kamera
                              ▼
                  Switcher buatan kita ATAU OBS
                              │
                              ▼
                    YouTube / Facebook / TikTok / IG
```

![Desain final](docs/desain-final.svg)

## Prinsip desain final

- **VPS relay hanya menerima gambar dan suara kamera**, lalu menyediakan link
  read tiap kamera.
- VPS relay tidak menyimpan layout, ornamen, efek, iklan, tujuan live, atau
  stream key YouTube/medsos.
- **Aplikasi switcher atau OBS** menjadi ruang produksi: memasukkan link
  kamera, mengatur layout/ornamen/efek/iklan, memilih tujuan, menyimpan stream
  key, lalu live.
- Pengaturan harian dilakukan dari UI, bukan `.env`.
- Semua device bisa masuk selama mendukung salah satu protokol relay:
  WebRTC/WHIP, SRT, SRTLA bonding, RTMP, atau RTSP.
- Switcher dan OBS setara. Pakai salah satu sebagai pengirim live; jangan
  mengirim ke tujuan dan stream key yang sama bersamaan.

## Struktur repo

| Folder | Fungsi |
|---|---|
| `relay/` | VPS jembatan kamera: MediaMTX, dashboard link/status, halaman kamera HP WHIP, SRTLA opsional. |
| `switcher/` | Aplikasi switcher: sumber link kamera, Program/Preview, layout, ornamen, efek, iklan, tujuan live dari UI. |
| `docs/` | Gambar desain final. |
| `legacy/` | Implementasi lama WebSocket satu file, hanya cadangan/referensi. |

## Menjalankan relay

Relay membutuhkan Docker untuk cara termudah:

```bash
./mulai-relay.sh
```

Lalu buka:

```text
http://127.0.0.1:8899/setup
```

Buat admin pertama, isi public host, lalu dashboard menampilkan kamera
`cam1` sampai `cam10`, status online, dan link publish/read tiap kamera.

Halaman kamera HP:

```text
http://127.0.0.1:8899/kamera?cam=cam1
```

Untuk HP beneran, dashboard dan halaman kamera harus lewat HTTPS. Panduan
VPS, DNS, Caddy, port, dan firewall ada di [`relay/README.md`](relay/README.md).

SRTLA bonding opsional:

```bash
cd relay
docker compose --profile srtla up -d --build
```

## Menjalankan switcher

Syarat: Node.js dan ffmpeg/ffprobe.

```bash
./mulai-switcher.sh
```

Lalu buka:

```text
http://localhost:8790
```

Buat admin pertama. Setelah login:

1. Tambah sumber dengan preset Kamera Relay atau tempel link manual.
2. Tambah tujuan live dan stream key dari UI.
3. Atur Program/Preview, layout, mic, efek, ornamen, dan iklan.
4. Tekan Mulai live.

Panduan lengkap ada di [`switcher/README.md`](switcher/README.md).

Switcher juga bisa dijalankan dengan Docker:

```bash
cd switcher
docker compose up -d --build
```

## Memakai OBS sebagai pengganti switcher

Ambil link read kamera dari dashboard relay, lalu masukkan ke OBS sebagai
Media Source. Pilihan yang umum:

- SRT read untuk delay rendah dan stabil.
- HLS read untuk kompatibilitas, delay lebih besar.
- RTSP read bila jaringan dan OBS mendukungnya dengan baik.

Setelah semua kamera masuk OBS, OBS mengatur scene dan live langsung ke
YouTube/medsos. Switcher buatan kita tidak perlu bekerja pada mode ini.

## Link kamera

Setiap kamera punya kredensial publish dan read terpisah yang bisa di-rotate
dari dashboard relay.

Publish ke relay:

- WHIP untuk browser/encoder WebRTC
- SRT untuk aplikasi HP dan encoder backpack
- SRTLA untuk bonding beberapa jaringan
- RTMP untuk drone/action cam/OBS sumber
- RTSP untuk kamera/encoder yang mendukungnya

Read dari relay:

- WHEP untuk switcher WebRTC
- SRT untuk OBS/switcher
- RTSP untuk switcher/ffmpeg
- HLS untuk preview/OBS
- RTMP read bila diperlukan

## Data dan keamanan

- `relay/data/settings.json` berisi hash admin dan kredensial kamera relay.
- `switcher/data/settings.json` berisi hash admin, sumber, tujuan, dan stream
  key platform.
- Kedua file dibuat mode `600` dan masuk `.gitignore`.
- Jangan commit, mengirim ke chat, atau men-screenshot isi file settings.
- Dashboard relay dan API MediaMTX hanya bind localhost; akses publik relay
  lewat HTTPS/Caddy.
- Bila switcher dibuka ke internet, pasang di belakang HTTPS/reverse proxy.

## Hasil uji lokal desain final

Uji end-to-end lokal dengan MediaMTX asli:

- Kamera palsu 1 publish RTMP ke relay: online.
- Kamera palsu 2 publish RTSP ke relay: online.
- Link read RTSP dan HLS kamera 1 bisa dibaca.
- Switcher mengambil cam1 + cam2 dari relay, layout PiP, output file
  H.264 1280x720 + AAC.
- Pengaturan sumber dan tujuan dilakukan lewat API/UI switcher, bukan `.env`.

Belum teruji di VPS khusus, HP beneran, kamera profesional, OBS beneran, dan
bonding SRTLA. SRT media juga belum teruji end-to-end di mesin uji karena UDP
localhost tidak jalan di lingkungan tersebut; konfigurasi SRT MediaMTX dan
auth relay sudah terpasang.

## Batas versi ini

- Relay tidak transcode; codec/resolusi mengikuti device pengirim.
- Switcher mengganti layout/efek/ornamen dengan menyusun ulang ffmpeg, gambar
  bisa membeku sekitar 1–3 detik.
- Preview switcher memakai HLS bila browser mendukung HLS native.
- TURN WebRTC belum dipasang; jaringan yang memblokir UDP bisa memakai
  SRT/RTMP atau TURN terpisah.
- TikTok/Instagram mengikuti akses ingest akun masing-masing.
