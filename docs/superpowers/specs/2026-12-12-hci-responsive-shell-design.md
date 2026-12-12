# Desain HCI responsif SIMAK GenBI

## Maksud

Mengubah SIMAK GenBI dari dashboard desktop yang diperkecil menjadi aplikasi responsif yang mudah dipahami dan dioperasikan dengan satu tangan. Semua role memakai pola navigasi dan komponen yang konsisten, sementara menu dan kewenangan tetap mengikuti role dari Supabase.

## Pengguna

- Penerima beasiswa baru dan anggota memakai agenda, presensi, riwayat, peringkat, profil, izin, dan delegasi.
- Kadiv dan BPH memakai fungsi anggota serta operasi kegiatan, verifikasi, anggota, dan evaluasi.
- Superadmin memakai manajemen akun, periode, audit, sistem, simulator, dan panel BPH.

## Tujuan

- Tidak ada navigasi horizontal yang harus digeser pada HP.
- Fungsi utama dapat dicapai dalam satu ketukan dari navigasi utama.
- Informasi penting terlihat tanpa scroll horizontal atau kartu yang terlalu tinggi.
- Tombol dan target sentuh minimal 44 x 44 px.
- Nama, NPM, divisi, dan role selalu berasal dari profil Supabase.
- Pola navigasi, kartu, form, status, dan feedback konsisten untuk semua role.
- Tampilan sederhana, profesional, dan tidak memakai dekorasi yang tidak membawa informasi.

## Bukan tujuan

- Mengganti React, Tailwind, Supabase, atau model data utama.
- Mengubah perhitungan poin, aturan izin, atau aturan delegasi tanpa kebutuhan fungsional.
- Meniru identitas visual aplikasi lain secara langsung.
- Menambahkan animasi, gradien, badge, atau ikon hanya sebagai dekorasi.

## Anti-tujuan

- Bottom bar berisi lebih dari lima tujuan.
- Navigasi berbeda total di setiap role.
- Role atau nama ditentukan dari UUID, cache lokal, atau nama divisi.
- Tombol presensi langsung mencatat kehadiran tanpa QR/token dan validasi sesi.
- Kartu besar dengan ruang kosong, teks berulang, atau tombol yang keluar layar.
- Aksi utama tersembunyi di ujung tab horizontal.

## Referensi dan prinsip

- Material Design 3: navigation bar untuk 3–5 tujuan utama pada perangkat compact; navigation rail/sidebar pada layar lebih besar.
- Apple HIG: tab bar untuk navigasi tingkat atas, bukan tombol aksi; posisi dan isi stabil saat pengguna berpindah bagian.
- Android adaptive layout: pasangan navigation bar pada HP dan navigation rail pada layar besar.
- Nielsen Norman Group: navigasi mobile harus mudah ditemukan; label singkat, selection state jelas, dan hierarki tidak bergantung pada gesture tersembunyi.

Prinsip HCI yang dipakai:

- Visibility of system status: sesi presensi, sinkronisasi, verifikasi, dan status agenda selalu terlihat.
- Match with the real world: istilah mengikuti kegiatan GenBI, bukan istilah teknis database.
- User control: pengguna dapat kembali, membatalkan modal, dan melihat hasil aksi.
- Consistency: komponen dan posisi aksi sama pada setiap role.
- Error prevention: presensi memerlukan sesi aktif dan token/QR; aksi destruktif meminta konfirmasi.
- Recognition over recall: menu memakai ikon dan label; pengguna tidak perlu mengingat posisi tersembunyi.
- Progressive disclosure: layar utama hanya menampilkan kebutuhan paling sering; fitur lanjutan masuk ke halaman Lainnya.

## Pendekatan yang dipertimbangkan

### Memperbaiki halaman anggota saja

Paling cepat, tetapi BPH dan superadmin tetap memakai pola berbeda. Ditolak karena tidak memenuhi konsistensi lintas role.

### Shell adaptif lintas role

Satu fondasi navigasi, kartu, spacing, dan feedback dipakai semua role. Konten menu disusun berdasarkan role. Dipilih karena perubahan dapat dilakukan bertahap tanpa mengganti logika bisnis.

### Membangun ulang aplikasi

Memberi kebebasan penuh, tetapi risiko regresi fungsi dan waktu migrasi terlalu besar. Ditolak.

## Arsitektur navigasi

### HP, lebar di bawah 768 px

Gunakan bottom navigation tetap dengan lima slot maksimal, ikon dan label selalu terlihat. Safe-area bawah diperhitungkan dan konten memiliki padding bawah agar tidak tertutup.

Anggota dan penerima baru:

1. Beranda
2. Agenda
3. Presensi
4. Riwayat
5. Lainnya

Kadiv/BPH:

1. Beranda
2. Kegiatan
3. Presensi
4. Verifikasi
5. Lainnya

Superadmin:

1. Beranda
2. Pengguna
3. Periode
4. Aktivitas
5. Lainnya

`Lainnya` membuka halaman menu berbentuk daftar/kartu sederhana, bukan drawer penuh ikon. Peringkat, Reward Mubes, panduan, profil, izin, delegasi, pengaturan sistem, simulator, dan fitur berfrekuensi rendah ditempatkan sesuai role.

Bottom navigation hanya berpindah halaman. Tombol aksi seperti scan QR, tambah kegiatan, simpan, verifikasi, dan hapus berada di konten atau toolbar kontekstual.

### Tablet dan desktop

- Layar 768–1199 px memakai navigation rail ringkas.
- Layar 1200 px ke atas memakai sidebar dengan ikon dan label.
- Konten memakai grid 12 kolom dan lebar maksimum yang terkontrol.
- Header hanya memuat judul halaman, satu atau dua aksi penting, notifikasi, dan profil.
- State bagian dipertahankan saat berpindah tujuan.

## Struktur layar anggota

### Beranda

- Sapaan singkat dan identitas aktif.
- Ringkasan status keaktifan sebagai satu kartu utama.
- Agenda aktif/terdekat sebagai satu kartu ringkas.
- Aksi cepat kontekstual: ajukan izin dan delegasi. Presensi diarahkan ke halaman Presensi.
- Informasi sekunder berada setelah kebutuhan utama.

### Agenda

Kartu agenda memakai urutan:

1. Kategori dan poin sebagai status data nyata.
2. Judul maksimal dua baris.
3. Tanggal, waktu, dan lokasi.
4. Status kehadiran atau sesi.
5. Satu aksi utama dan menu overflow untuk aksi tambahan.

Daftar satu kolom pada HP dan dua kolom pada desktop. Tidak ada tombol berbagi yang mendominasi tiap kartu; berbagi masuk menu overflow.

### Presensi

- Menampilkan sesi aktif terlebih dahulu.
- Aksi utama membuka pemindai QR.
- Input token manual tersedia sebagai alternatif pada layar yang sama.
- GPS diminta hanya bila agenda mewajibkannya.
- Status sukses, sudah hadir, sesi tertutup, token salah, dan offline ditampilkan dengan langkah berikutnya.
- BPH yang melakukan presensi pribadi memakai alur yang sama. Panel BPH mengelola buka/tutup sesi dan melihat peserta, bukan melewati token.

### Riwayat

- Daftar kronologis ringkas.
- Filter status dan periode berada dalam sheet/filter, bukan tab panjang.
- Detail dibuka sebagai halaman atau bottom sheet.

## Struktur layar operasional

### BPH/Kadiv

- Beranda menampilkan tugas yang perlu tindakan: sesi aktif, izin menunggu, dan kegiatan terdekat.
- Kegiatan menggunakan kartu/table adaptif yang sama datanya.
- Presensi mengelola sesi, token, QR, peserta, dan pencatatan manual.
- Verifikasi menampilkan antrean dengan aksi jelas dan feedback langsung.
- Fungsi anggota pribadi tetap dapat diakses dari profil atau Lainnya tanpa mencampur mode operasional.
- BPH dapat mengelola data operasional lintas divisi sesuai kewenangannya.
- Kadiv mendapat panel operasional terbatas. Daftar anggota, kegiatan, presensi, izin, delegasi, verifikasi, dan rekap yang dapat dibaca atau diubah harus memiliki divisi yang sama dengan `profiles.division` milik Kadiv.
- Kadiv tidak dapat mengubah role, periode, pengaturan sistem, data divisi lain, atau menerbitkan rekap organisasi.
- Jika agenda berlaku untuk seluruh organisasi, Kadiv dapat melihat agenda dan status anggota divisinya, tetapi tidak mengambil alih pengelolaan agenda milik BPH.

### Superadmin

- Beranda berisi kesehatan sistem dan pekerjaan yang perlu tindakan, bukan seluruh tabel sekaligus.
- Pengguna, periode, aktivitas, dan sistem menjadi halaman tersendiri.
- Tabel pada HP berubah menjadi daftar kartu berlabel; tidak memakai tabel yang digeser horizontal.
- Filter dan aksi massal berada dalam toolbar kontekstual.

## Sistem komponen

- `AdaptiveAppShell`: header, sidebar/rail, bottom navigation, safe-area, dan batas lebar konten.
- `RoleNavigation`: konfigurasi tujuan berdasarkan role, tanpa logika nama/UUID.
- `PageHeader`: judul, deskripsi opsional yang faktual, dan maksimal dua aksi.
- `ContentCard`: border 1 px, radius konsisten, shadow ringan atau tanpa shadow.
- `EventCard`: varian member dan operasional dengan struktur data yang sama.
- `StatusBadge`: hanya untuk status nyata dari data.
- `ActionBar`: aksi kontekstual untuk detail/modal, tidak bersamaan dengan bottom navigation pada level yang sama.
- `ResponsiveDataList`: tabel desktop dan kartu berlabel pada HP.
- `EmptyState`, `ErrorState`, `LoadingState`: pesan singkat dan satu langkah lanjut.

## Visual

- Latar netral terang, satu warna aksen biru SIMAK, warna status hanya untuk makna.
- Radius sedang dan konsisten; hindari kapsul besar pada semua elemen.
- Tidak memakai glow, orb, gradien dekoratif, strip warna tepi, atau ikon dalam kotak berwarna tanpa fungsi.
- Hirarki tipografi: judul halaman, judul kartu, isi, metadata. Hindari seluruh teks tebal.
- Spacing memakai skala 4/8 px dan padding kartu HP 16 px.
- Tinggi bottom bar sekitar 64–72 px ditambah safe-area.
- Tombol utama memenuhi lebar hanya dalam form atau alur fokus; aksi kartu tetap ringkas.

## Aksesibilitas

- Target sentuh minimum 44 x 44 px.
- Fokus keyboard terlihat.
- Label tidak hanya mengandalkan warna atau ikon.
- Kontras teks dan kontrol memenuhi WCAG AA.
- Bottom navigation memakai `nav`, `aria-label`, dan `aria-current`.
- Modal mengunci fokus dan dapat ditutup dengan Escape.
- Status async memakai live region yang tidak berisik.

## Respons dan performa

- Breakpoint berbasis kemampuan layout, bukan nama perangkat.
- Tidak ada overflow horizontal pada 320 px.
- Daftar panjang dirender bertahap bila diperlukan.
- PWA/service worker harus memperbarui aset setelah deployment dan menampilkan pemberitahuan versi baru.

## Keamanan dan otorisasi

- Navigasi hanya menyembunyikan fitur; izin sebenarnya tetap diperiksa dari profil/metadata tepercaya dan kebijakan Supabase.
- UUID tidak pernah menentukan identitas atau role.
- Token presensi tidak ditampilkan dalam kartu agenda anggota.
- Pencatatan manual hanya tersedia untuk role operasional yang berwenang.
- Cache lokal tidak boleh menaikkan role atau mengganti profil database.
- Batas divisi Kadiv ditegakkan pada query/RPC dan kebijakan Supabase, bukan hanya melalui filter UI. Nilai divisi diambil dari profil pengguna aktif dan tidak diterima dari input klien sebagai bukti kewenangan.

## Tahapan implementasi

1. Fondasi `AdaptiveAppShell`, token visual, konfigurasi role, dan bottom navigation.
2. Dashboard anggota: Beranda, Agenda, Presensi, Riwayat, Lainnya.
3. Panel BPH/Kadiv: Kegiatan, Presensi, Verifikasi, daftar responsif.
4. Panel superadmin: navigasi adaptif dan tabel-ke-kartu pada HP.
5. Audit UI akhir memakai aturan unslop, aksesibilitas, breakpoint 320/375/768/1024/1440, serta regression test fungsi.

## Kriteria penerimaan

- Tidak ada horizontal scroll pada layar utama di lebar 320 px.
- Semua tujuan utama dapat dicapai tanpa menggeser tab.
- Bottom navigation selalu memiliki 3–5 item berlabel.
- Pengguna dapat presensi dengan QR atau token maksimal dalam dua langkah dari halaman utama.
- Role BPH tidak otomatis tercatat hadir; alur presensi pribadi tetap tervalidasi.
- Kadiv hanya dapat membaca dan mengubah data operasional divisinya; percobaan akses lintas divisi ditolak oleh lapisan database/API.
- Tabel operasional dapat digunakan pada HP tanpa scroll horizontal.
- Profil Pangki dan Muhamad Agung tidak pernah tertukar pada login, refresh, atau perpindahan mode.
- Build produksi dan pemeriksaan TypeScript lulus.
