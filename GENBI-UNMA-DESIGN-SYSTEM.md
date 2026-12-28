# Sistem Desain GenBI UNMA — Kota Angin

Panduan visual untuk **SIMAK GenBI** dan **GenBI Web**, website informasi GenBI Komisariat Universitas Majalengka.

Gunakan dokumen ini sebagai acuan saat membuat halaman atau komponen baru. Warna, tipografi, dan motif diambil dari tampilan SIMAK. Susunan website publik dan contoh kode di bawah adalah rekomendasi awal yang bisa disesuaikan dengan proyek.

## 1. Cara memakai panduan di GenBI Web

1. Salin file ini ke direktori utama proyek GenBI Web.
2. Siapkan logo GenBI UNMA, foto rektorat, dan foto kegiatan yang disetujui untuk publikasi. File Markdown ini tidak menyertakan aset gambar.
3. Cocokkan variabel CSS di bagian 4 dengan tema proyek. Jika variabel yang setara sudah ada, gunakan kembali.
4. Mulai dari beranda dan satu halaman berita. Periksa keduanya di HP dan desktop sebelum menerapkan gaya ke halaman lain.

Jika memakai asisten pengembangan, gunakan instruksi berikut.

> Baca GENBI-UNMA-DESIGN-SYSTEM.md sebelum mengubah UI. Gunakan identitas Kota Angin dan ikuti panduan GenBI Web untuk halaman publik. Pertahankan konten, rute, dan fungsi yang sudah ada. Gunakan komponen serta teknologi proyek yang tersedia. Tandai aset atau informasi yang belum tersedia. Uji navigasi, tampilan HP, dan pengaturan pengurangan gerakan.

## 2. Satu identitas untuk dua kebutuhan

| Aspek | SIMAK GenBI | GenBI Web |
| --- | --- | --- |
| Pengguna | Anggota dan pengurus | Calon anggota, mitra, dan masyarakat |
| Prioritas | Presensi, agenda, evaluasi, dan administrasi | Mengenal GenBI UNMA, membaca berita, dan menemukan kegiatan |
| Bagian pembuka | Foto rektorat dan formulir login atau sapaan anggota | Judul singkat, foto kegiatan atau kampus, dan satu ajakan utama |
| Komposisi | Data ringkas, tab, tabel, dan aksi cepat | Ruang baca lebih lega, foto besar, dan daftar artikel |
| Soft UI | Tombol, input, statistik, dan kartu evaluasi | Tombol utama, pencarian, dan kartu pilihan |
| Gerakan | Halus dan terbatas agar data mudah dibaca | Lebih ekspresif di pembuka, tenang di halaman artikel |

Pertahankan ciri khas yang sama melalui warna navy, tipografi, arah bayangan, dan garis angin. Gunakan tata letak sesuai kebutuhan pembaca di tiap halaman.

## 3. Identitas Kota Angin

- **Logo** — Gunakan logo asli GenBI UNMA dengan proporsi utuh. Beri alas putih saat diletakkan di atas foto atau warna gelap. Di SIMAK, asetnya bernama `public/logo-genbi.png`.
- **Foto** — Foto rektorat di SIMAK bernama `public/rektorat-unma.jpg`. Gunakan lapisan gradasi navy di belakang teks. Atur potongan foto desktop dan HP secara terpisah agar lambang kampus atau subjek foto terlihat.
- **Siluet Ciremai** — Gunakan dua atau tiga lapisan pegunungan biru di tepi bawah bagian pembuka. Sisakan jarak dari judul dan tombol.
- **Garis angin** — Gunakan kurva SVG tipis berwarna cyan. Animasikan beberapa garis saja dan tandai dekorasi dengan `aria-hidden="true"`.
- **Nama dan bahasa** — Gunakan “GenBI UNMA” untuk organisasi dan “SIMAK GenBI” untuk portal. Gunakan bahasa Indonesia yang ringkas. Contoh label aksi meliputi “Lihat kegiatan”, “Baca berita”, dan “Masuk ke SIMAK”. Gunakan istilah “Kata sandi” untuk login.

### Palet dan tipografi

| Peran | Nilai | Pemakaian |
| --- | --- | --- |
| Navy | `#071D49` | Header, judul, lapisan foto |
| Royal blue | `#155DFC` | Aksi utama, tab aktif, fokus |
| Cyan | `#22D3EE` | Garis angin dan aksen di latar gelap |
| Biru muda | `#EDF3FB` | Latar halaman terang |
| Merah | `#F87171` | Aksen kecil pada judul SIMAK |
| Hijau, kuning, merah | Sesuai tema | Status berhasil, perhatian, dan gagal. Sertakan teks atau ikon |

Gunakan **Plus Jakarta Sans** dengan bobot 400, 500, 600, 700, dan 800. Untuk website publik, mulai dari teks isi 16–18 px dengan tinggi baris 1,65 dan lebar artikel sekitar 68 karakter. Judul utama dapat memakai `clamp(2rem, 5vw, 4.5rem)` dengan bobot 800. Gunakan jarak berulang 4, 8, 12, 16, 24, 32, dan 48 px.

## 4. Variabel CSS dan contoh komponen

Contoh mandiri ini bisa dipakai di CSS biasa atau dipetakan ke tema Tailwind. Muat Plus Jakarta Sans melalui pengaturan font proyek. Terapkan `data-theme="dark"` pada elemen `html` untuk memakai palet gelap.

```css
:root, [data-theme="light"] {
  color-scheme: light;
  --genbi-font: "Plus Jakarta Sans", system-ui, sans-serif;
  --genbi-navy: #071d49;
  --genbi-blue: #155dfc;
  --genbi-cyan: #22d3ee;
  --genbi-bg: #edf3fb;
  --genbi-text: #0f203e;
  --genbi-muted: #465e7d;
  --genbi-panel: linear-gradient(140deg, #f7faff, #e8eff9);
  --genbi-field: #edf3fa;
  --genbi-edge: #c5d4e8;
  --genbi-shade: #92a6c659;
  --genbi-shine: #ffffffeb;
  --genbi-focus: #155dfc;
  --genbi-radius: 24px;
  --genbi-control-radius: 12px;
}

[data-theme="dark"] {
  color-scheme: dark;
  --genbi-bg: #071427;
  --genbi-text: #f3f7ff;
  --genbi-muted: #b8cbe7;
  --genbi-panel: linear-gradient(140deg, #1c304e, #101d34);
  --genbi-field: #11233e;
  --genbi-edge: #3c5476;
  --genbi-shade: #020b2080;
  --genbi-shine: #759ed632;
  --genbi-focus: #75caff;
}

.genbi-page {
  background: var(--genbi-bg);
  color: var(--genbi-text);
  font-family: var(--genbi-font);
}

.genbi-card {
  color: var(--genbi-text);
  padding: clamp(16px, 3vw, 28px);
  border-radius: var(--genbi-radius);
  background: var(--genbi-panel);
  box-shadow: inset 1px 1px 2px var(--genbi-shine),
    4px 6px 14px var(--genbi-shade), -2px -2px 6px var(--genbi-shine);
}

.genbi-input, .genbi-primary {
  box-sizing: border-box;
  min-height: 44px;
  border-radius: var(--genbi-control-radius);
  padding: 12px 16px;
  font: inherit;
}

.genbi-input {
  width: 100%;
  color: var(--genbi-text);
  background: var(--genbi-field);
  border: 1px solid var(--genbi-edge);
  box-shadow: inset 3px 3px 7px var(--genbi-shade),
    inset -3px -3px 7px var(--genbi-shine);
}

.genbi-primary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  border: 0;
  color: white;
  font-weight: 700;
  text-decoration: none;
  background: linear-gradient(var(--genbi-blue), #0744c5);
  box-shadow: inset 0 2px 3px #ffffff66, 0 4px 9px #064bc73d;
  cursor: pointer;
}

.genbi-primary:active:not(:disabled) {
  box-shadow: inset 2px 3px 6px #03173b73;
}
.genbi-primary:disabled { opacity: .6; cursor: not-allowed; }
.genbi-page :focus-visible { outline: 3px solid var(--genbi-focus); outline-offset: 3px; }

@media (prefers-reduced-motion: no-preference) and (hover: hover) {
  .genbi-primary { transition: translate 180ms ease-out; }
  .genbi-primary:hover:not(:disabled) { translate: 0 -2px; }
}
```

Contoh pemakaian pada beranda publik dengan tautan ke daftar kegiatan di halaman yang sama.

```html
<main class="genbi-page">
  <section class="genbi-card">
    <h1>GenBI Universitas Majalengka</h1>
    <a class="genbi-primary" href="#kegiatan">Lihat kegiatan</a>
  </section>
  <section id="kegiatan">
    <h2>Kegiatan terbaru</h2>
    <!-- Isi dari data kegiatan yang sudah dipublikasikan. -->
  </section>
</main>
```

## 5. Aturan komponen dan interaksi

| Komponen | Pedoman |
| --- | --- |
| Header | Logo di kiri, navigasi ringkas, dan akses SIMAK yang mudah ditemukan. Gunakan menu lipat di HP jika ruang terbatas. |
| Tombol | Satu aksi utama per kelompok. Tampilkan keadaan fokus, ditekan, memuat, dan nonaktif secara jelas. |
| Input | Gunakan efek cekung, label yang selalu terlihat, serta pesan kesalahan dekat kolom terkait. |
| Kartu | Bayangan terang dari kiri atas dan bayangan gelap ke kanan bawah. Hindari menumpuk banyak kartu timbul di dalam kartu lain. |
| Artikel | Judul, tanggal, foto utama, keterangan foto, dan isi. Pertahankan latar tenang untuk paragraf panjang. |
| Tabel dan statistik | Ratakan angka agar mudah dibandingkan. Pertahankan label dan status saat layar menyempit. |
| Modal | Beri judul, tombol tutup, dan fokus keyboard yang jelas. Kembalikan fokus ke pemicu saat ditutup. |
| WhatsApp | Tampilkan ikon hijau melayang di atas navigasi HP setelah login. Sembunyikan di login dan Super Admin. Pada website publik gunakan kontak organisasi yang disetujui. |
| Footer | Tampilkan identitas organisasi dan hak cipta tanpa nomor versi. Website publik dapat menampilkan tautan sosial resmi. |

### Kontras dan tema

Pasangkan warna teks dan latar dari tema terdekat. Di contoh CSS, setiap panel dengan tema sendiri menggunakan `data-theme="light"` atau `data-theme="dark"`. Di SIMAK, padanannya adalah `data-ui-theme` pada dashboard dan `data-soft-ui` pada login. Gunakan atribut yang sudah ada di proyek.

- Gunakan `--genbi-text` untuk judul dan angka, serta `--genbi-muted` untuk tanggal, label, dan keterangan. Targetkan kontras minimal 4,5:1 untuk teks isi dan 3:1 untuk teks besar. Periksa bagian gradasi yang paling sulit dibaca.
- Uji panel terang di dalam halaman gelap. Di SIMAK, buka simulasi BPH dari Super Admin dan periksa Verifikasi, Peringkat, serta Anggota. Nama, NPM, angka, dan label harus terbaca di kedua tema, termasuk di podium emas, perak, dan perunggu.
- Pada HP, tampilkan data yang lebar sebagai kartu berlabel. Pertahankan akses ke semua aksi yang diizinkan dan hindari tombol ganda. Sisakan ruang di bawah konten untuk navigasi tetap.
- Simpan preferensi tema dan periksa hasilnya setelah halaman dimuat ulang. Jaga latar QR dan dokumen cetak tetap putih.

### Gerakan

- Arahkan transisi tombol dan kartu ke 180–240 ms. Efek naik cukup 2 px.
- Gunakan tilt ringan pada kartu login atau kartu sorotan. Kembalikan posisi saat sentuhan berakhir, kursor keluar, atau pengguna mengetik.
- Biarkan tabel, paragraf, dan daftar panjang tetap stabil. Animasi garis angin dapat berjalan perlahan selama 8–9 detik per putaran.
- Hormati `prefers-reduced-motion: reduce`. Pastikan seluruh aksi tetap tersedia dengan keyboard dan sentuhan.

## 6. Rancangan awal GenBI Web

Urutan beranda yang disarankan adalah navigasi, pengenalan GenBI UNMA, program unggulan, berita terbaru, galeri kegiatan, lalu kontak. Gunakan foto anggota dan kegiatan yang memiliki izin publikasi. Foto rektorat bisa menjadi latar pengenalan atau halaman profil organisasi.

Menu awal dapat mencakup **Beranda**, **Tentang Kami**, **Kepengurusan**, **Program Kerja**, **Berita**, dan **Galeri**. Tempatkan **Masuk ke SIMAK** sebagai tautan tersendiri. Gunakan hanya informasi yang ditujukan untuk publik. Data presensi, NPM, QR anggota, dan hasil evaluasi tetap berada di portal internal.

## 7. Pemeriksaan sebelum rilis

- [ ] Periksa lebar 320, 375, 768, 1024, dan 1440 px. Pastikan judul panjang, menu, dan tombol tidak terpotong.
- [ ] Uji tema terang dan gelap jika tersedia. Periksa teks di atas bagian foto paling terang dan paling gelap.
- [ ] Coba navigasi dengan Tab, Enter, dan Escape. Pastikan fokus terlihat dan ikon tanpa teks memiliki nama aksesibel.
- [ ] Pastikan tombol mengambang tidak menutupi navigasi, tautan, atau tombol aksi.
- [ ] Coba pengurangan gerakan serta keadaan memuat, data kosong, dan gagal.
- [ ] Periksa sumber foto, tautan portal, kontak publik, dan isi halaman sebelum publikasi.

## 8. Rujukan implementasi di SIMAK

Lokasi berikut hanya berlaku di repositori SIMAK. GenBI Web dapat menggunakan struktur folder dan teknologi sendiri.

| Berkas | Contoh yang bisa ditinjau |
| --- | --- |
| `src/pages/LoginPage.css` | Tema terang dan gelap, bayangan, serta komposisi HP |
| `src/components/LoginBackdrop.tsx` | Foto kampus, siluet Ciremai, dan garis angin |
| `src/components/Dashboard.css` | Statistik, tab, tombol, dan kartu agenda |
| `src/components/SoftUI.css` | Warna, bayangan, kolom isian, fokus, dan batas tema |
| `src/components/SimakTheme.tsx` | Pilihan tema yang disimpan di perangkat |
| `src/components/SoftDialog.tsx` | Fokus keyboard dan penutupan dialog |
| `src/components/MobileBottomNav.tsx` | Navigasi bawah dan menu aktif |
| `src/components/DashboardBanner.tsx` | Banner ringkas dengan foto dan SVG |
| `src/components/tiltHandlers.ts` | Respons terhadap kursor dan sentuhan |

Jika kedua proyek mulai memakai komponen yang sama, pisahkan variabel CSS dan aset visual bersama ke paket berversi. Simpan logika autentikasi, peran, dan data internal di SIMAK.

## 9. Melanjutkan pekerjaan di Codex atau OpenCode

Mulai sesi dengan menyebut nama file ini. Saat berganti alat, simpan perubahan di Git dan serahkan ringkasan singkat. Kerjakan satu komponen per giliran agar perubahan mudah ditinjau. Gunakan data contoh dan aset publik saat meminta bantuan model eksternal.

**Prompt untuk memulai GenBI Web**

> Baca GENBI-UNMA-DESIGN-SYSTEM.md dan periksa struktur proyek. Kerjakan navigasi dan bagian pembuka beranda saja. Gunakan logo asli, foto yang sudah tersedia, siluet Ciremai, dan garis angin. Jadikan “Lihat kegiatan” aksi utama dan “Masuk ke SIMAK” tautan terpisah. Gunakan tujuan tautan yang sudah terverifikasi. Jika ada aset atau URL yang kurang, catat apa yang dibutuhkan. Uji tampilan pada 320, 390, 768, dan 1280 px, kedua tema, serta pengurangan gerakan. Laporkan perubahan dan pengujian yang benar-benar dijalankan.

**Prompt untuk meninjau hasil di sesi berikutnya**

> Baca GENBI-UNMA-DESIGN-SYSTEM.md dan tinjau perubahan Git terakhir. Periksa menu HP, kontras judul di atas foto, label sekunder, fokus keyboard, dan gerakan. Laporkan masalah berdasarkan dampak beserta lokasi file dan cara mereproduksinya. Pertahankan keputusan desain yang sudah disetujui.

**Catatan serah terima**

- Bagian selesai dan berkas yang berubah —
- Keputusan desain yang dipertahankan —
- Ukuran layar dan tema yang sudah diuji —
- Masalah tersisa atau aset yang dibutuhkan —
- Satu tugas berikutnya —
