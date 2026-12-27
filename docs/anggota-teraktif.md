# Anggota Teraktif

## Draf bersama dan simulasi

Untuk instalasi yang sudah memiliki kedua migration Award, jalankan hanya `202612280001_award_bph.sql` sekali dan gunakan frontend versi yang sama. Pada instalasi baru pasang migration Kadiv dan anggota terlebih dahulu. Migration tambahan tidak membuka periode.

BPH aktif atau Super Admin dapat menyimpan draf bersama. Muat ulang untuk melihat revisi terbaru. Jika versi berubah, salin perubahan lokal sebelum memuat ulang. Draf Kadiv menyimpan rubrik dan capaian. Draf Anggota Teraktif menyimpan target.

## Agenda bersama

Atur tanggal WIB dan centang agenda Wajib, Rutin atau Proker yang berlaku bagi semua divisi. Sesi terbuka, agenda mendatang dan delegasi tidak bisa dipilih. Pilih semua hanya mencentang agenda yang memenuhi syarat. Hapus pilihan tidak menghapus kegiatan di SIMAK. Tekan Simpan draf agenda. Selama persiapan, tekan Muat ulang agenda untuk melihat sesi yang baru ditutup dan centang jika diperlukan.

Saat BPH pertama kali membuka salah satu penghargaan, periode, pilihan dan hitungan hadir dari Supabase terkunci untuk keduanya. Setiap peserta dihitung sekali per kegiatan. Periksa kelengkapan presensi server sebelum membuka. Poin keaktifan dan delegasi dihitung terpisah. Jika periode pernah dibuka memakai versi lama tanpa agenda bersama, periksa data lama terlebih dahulu. Pembaruan ini tidak mengubah hasil periode lama.
 Seorang BPH aktif memeriksa dan mengonfirmasi data saat mengunci, menutup, memilih hasil musyawarah dan menerbitkan. Setiap tindakan tersebut tercatat bersama akun dan waktu. Super Admin dapat memantau tanpa ikut menilai.

Di panel simulasi Super Admin, pilih peran dan divisi yang sama saat berpindah peran. Reward Mubes memakai data latihan per tab. Satu Kadiv dan satu anggota contoh mewakili divisi. BPH bisa melengkapi suara latihan kosong dengan skor 4 atau mengisinya sendiri dengan berganti peran. Ulangi simulasi untuk menghapus latihan semua divisi di tab itu. Menu lain di luar Reward Mubes masih menggunakan data asli.

Pasang migrasi Kadiv 202612270001 sebelum migrasi anggota 202612270002 di lingkungan uji. Keduanya memakai roster akun aktif. Uji akses Super Admin, BPH, Kadiv dan anggota sebelum penggunaan resmi.

1. BPH atau Super Admin memilih tahun, memuat rekap dan memeriksa periode WIB, agenda umum, target serta data per anggota. Periode awal Juli–Juni dan target 5 keaktifan serta 3 delegasi bisa diubah sebelum dikunci oleh BPH.
2. Cocokkan dengan rekap resmi. Data memadukan server, impor dan cache perangkat. Penyesuaian BPH yang hanya tersimpan di perangkat lain bisa belum masuk. RPC menerima hitungan dari BPH saat penguncian dan tidak menghitung ulang dari basis data. Jangan kunci bila data belum lengkap.
3. Nilai SIMAK mencakup 30 × hadir terverifikasi / agenda umum terpilih, 25 × jumlah catatan keaktifan positif terverifikasi / target dan 15 × delegasi terverifikasi / target. Tiap rasio dibatasi 1. Agenda delegasi dipisahkan dari agenda umum.
4. Setiap BPH menilai seluruh kandidat anggota. Satu Kadiv menilai anggota divisinya. Setiap penilai memberi enam skor 1–5. Skor 1 atau 5 memerlukan alasan. Nilai manual adalah rata-rata dari dua angka, yaitu rata-rata total BPH dan total dari Kadiv. Contoh BPH 18 dan 30, Kadiv 30 menghasilkan (24 + 30) / 2 = 27.
5. Setelah semua penilaian terkirim, BPH menutup penilaian. Urutan mengikuti total sebelum pembulatan, empat kriteria kontribusi, dua kriteria inisiatif dan disiplin, lalu alfa paling sedikit. Jika peringkat pertama masih seri, catat alasan hasil musyawarah BPH sebelum mengumumkan. Publikasi terpisah dari Hall of Fame.

Peringkat award memakai peringkat bersama (1, 1, 3) jika seluruh pembanding sama. Branch ini tidak mengubah leaderboard reguler atau ekspor LPJ.
