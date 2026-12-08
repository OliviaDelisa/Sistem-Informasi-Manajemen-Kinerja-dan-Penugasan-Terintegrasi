import React, { useState, useEffect, useRef } from 'react';
import { fetchOpsiLaporan, downloadLaporanApi } from '../services/kinerjaApi';

export default function UnduhLaporanDialog({ user, onClose }) {
  const dialogRef = useRef(null);
  const [opsi, setOpsi] = useState({ roleKey: '', lingkupOptions: [], units: [], sections: [], pegawai: [] });
  const [loadingOpsi, setLoadingOpsi] = useState(true);

  const [lingkup, setLingkup] = useState('pribadi');
  const [selectedUnit, setSelectedUnit] = useState('');
  const [selectedPegawai, setSelectedPegawai] = useState('');
  const [selectedSection, setSelectedSection] = useState('');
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
  const requiresSection = opsi.roleKey === 'kepalaKantor' && lingkup === 'seksi';
  const requiresUnit = opsi.roleKey === 'dekan' && lingkup === 'unit';
  const section = opsi.sections.find((item) => String(item.id_seksi) === selectedSection);
  const scopedEmployees = requiresSection
    ? opsi.pegawai.filter((person) => section?.pegawai.includes(person.id_pengguna))
    : opsi.pegawai;
  const availableUnits = requiresSection
    ? opsi.units.filter((unit) => scopedEmployees.some((person) => person.id_unit === unit.id_unit))
    : opsi.units;
  const availableEmployees = selectedUnit
    ? scopedEmployees.filter((person) => String(person.id_unit) === selectedUnit)
    : scopedEmployees;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog.open) dialog.showModal();
  }, []);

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
          roleKey: res.roleKey,
          lingkupOptions: res.lingkupOptions || [],
          units: res.units || [],
          sections: res.sections || [],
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

    if ((requiresUnit && !selectedUnit) || (requiresSection && !selectedSection)) {
      setError(requiresUnit ? 'Pilih unit kerja yang akan dilaporkan.' : 'Pilih seksi yang akan dilaporkan.');
      return;
    }
    if (periodMode === 'month' && !periodeMonth) {
      setError('Pilih bulan laporan terlebih dahulu.');
      return;
    }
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
      id_seksi: requiresSection ? Number(selectedSection) : undefined,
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
    <dialog
      ref={dialogRef}
      aria-labelledby="unduh-laporan-title"
      onClose={onClose}
      className="fixed inset-0 m-auto w-[92vw] max-w-3xl max-h-[90dvh] overflow-hidden rounded-2xl border border-slate-200 bg-white p-0 shadow-xl backdrop:bg-slate-900/50"
    >
      <div className="flex max-h-[90dvh] flex-col">
        <div className="flex shrink-0 items-center justify-between gap-4 border-b border-slate-200 px-5 py-4 sm:px-6">
          <h2 id="unduh-laporan-title" className="text-lg font-bold text-slate-900">
            Unduh Laporan Kinerja &amp; Logbook
          </h2>
          <button
            type="button"
            onClick={() => dialogRef.current.close()}
            className="shrink-0 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Tutup
          </button>
        </div>

        <form
          onSubmit={handleDownload}
          className="flex min-h-0 flex-col gap-5 overflow-y-auto p-5 sm:p-6"
        >
          {loadingOpsi ? (
            <div className="py-10 text-center text-xs text-slate-400">Memuat opsi laporan...</div>
          ) : (
            <>
              {error && (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                  {error}
                </div>
              )}

              {successMsg && (
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[#0F5132] text-xs font-semibold">
                  ✓ {successMsg}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold text-slate-700">Lingkup Laporan</label>
                  <select
                    value={lingkup}
                    onChange={(e) => {
                      setLingkup(e.target.value);
                      setSelectedSection('');
                      setSelectedUnit('');
                      setSelectedPegawai('');
                    }}
                    className="h-11 px-3.5 rounded-xl border border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-900 focus:bg-white focus:border-[#0F5132] focus:outline-none"
                  >
                    {opsi.lingkupOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-semibold text-slate-700">Periode</label>
                  <select
                    value={periodMode}
                    onChange={(e) => setPeriodMode(e.target.value)}
                    className="h-11 px-3.5 rounded-xl border border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-900 focus:bg-white focus:border-[#0F5132] focus:outline-none"
                  >
                    <option value="all">Semua Periode</option>
                    <option value="month">Per Bulan</option>
                    <option value="range">Rentang Tanggal</option>
                  </select>
                </div>
              </div>

              {periodMode === 'month' && (
                <div className="flex flex-col gap-1.5 max-w-xs">
                  <label className="text-xs font-semibold text-slate-700">Bulan</label>
                  <input
                    type="month"
                    value={periodeMonth}
                    onChange={(e) => setPeriodeMonth(e.target.value)}
                    className="h-11 px-3.5 rounded-xl border border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-900 focus:bg-white focus:border-[#0F5132] focus:outline-none"
                  />
                </div>
              )}

              {periodMode === 'range' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-lg">
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-semibold text-slate-700">Tanggal Awal</label>
                    <input
                      type="date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="h-11 px-3.5 rounded-xl border border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-900 focus:bg-white focus:border-[#0F5132] focus:outline-none"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-semibold text-slate-700">Tanggal Akhir</label>
                    <input
                      type="date"
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className="h-11 px-3.5 rounded-xl border border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-900 focus:bg-white focus:border-[#0F5132] focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {lingkup !== 'pribadi' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {requiresSection && (
                    <div className="flex flex-col gap-1.5">
                      <label htmlFor="report-section" className="text-xs font-semibold text-slate-700">Seksi</label>
                      <select
                        id="report-section"
                        value={selectedSection}
                        onChange={(e) => {
                          setSelectedSection(e.target.value);
                          setSelectedUnit('');
                          setSelectedPegawai('');
                        }}
                        required
                        className="h-11 px-3.5 rounded-xl border border-slate-200 bg-slate-50/70 text-xs text-slate-900"
                      >
                        <option value="">{opsi.sections.length ? 'Pilih seksi' : 'Belum ada seksi dalam lingkup Anda'}</option>
                        {opsi.sections.map((item) => (
                          <option key={item.id_seksi} value={item.id_seksi}>{item.label} ({item.nama_kasi})</option>
                        ))}
                      </select>
                    </div>
                  )}
                  {(requiresUnit || availableUnits.length > 1) && (
                    <div className="flex flex-col gap-1.5">
                      <label htmlFor="report-unit" className="text-xs font-semibold text-slate-700">Unit Kerja</label>
                      <select
                        id="report-unit"
                        value={selectedUnit}
                        onChange={(e) => {
                          setSelectedUnit(e.target.value);
                          setSelectedPegawai('');
                        }}
                        required={requiresUnit}
                        className="h-11 px-3.5 rounded-xl border border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-900 focus:bg-white focus:border-[#0F5132] focus:outline-none"
                      >
                        <option value="">{requiresUnit ? 'Pilih unit kerja' : 'Semua Unit'}</option>
                        {availableUnits.map((u) => (
                          <option key={u.id_unit} value={u.id_unit}>
                            {u.nama_unit}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {availableEmployees.length > 1 && (!requiresUnit || selectedUnit) && (
                    <div className="flex flex-col gap-1.5">
                      <label htmlFor="report-employee" className="text-xs font-semibold text-slate-700">Pegawai</label>
                      <select
                        id="report-employee"
                        value={selectedPegawai}
                        onChange={(e) => setSelectedPegawai(e.target.value)}
                        className="h-11 px-3.5 rounded-xl border border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-900 focus:bg-white focus:border-[#0F5132] focus:outline-none"
                      >
                        <option value="">Semua Pegawai</option>
                        {availableEmployees.map((p) => (
                          <option key={p.id_pengguna} value={p.id_pengguna}>
                            {p.nama} ({p.nama_jabatan})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-col gap-2">
                <label className="text-xs font-semibold text-slate-700">Format Dokumen</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setFormat('pdf')}
                    className={`p-4 rounded-xl border text-left transition-all cursor-pointer flex items-center gap-3 ${
                      format === 'pdf'
                        ? 'border-[#0F5132] bg-emerald-50/60 ring-2 ring-[#0F5132]/15'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-700 font-extrabold text-xs flex items-center justify-center shrink-0">
                      PDF
                    </div>
                    <div>
                      <div className="font-bold text-sm text-slate-900">Dokumen PDF (.pdf)</div>
                      <span className="text-xs text-slate-500">Siap cetak dengan riwayat approval</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setFormat('xlsx')}
                    className={`p-4 rounded-xl border text-left transition-all cursor-pointer flex items-center gap-3 ${
                      format === 'xlsx'
                        ? 'border-[#0F5132] bg-emerald-50/60 ring-2 ring-[#0F5132]/15'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <div className="w-10 h-10 rounded-xl bg-emerald-50 text-[#0F5132] font-extrabold text-xs flex items-center justify-center shrink-0">
                      XLSX
                    </div>
                    <div>
                      <div className="font-bold text-sm text-slate-900">Excel (.xlsx)</div>
                      <span className="text-xs text-slate-500">Multi-sheet ringkasan &amp; logbook</span>
                    </div>
                  </button>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 flex justify-end">
                <button
                  type="submit"
                  disabled={downloading || !opsi.lingkupOptions.length || (requiresUnit && !selectedUnit) || (requiresSection && !selectedSection)}
                  className="h-9 px-5 rounded-xl bg-gradient-to-b from-[#115e36] to-[#0b4627] hover:from-[#157041] hover:to-[#0e5430] disabled:opacity-60 text-white text-[11.5px] font-semibold shadow-xs cursor-pointer flex items-center gap-2 transition-all"
                >
                  <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="7 10 12 15 17 10" />
                    <line x1="12" y1="15" x2="12" y2="3" />
                  </svg>
                  <span>
                    {downloading
                      ? 'Menyiapkan Laporan...'
                      : `Unduh ${format === 'xlsx' ? 'Excel (.xlsx)' : 'PDF (.pdf)'}`}
                  </span>
                </button>
              </div>
            </>
          )}
        </form>
      </div>
    </dialog>
  );
}
