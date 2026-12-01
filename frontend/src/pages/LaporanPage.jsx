import React, { useState, useEffect } from 'react';
import { fetchOpsiLaporan, downloadLaporanApi } from '../services/kinerjaApi';

export default function LaporanPage({ user }) {
  const [opsi, setOpsi] = useState({ lingkupOptions: [], units: [], pegawai: [] });
  const [loadingOpsi, setLoadingOpsi] = useState(true);

  const [lingkup, setLingkup] = useState('pribadi');
  const [selectedUnit, setSelectedUnit] = useState('');
  const [selectedPegawai, setSelectedPegawai] = useState('');
  const [periodMode, setPeriodMode] = useState('all');
  const [periodeMonth, setPeriodeMonth] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [format, setFormat] = useState('pdf');

  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    let active = true;
    async function loadOpsi() {
      if (!user?.id) return;
      setLoadingOpsi(true);
      setError('');
      try {
        const res = await fetchOpsiLaporan(user.id);
        if (!active) return;
        setOpsi({
          lingkupOptions: res.lingkupOptions || [],
          units: res.units || [],
          pegawai: res.pegawai || [],
        });
        if (res.lingkupOptions?.length) {
          setLingkup(res.lingkupOptions[0].value);
        }
      } catch (err) {
        if (active) setError(err.message || 'Gagal memuat opsi laporan.');
      } finally {
        if (active) setLoadingOpsi(false);
      }
    }
    loadOpsi();
    return () => {
      active = false;
    };
  }, [user?.id]);

  const handleDownload = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');

    if (periodMode === 'range') {
      if (!startDate || !endDate) {
        setError('Tanggal awal dan tanggal akhir wajib diisi.');
        return;
      }
      if (endDate < startDate) {
        setError('Tanggal akhir tidak boleh lebih awal dari tanggal awal.');
        return;
      }
    }

    const payload = {
      lingkup,
      format,
      periode: periodMode === 'month' ? periodeMonth : 'all',
      startDate: periodMode === 'range' ? startDate : undefined,
      endDate: periodMode === 'range' ? endDate : undefined,
      id_unit: lingkup !== 'pribadi' && selectedUnit ? Number(selectedUnit) : undefined,
      id_pegawai: lingkup !== 'pribadi' && selectedPegawai ? Number(selectedPegawai) : undefined,
    };

    setDownloading(true);
    try {
      const { filename } = await downloadLaporanApi(user.id, payload);
      setSuccessMsg(`Laporan berhasil diunduh: ${filename}`);
    } catch (err) {
      setError(err.message || 'Gagal mengunduh laporan.');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="p-6 md:p-8 max-w-5xl mx-auto w-full flex flex-col gap-6">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-gray-200 p-5 shadow-2xs">
        <span className="text-[11px] font-bold tracking-wider uppercase px-2.5 py-0.5 rounded-full bg-[#DCFCE7] text-[#0F5132]">
          UC-20 • Unduh Laporan Kinerja &amp; Logbook
        </span>
        <h1 className="text-2xl font-bold text-[#0B1C30] mt-1.5">Unduh Laporan Kinerja &amp; Logbook</h1>
        <p className="text-sm text-gray-500 mt-0.5">
          Ekspor dokumen resmi laporan kinerja, penugasan, presensi, dan logbook dalam format PDF atau Excel (.xlsx)
          sesuai lingkup hak akses Anda.
        </p>
      </div>

      {/* Info TTE */}
      <div className="p-4 rounded-2xl bg-[#F0FDF4] border border-[#BBF7D0] flex items-start gap-3">
        <div className="w-9 h-9 rounded-xl bg-[#0F5132] text-white flex items-center justify-center font-bold text-sm shrink-0">
          TTE
        </div>
        <div className="text-xs text-[#0F5132] leading-relaxed">
          <div className="font-bold text-sm">Verifikasi Tanda Tangan Elektronik (TTE)</div>
          <p className="mt-0.5">
            Untuk setiap entri logbook berstatus <strong>Tervalidasi</strong>, laporan PDF dan Excel otomatis
            menyertakan informasi TTE lengkap meliputi <strong>nama validator</strong>, <strong>waktu validasi</strong>,
            <strong> status tanda tangan</strong>, dan <strong>nilai hash SHA-256</strong> dari tabel{' '}
            <code>VALIDASI_LOGBOOK</code>.
          </p>
        </div>
      </div>

      {/* Form Card */}
      <form
        onSubmit={handleDownload}
        className="bg-white rounded-2xl border border-gray-200 p-6 shadow-2xs flex flex-col gap-5"
      >
        {loadingOpsi ? (
          <div className="py-8 text-center text-sm text-gray-500">Memuat konfigurasi lingkup RBAC...</div>
        ) : (
          <>
            {error && (
              <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm font-medium">
                {error}
              </div>
            )}

            {successMsg && (
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-[#0F5132] text-sm font-semibold">
                ✓ {successMsg}
              </div>
            )}

            {/* Lingkup Data */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-[#0B1C30]">
                  Lingkup Laporan <span className="text-red-600">*</span>
                </label>
                <select
                  value={lingkup}
                  onChange={(e) => {
                    setLingkup(e.target.value);
                    setSelectedUnit('');
                    setSelectedPegawai('');
                  }}
                  className="px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm bg-white"
                >
                  {opsi.lingkupOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <span className="text-[11px] text-gray-400">
                  Dibatasi otomatis oleh RBAC backend sesuai peran Anda ({user?.position || user?.roleName}).
                </span>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-[#0B1C30]">
                  Periode Laporan <span className="text-red-600">*</span>
                </label>
                <select
                  value={periodMode}
                  onChange={(e) => setPeriodMode(e.target.value)}
                  className="px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm bg-white"
                >
                  <option value="all">Semua Periode</option>
                  <option value="month">Per Bulan (YYYY-MM)</option>
                  <option value="range">Rentang Tanggal Tertentu</option>
                </select>
              </div>
            </div>

            {periodMode === 'month' && (
              <div className="flex flex-col gap-1.5 max-w-xs">
                <label className="text-xs font-bold text-[#0B1C30]">Pilih Bulan</label>
                <input
                  type="month"
                  value={periodeMonth}
                  onChange={(e) => setPeriodeMonth(e.target.value)}
                  className="px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm bg-white"
                />
              </div>
            )}

            {periodMode === 'range' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-lg">
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-bold text-[#0B1C30]">Tanggal Awal</label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm bg-white"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-bold text-[#0B1C30]">Tanggal Akhir</label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm bg-white"
                  />
                </div>
              </div>
            )}

            {/* Filter opsional Unit / Pegawai jika bukan pribadi */}
            {lingkup !== 'pribadi' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                {opsi.units.length > 1 && (
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-bold text-[#0B1C30]">Filter Unit Kerja (Opsional)</label>
                    <select
                      value={selectedUnit}
                      onChange={(e) => {
                        setSelectedUnit(e.target.value);
                        setSelectedPegawai('');
                      }}
                      className="px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm bg-white"
                    >
                      <option value="">Semua Unit dalam Lingkup</option>
                      {opsi.units.map((u) => (
                        <option key={u.id_unit} value={u.id_unit}>
                          {u.nama_unit}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {opsi.pegawai.length > 1 && (
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-bold text-[#0B1C30]">Filter Pegawai Tertentu (Opsional)</label>
                    <select
                      value={selectedPegawai}
                      onChange={(e) => setSelectedPegawai(e.target.value)}
                      className="px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm bg-white"
                    >
                      <option value="">Semua Pegawai dalam Lingkup</option>
                      {opsi.pegawai.map((p) => (
                        <option key={p.id_pengguna} value={p.id_pengguna}>
                          {p.nama} ({p.nama_jabatan})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            )}

            {/* Format Berkas */}
            <div className="flex flex-col gap-2">
              <label className="text-xs font-bold text-[#0B1C30]">Format Dokumen</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setFormat('pdf')}
                  className={`p-4 rounded-xl border-2 text-left transition-all cursor-pointer ${
                    format === 'pdf'
                      ? 'border-[#0F5132] bg-[#F0FDF4]'
                      : 'border-gray-200 hover:border-gray-300 bg-white'
                  }`}
                >
                  <div className="font-bold text-sm text-[#0B1C30]">Dokumen PDF (.pdf)</div>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Siap cetak dengan kop FTI UNAND, ringkasan kinerja, dan blok TTE + SHA-256.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setFormat('xlsx')}
                  className={`p-4 rounded-xl border-2 text-left transition-all cursor-pointer ${
                    format === 'xlsx'
                      ? 'border-[#0F5132] bg-[#F0FDF4]'
                      : 'border-gray-200 hover:border-gray-300 bg-white'
                  }`}
                >
                  <div className="font-bold text-sm text-[#0B1C30]">Spreadsheet Excel (.xlsx)</div>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Multi-sheet (Ringkasan, Penugasan, Logbook &amp; TTE, Presensi) untuk olah data lanjutan.
                  </p>
                </button>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                disabled={downloading}
                className="px-6 py-3 rounded-xl bg-[#0F5132] hover:bg-[#14532D] disabled:opacity-60 text-white text-sm font-bold shadow-xs cursor-pointer"
              >
                {downloading
                  ? 'Menyiapkan Berkas Laporan...'
                  : `⬇ Unduh Laporan (${format === 'xlsx' ? 'Excel .xlsx' : 'PDF .pdf'})`}
              </button>
            </div>
          </>
        )}
      </form>
    </div>
  );
}
