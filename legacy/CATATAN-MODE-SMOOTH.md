# Mode Smooth live cloud

Perubahan dari server yang sekarang jalan, hanya aktif kalau mode **Smooth** dipilih di halaman kamera. Mode 720p, Ramai, dan 540p tidak berubah.

- HP mengirim potongan 100ms (sebelumnya 250ms).
- Server tidak memasang overlay logo, jadi satu tahap filter hilang. Trade-off: logo Glang Glong tidak tampil di mode ini.
- Encode 720p ultrafast + zerolatency, bitrate 3000 Kbps, buffer 1 detik (sebelumnya buffer 6000k).
- Probe awal dipendekkan dari 10 detik/10 MB menjadi 2 detik/2 MB.
- Catatan uji lokal: opsi `nobuffer` sengaja TIDAK dipakai karena dalam uji pipa WebM/VP8 opsi itu membuat frame rusak; versi ini sudah diuji pipa WebM/VP8+Opus menjadi FLV H.264/AAC 1280x720 dan lolos `node --check`.

Cara menilai: live uji Tidak publik 2 menit mode Smooth, lalu 2 menit mode Ramai, posisi HP dan jaringan yang sama. Bandingkan gerakan di pratinjau YouTube dan angka Kbps terkirim di halaman kamera. Kalau Smooth tetap patah-patah padahal Kbps stabil di sekitar 3000, penyebabnya bukan lagi antrean encode server, melainkan frame rate browser HP atau jaringan upload.
