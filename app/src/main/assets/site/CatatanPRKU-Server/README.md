# CatatanPRKU - Jadwal & Pengingat

Title aplikasi tetap **CatatanPRKU - Jadwal & Pengingat**. Paket ini mempertahankan fitur utama sebelumnya: daftar PR, pengelolaan mata pelajaran, edit/hapus, pencarian, filter, statistik, tema gelap, impor/ekspor, alarm lokal, simulasi call, Telegram, dan push notification.

## Penyegaran UI versi terbaru

- Dashboard dirapikan dengan hierarki tipografi yang lebih jelas, palet teal/charcoal, panel statistik ringkas, dan kartu tugas yang lebih tenang.
- Form tambah PR, pengelolaan mapel, filter, daftar tugas, serta modal konfigurasi memakai sistem permukaan dan jarak yang konsisten.
- Animasi masuk kartu, transisi modal, respons tombol, dan indikator simulasi panggilan diperhalus tanpa animasi dekoratif berlebihan.
- Layout disesuaikan untuk layar ponsel dan desktop; `prefers-reduced-motion` tetap dihormati.
- Semua ID elemen, title, dan logika JavaScript aplikasi dipertahankan; hanya penambahan gaya visual dan label aksesibilitas pada tombol ekspor/impor.

## Perubahan utama

- Tidak ada password admin atau login bersama.
- Setiap browser membuat identitas perangkat acak. Data pengingat, nomor tujuan, token Fonnte, Chat ID Telegram, dan push subscription dipisahkan per perangkat.
- Token Fonnte dikirim ke backend melalui HTTPS dan disimpan di data server; token tidak dimasukkan ke HTML maupun backup ekspor.
- WhatsApp dikirim otomatis menggunakan Fonnte API `POST https://api.fonnte.com/send` saat tenggat tercapai. Setiap pengguna harus memiliki token/device Fonnte dan nomor tujuan sendiri. Layanan Fonnte tunduk pada paket, kuota, dan ketentuannya sendiri; jangan menganggap pengiriman API selalu gratis.
- Telegram menggunakan satu bot yang dikonfigurasi oleh pengelola melalui `TELEGRAM_BOT_TOKEN`; setiap pengguna memasukkan Chat ID sendiri dan harus memulai chat dengan bot.
- Simulasi call tetap merupakan tampilan panggilan dalam aplikasi. Push notification dapat memberi notifikasi ketika tab tidak aktif jika browser, OS, HTTPS, izin, dan VAPID mendukungnya. Mengetuk notifikasi membuka aplikasi; browser tidak dapat memaksa layar panggilan penuh muncul sendiri.

## Jalankan server

1. Gunakan Node.js 20 atau lebih baru.
2. Salin `.env.example` menjadi `.env`.
3. Isi `TELEGRAM_BOT_TOKEN` jika pengelola ingin menyediakan Telegram Bot untuk semua pengguna.
4. Isi VAPID keys jika ingin mengaktifkan push background.
5. Jalankan `npm install` lalu `npm start`.
6. Deploy pada hosting Node.js dengan HTTPS dan penyimpanan disk persisten.
7. Bagikan URL aplikasi. Setiap pengguna mengatur kanalnya sendiri dari menu **BOT CONFIG**.

## Pengaturan pengguna

- WhatsApp: aktifkan, masukkan nomor format `628...`, lalu tempel token API Fonnte. Token disimpan khusus untuk identitas browser tersebut. Jika token sudah pernah disimpan, kolom boleh dikosongkan saat menyimpan perubahan lain.
- Telegram: aktifkan, masukkan Chat ID masing-masing. Pengelola tetap harus mengatur token bot pada environment server.
- Simulasi call: aktifkan untuk layar panggilan saat aplikasi terbuka. Untuk push latar belakang, tekan **IZINKAN NOTIFIKASI** dan setujui izin browser.

## Keamanan dan batasan

- Identitas perangkat adalah bearer key acak yang disimpan di localStorage. Siapa pun yang memperoleh identitas tersebut dapat mengakses pengaturan milik browser itu; jangan membagikan data browser atau akses perangkat.
- Token Fonnte tersimpan di server dalam data `data/users.json`; lindungi filesystem/backup server dan jangan publikasikan folder `data/`.
- Tidak ada akun/password admin. Menghapus data situs atau berpindah browser membuat identitas perangkat baru; konfigurasi server lama tidak otomatis dapat dipulihkan dari browser baru.
- Backend menerapkan validasi payload dan pembatasan request sederhana per identitas/per IP, tetapi ini bukan sistem akun enterprise atau perlindungan anti-abuse penuh.
- Server harus selalu aktif untuk mengirim pengingat terjadwal. Worker memeriksa setiap 15 detik; jika server mati atau hosting sleep, pesan dapat terlambat.
- Push notification memerlukan HTTPS, VAPID, browser yang mendukung Push API, izin notifikasi, dan koneksi internet. Tidak ada jaminan 100% pada Android.
- Fonnte dan provider pihak ketiga dapat mengenakan biaya/kuota. Pastikan kebijakan layanan dan izin penerima dipatuhi.
