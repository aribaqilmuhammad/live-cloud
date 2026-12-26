# Live Cloud Relay

Relay ini adalah **jembatan kamera saja**.

```text
HP browser / aplikasi encoder / kamera profesional / drone / OBS sumber
                              │
                              │ WHIP · SRT/SRTLA · RTMP · RTSP
                              ▼
                    VPS Relay (MediaMTX)
                              │
                              │ link read tiap kamera
                              ▼
                  Switcher buatan kita ATAU OBS
                              │
                              ▼
                    YouTube / Facebook / TikTok / IG
```

VPS relay **tidak** memegang layout, ornamen, efek, iklan, tujuan live, atau
stream key YouTube/medsos. Semua pengaturan produksi ada di aplikasi switcher
atau OBS. Pengaturan relay harian juga bukan `.env`: public host, kamera custom,
dan rotate kredensial diatur dari dashboard dan disimpan di
`relay/data/settings.json` dengan mode file `600`.

## Isi folder

| File | Fungsi |
|---|---|
| `server.js` | Dashboard Node tanpa dependency eksternal, first-run setup, login, settings, link kamera, status, halaman `/kamera`, dan endpoint `POST /auth` untuk MediaMTX. |
| `mediamtx.yml` | MediaMTX sebagai media relay: RTSP, RTMP, HLS, WebRTC WHIP/WHEP, SRT, API lokal, auth HTTP ke dashboard. |
| `docker-compose.yml` | Menjalankan MediaMTX + dashboard; profile `srtla` opsional. |
| `Dockerfile` | Image dashboard Node. |
| `srtla/Dockerfile` | Membangun `srtla_rec` OpenIRL untuk bonding SRTLA opsional. |
| `Caddyfile.example` | Contoh HTTPS satu domain untuk dashboard, WHIP/WHEP, dan HLS. |
| `data/settings.json` | Dibuat otomatis, berisi hash password admin + kredensial relay. Jangan commit, jangan kirim ke chat. |

Kamera bawaan: `cam1` sampai `cam10`. Kamera custom bisa ditambah dari
dashboard dengan slug aman, misalnya `panggung`, `depan`, atau `drone-1`.

## Cara kerja kredensial

Setiap kamera punya dua kredensial terpisah:

- **Publish**: hanya untuk device yang mengirim gambar ke relay.
- **Read**: hanya untuk switcher/OBS yang mengambil gambar dari relay.

Dashboard bisa **rotate** publish/read per kamera. Setelah rotate, link lama
langsung tidak berlaku. Berikan link publish hanya ke operator kamera, dan link
read hanya ke operator switcher/OBS.

MediaMTX memanggil `POST http://127.0.0.1:8899/auth` setiap publish/read.
Dashboard menolak auth dari selain localhost, jadi endpoint itu tidak untuk
publik. API MediaMTX juga hanya bind `127.0.0.1:9997`.

## Jalan lokal dengan Docker

Syarat: Docker + Docker Compose.

```bash
cd relay
docker compose up -d --build
docker compose ps
curl http://127.0.0.1:8899/health
```

Dashboard bind localhost. Untuk setup pertama dari laptop yang sama, buka:

```text
http://127.0.0.1:8899/setup
```

Isi username, password admin minimal 10 karakter, public host `localhost`,
dan jangan centang HTTPS untuk uji lokal biasa. Setelah login, dashboard
menampilkan status dan link tiap kamera.

Halaman kamera HP:

```text
http://127.0.0.1:8899/kamera?cam=cam1
```

Browser HP hanya mengizinkan kamera pada HTTPS atau localhost. Jadi untuk HP
beneran, pakai domain HTTPS via Caddy atau tunnel HTTPS saat uji lokal. Di
halaman `/kamera`, pilih slot, nyalakan kamera, putar HP landscape, lalu mulai
publish WHIP. Bila belum login admin di HP itu, isi publish password kamera
dari dashboard.

Stop lokal:

```bash
docker compose down
```

Settings tetap ada di `relay/data/settings.json`.

## Jalan lokal tanpa Docker untuk dashboard saja

Dashboard bisa diuji tanpa MediaMTX; status kamera akan tampil tidak diketahui
sampai MediaMTX API jalan.

```bash
cd relay
node --check server.js
node server.js
```

Lalu buka `http://127.0.0.1:8899/setup`.

MediaMTX tetap perlu dijalankan terpisah dengan `mediamtx.yml` bila ingin
publish/read beneran.

## Pasang di VPS

Gunakan VPS Linux dengan IP publik dan port UDP bisa dibuka. Relay tidak
transcode, jadi CPU jauh lebih ringan daripada switcher/OBS, tetapi bandwidth
masuk + keluar tetap mengikuti jumlah kamera dan bitrate.

1. Arahkan DNS domain, misalnya `relay.example.com`, ke IP VPS.
2. Pasang Docker + Docker Compose dan Caddy di VPS.
3. Clone repo, masuk folder `relay`.
4. Salin `Caddyfile.example` menjadi konfigurasi Caddy kamu dan ganti domain.
5. Jalankan relay:

```bash
cd relay
docker compose up -d --build
docker compose logs -f
```

6. Jalankan Caddy dengan konfigurasi contoh yang sudah diganti domainnya.
7. Buka `https://relay.example.com/setup`.
8. Buat admin, isi public host `relay.example.com`, centang **HTTPS via Caddy**.
9. Setelah login, salin link publish ke device kamera dan link read ke
   switcher/OBS.

Jangan membuka dashboard port `8899` atau API `9997` ke publik. Keduanya bind
localhost; publik masuk lewat Caddy HTTPS.

### WebRTC di belakang NAT

Media WebRTC memakai UDP `8189`. Bila VPS punya IP publik langsung, biasanya
cukup membuka port itu. Bila kandidat ICE yang diumumkan MediaMTX salah karena
NAT, isi domain/IP publik di `mediamtx.yml`:

```yaml
webrtcAdditionalHosts: [relay.example.com]
```

Lalu restart MediaMTX:

```bash
docker compose restart mediamtx
```

Jaringan yang memblokir UDP tetap bisa gagal WebRTC. Untuk kondisi itu gunakan
SRT/RTMP publish atau siapkan TURN terpisah; relay ini belum memasang TURN.

## Port dan firewall

Compose memakai `network_mode: host`, jadi port berikut langsung ada di host.
Buka hanya yang dipakai.

| Port | Protokol | Untuk | Publik? |
|---:|---|---|---|
| 80 | TCP | Caddy HTTP / sertifikat | Ya, bila pakai Caddy |
| 443 | TCP | Dashboard HTTPS, WHIP/WHEP signaling, HLS via Caddy | Ya |
| 8189 | UDP | Media WebRTC | Ya |
| 8554 | TCP | RTSP | Ya bila dipakai |
| 1935 | TCP | RTMP publish/read | Ya bila dipakai |
| 8890 | UDP | SRT publish/read | Ya bila dipakai |
| 5000 | UDP | SRTLA bonding opsional | Ya bila profile srtla aktif |
| 8888 | TCP | HLS langsung tanpa Caddy | Sebaiknya tidak; pakai `/hls/*` HTTPS |
| 8889 | TCP | WHIP/WHEP langsung tanpa Caddy | Sebaiknya tidak; pakai `/webrtc/*` HTTPS |
| 8899 | TCP | Dashboard + `/auth` | Tidak, localhost saja |
| 9997 | TCP | MediaMTX API status | Tidak, localhost saja |

Contoh UFW, sesuaikan dengan kebutuhan:

```bash
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 8189/udp
sudo ufw allow 8554/tcp
sudo ufw allow 1935/tcp
sudo ufw allow 8890/udp
# Hanya bila SRTLA dipakai:
sudo ufw allow 5000/udp
```

Jangan membuka `8899` dan `9997`.

## Link tiap kamera

Dashboard adalah sumber link yang benar karena berisi kredensial terbaru.
Bentuk umumnya:

### Publish ke relay

```text
WHIP:  https://relay.example.com/webrtc/cam1/whip?user=pub_cam1&pass=...
SRT:   srt://relay.example.com:8890?streamid=publish:cam1:pub_cam1:...
SRTLA: srtla://relay.example.com:5000?streamid=publish:cam1:pub_cam1:...
RTMP:  rtmp://relay.example.com:1935/cam1?user=pub_cam1&pass=...
```

Untuk OBS sebagai sumber RTMP, server biasanya `rtmp://relay.example.com:1935`
dan stream key diisi `cam1?user=pub_cam1&pass=...` sesuai link dashboard.

### Read dari relay

```text
WHEP: https://relay.example.com/webrtc/cam1/whep?user=read_cam1&pass=...
SRT:  srt://relay.example.com:8890?streamid=read:cam1:read_cam1:...
RTMP: rtmp://relay.example.com:1935/cam1?user=read_cam1&pass=...
RTSP: rtsp://read_cam1:...@relay.example.com:8554/cam1
HLS:  https://relay.example.com/hls/cam1/index.m3u8?user=read_cam1&pass=...
```

Di OBS, tambahkan link SRT/RTSP/HLS sebagai **Media Source** per kamera. Di
switcher buatan kita, tambahkan link WHEP/SRT/HLS sebagai sumber kamera.
Switcher/OBS yang kemudian live ke tujuan.

## SRTLA opsional

SRTLA dipakai bila satu kamera/encoder bonding beberapa jaringan, misalnya
data HP + modem provider lain + Wi-Fi. MediaMTX tidak menerima SRTLA langsung,
jadi `srtla_rec` menerima UDP `5000`, menggabungkan link, lalu meneruskan SRT
biasa ke MediaMTX `127.0.0.1:8890` dengan streamid yang sama.

Jalankan profile opsional:

```bash
cd relay
docker compose --profile srtla up -d --build
docker compose --profile srtla logs -f srtla
```

Encoder memakai link **SRTLA publish** dari dashboard. Bila aplikasi encoder
memisahkan URL dan stream ID, URL-nya `srtla://relay.example.com:5000` dan
stream ID-nya bagian setelah `streamid=`.

Catatan: SRTLA adalah jalur bonding, bukan pengganti auth. Kredensial tetap
diperiksa MediaMTX saat stream hasil gabungan masuk sebagai SRT publish.

## Codec penting

MediaMTX relay/remux, **tidak transcode**. Codec publisher menentukan codec
yang bisa dibaca switcher/OBS.

- HP browser WHIP umumnya H.264 + Opus, cocok untuk WHEP browser/switcher.
- Encoder SRT/RTMP umumnya H.264 + AAC, cocok untuk OBS SRT/RTMP/RTSP/HLS.
- Audio AAC dari SRT/RTMP tidak selalu bisa diputar WebRTC/WHEP. Bila switcher
  memakai WHEP, publisher sebaiknya mengirim Opus atau switcher mengambil SRT.
- HEVC/H.265 bisa lewat SRT/RTSP untuk OBS tertentu, tetapi browser WebRTC
  umumnya tidak mendukungnya.

## Operasional

Lihat log:

```bash
docker compose logs -f mediamtx dashboard
```

Restart:

```bash
docker compose restart
```

Update image MediaMTX/dashboard:

```bash
docker compose pull mediamtx
docker compose up -d --build
```

Backup settings:

```bash
cp data/settings.json data/settings.backup.json
chmod 600 data/settings.backup.json
```

File backup berisi kredensial relay, simpan seperti password. Folder `data/`
sudah di-gitignore.

Lupa password admin: berhenti dulu, backup `data/settings.json`, lalu hapus
file itu dan jalankan lagi untuk setup ulang. Cara itu juga mengganti semua
kredensial publish/read, jadi semua link kamera harus disalin ulang. Jangan
mengedit hash password manual kecuali kamu paham formatnya.

## Batas versi ini

- Belum ada TURN server untuk WebRTC di jaringan yang memblokir UDP.
- Belum ada rekaman, transcode, layout, ornamen, efek, iklan, atau tujuan live;
  itu tugas switcher/OBS.
- Status online berasal dari MediaMTX API lokal. Bila API mati, dashboard tetap
  bisa login dan menampilkan link, tetapi status kamera tidak diketahui.
- Satu admin dashboard. Kredensial publish/read terpisah per kamera, tetapi
  belum ada akun operator dengan peran berbeda.
