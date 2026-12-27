# Panduan Kepala Divisi Terbaik

## Sebelum digunakan

Fitur ini memerlukan Supabase Auth, tabel profiles, events dan attendances serta migration khusus `supabase/migrations/202612270001_kadiv_awards.sql`. Uji di staging dahulu. Migration membuat skema privat kadiv_awards dan RPC public.kadiv_award. Gunakan proyek Supabase yang sama dengan frontend. Setelah migration tersedia, pasang hasil build frontend. Fitur tidak menggunakan data contoh sebagai hasil resmi.

Super Admin harus punya klaim simak_role bernilai superadmin di app_metadata. Kandidat dan penilai diambil dari profiles yang terhubung dengan auth.users. Periksa kesesuaian peran admin untuk BPH, kadiv untuk kandidat, dan member untuk anggota. Super Admin dikecualikan. Pastikan semua pengguna yang berhak sudah terdaftar, pembagian divisi sudah tepat, dan akun lama sudah ditangani. Aplikasi tidak memeriksa status keanggotaan di luar data profil tersebut.

## Membuka penilaian

1. Buka MUBES Awards sebagai Super Admin dan periksa tahun kepengurusan yang tampil. Tahun mengikuti academicYear di SIMAK. Satu putaran berlaku untuk satu tahun.
2. Periksa jumlah BPH, nama Kadiv, jumlah anggota tiap divisi, indikator, dan bobot. Nama indikator manual dan semua bobot dapat diatur sebelum dibuka. Bobot harus bilangan bulat positif dengan total 100.
3. Pilih hanya agenda kategori Wajib yang sudah ditutup dan selesai, dalam periode ini, serta wajib bagi seluruh anggota dan Kadiv. Agenda tidak disaring otomatis berdasarkan tahun. Jangan pilih penugasan terbatas. Pastikan data hadir atau delegasi terverifikasi sudah masuk Supabase. Data Excel bawaan dan cache lokal tidak ikut dihitung.
4. Masukkan target program kerja sesuai kesepakatan awal, jumlah terlaksana, jumlah yang tepat waktu dan jumlah dengan laporan lengkap. Periksa bersama BPH berdasarkan bukti. Dua angka terakhir masing-masing tidak boleh melebihi jumlah terlaksana.
5. Tekan **Kunci dan buka penilaian** hanya setelah semua data benar. Daftar penilai, divisi, agenda, presensi, program kerja, dan rubrik dibekukan. Tidak ada pengaturan ulang dari aplikasi sesudah dibuka.

## Perhitungan

| Komponen | Bobot awal | Perhitungan |
|---|---:|---|
| Kinerja | 35 | Realisasi 15, kehadiran anggota 10, ketepatan waktu 5, kelengkapan laporan 5 |
| BPH | 30 | Enam indikator dengan bobot masing-masing 5 |
| Anggota | 25 | Lima indikator dengan bobot masing-masing 5 |
| Keaktifan pribadi | 10 | Proporsi hadir Kadiv pada agenda wajib pilihan |

Untuk setiap indikator manual, kalikan rata-rata skor dengan bobot lalu bagi 5. Setiap indikator proker memakai target sebagai penyebut. Kehadiran anggota memakai jumlah kehadiran terverifikasi dibagi (jumlah anggota × jumlah agenda). Satu orang dihitung sekali per agenda. Izin, sakit dan alfa tidak memberi kredit hadir. Hasil hanya dibulatkan saat ditampilkan.

## Mengisi dan menetapkan hasil

- Anggota membuka Reward Mubes lalu menilai Kadiv divisinya sendiri. BPH menilai semua Kadiv. Penilai tidak boleh menilai diri sendiri. Semua indikator harus terisi. Skor 1 atau 5 memerlukan catatan pendukung. Setelah dikonfirmasi, penilaian tidak bisa diganti.
- Setiap divisi membutuhkan setidaknya 80% anggota, dibulatkan ke atas, dan seluruh BPH. Untuk 5 anggota perlu 4 penilai. Untuk 15 anggota perlu 12. Nilai yang belum masuk tidak dianggap nol. Selama syarat belum tercapai, biarkan putaran terbuka.
- Tekan tombol muat ulang untuk memeriksa progres. Hanya Super Admin melihat rekap nilai setelah putaran ditutup. Aplikasi tidak menampilkan identitas pemberi nilai, suara individual, maupun catatan kepada Kadiv. Basis data menyimpan ID penilai untuk mencegah suara ganda. Akses administratif langsung ke basis data tetap perlu dikendalikan.
- Nilai seri dibandingkan berturut-turut berdasarkan kinerja, anggota, BPH, dan keaktifan pribadi. Jika masih seri, Super Admin harus memilih salah satu kandidat teratas sesuai musyawarah BPH dan mencatat alasan.
- **Umumkan pemenang Kadiv** menerbitkan nama dan divisi kepada pengguna di panel Kepala Divisi Terbaik. Publikasi ini terpisah dari Hall of Fame dan voting BPH. Buka kembali panel atau muat ulang untuk melihat hasil.

## Pengujian teknis

Dari direktori proyek, jalankan `npm install --prefix tests/kadiv`, `npm test --prefix tests/kadiv`, lalu `npm run build`. Pengujian RPC memakai PostgreSQL sementara di memori dengan akun simulasi. Tidak perlu kredensial produksi.
