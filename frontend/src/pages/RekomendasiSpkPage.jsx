import React, { useState, useEffect, useCallback } from 'react';
import { fetchCalonRekomendasi, hitungRekomendasiSpk } from '../services/kinerjaApi';

function defaultDueDate() {
  const d = new Date();
  d.setDate(d.getDate() + 7);
  return d.toISOString().slice(0, 10);
}

export default function RekomendasiSpkPage({ user, onSelectCandidateForAssignment }) {
  const [calonList, setCalonList] = useState([]);
  const [loadingCalon, setLoadingCalon] = useState(true);
  const [calonError, setCalonError] = useState('');

  // Form SPK
  const [deskripsi, setDeskripsi] = useState('');
  const [prioritas, setPrioritas] = useState('Sedang');
  const [tenggat, setTenggat] = useState(defaultDueDate);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  // Hasil SPK
  const [hasilSpk, setHasilSpk] = useState(null);

  const loadCalon = useCallback(async () => {
    if (!user?.id) return;
    setLoadingCalon(true);
    setCalonError('');
    try {
      const res = await fetchCalonRekomendasi(user.id);
      setCalonList(res.data || []);
    } catch (err) {
      setCalonError(err.message || 'Gagal memuat daftar calon penerima tugas.');
    } finally {
      setLoadingCalon(false);
    }
  }, [user?.id]);

  useEffect(() => {
    loadCalon();
  }, [loadCalon]);

  const handleAnalyze = async (e) => {
    e.preventDefault();
    setFormError('');
    if (!deskripsi.trim() || !tenggat) {
      setFormError('Deskripsi penugasan dan tenggat waktu wajib diisi.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await hitungRekomendasiSpk(user.id, {
        deskripsi: deskripsi.trim(),
        prioritas,
        tenggat,
      });
      setHasilSpk(res);
    } catch (err) {
      setFormError(err.message || 'Gagal menghitung rekomendasi SPK.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAssignClick = (candidate) => {
    if (!onSelectCandidateForAssignment) return;
    onSelectCandidateForAssignment({
      id_penerima: candidate.id_pengguna,
      nama_penerima: candidate.nama,
      prioritas: hasilSpk?.input?.prioritas || prioritas,
      tenggat: hasilSpk?.input?.tenggat || tenggat,
      deskripsi: hasilSpk?.input?.deskripsi || deskripsi.trim(),
    });
  };

  return (
    <div className="p-6 md:p-8 max-w-7xl mx-auto w-full flex flex-col gap-6">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-gray-200 p-5 shadow-2xs">
        <span className="text-[11px] font-bold tracking-wider uppercase px-2.5 py-0.5 rounded-full bg-[#DCFCE7] text-[#0F5132]">
          UC-19 • Sistem Pendukung Keputusan (SPK)
        </span>
        <h1 className="text-2xl font-bold text-[#0B1C30] mt-1.5">Rekomendasi Penerima Tugas</h1>
        <p className="text-sm text-gray-500 mt-0.5">
          Analisis kelayakan calon bawahan berdasarkan beban kerja aktif, ketersediaan jadwal, rekam jejak penyelesaian,
          dan kesesuaian tupoksi.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Kiri: Formulir Parameter SPK */}
        <form
          onSubmit={handleAnalyze}
          className="lg:col-span-5 bg-white rounded-2xl border border-gray-200 p-5 shadow-2xs flex flex-col gap-4"
        >
          <div>
            <h2 className="text-base font-bold text-[#0B1C30]">Parameter Rencana Penugasan</h2>
            <p className="text-xs text-gray-500 mt-0.5">
              Masukkan detail tugas yang akan diberikan untuk melihat peringkat calon penerima terbaik.
            </p>
          </div>

          {formError && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs font-medium">
              {formError}
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-bold text-[#0B1C30]">
              Deskripsi Penugasan <span className="text-red-600">*</span>
            </label>
            <textarea
              rows={4}
              value={deskripsi}
              onChange={(e) => setDeskripsi(e.target.value)}
              placeholder="Contoh: Penyusunan laporan keuangan triwulan dan verifikasi dokumen aset FTI..."
              className="px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0F5132]/30"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold text-[#0B1C30]">
                Prioritas <span className="text-red-600">*</span>
              </label>
              <select
                value={prioritas}
                onChange={(e) => setPrioritas(e.target.value)}
                className="px-3 py-2.5 rounded-xl border border-gray-300 text-sm bg-white"
              >
                <option value="Rendah">Rendah</option>
                <option value="Sedang">Sedang</option>
                <option value="Tinggi">Tinggi</option>
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-bold text-[#0B1C30]">
                Tenggat Waktu <span className="text-red-600">*</span>
              </label>
              <input
                type="date"
                value={tenggat}
                onChange={(e) => setTenggat(e.target.value)}
                className="px-3 py-2.5 rounded-xl border border-gray-300 text-sm bg-white"
              />
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#F0FDF4] border border-[#BBF7D0] text-xs text-[#0F5132]">
            <div className="font-bold mb-1">Bobot Kriteria Penilaian SPK:</div>
            <ul className="grid grid-cols-2 gap-1 text-[11px]">
              <li>• Beban Kerja Saat Ini: <strong>40%</strong></li>
              <li>• Ketersediaan Jadwal: <strong>25%</strong></li>
              <li>• Rekam Jejak Selesai: <strong>20%</strong></li>
              <li>• Kesesuaian Tupoksi: <strong>15%</strong></li>
            </ul>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 rounded-xl bg-[#0F5132] hover:bg-[#14532D] disabled:opacity-60 text-white text-sm font-bold shadow-2xs transition-colors cursor-pointer"
          >
            {submitting ? 'Menghitung Peringkat SPK...' : '✨ Hitung Rekomendasi Penerima'}
          </button>
        </form>

        {/* Kanan: Hasil Peringkat SPK atau Daftar Beban Calon Saat Ini */}
        <div className="lg:col-span-7 flex flex-col gap-4">
          {hasilSpk ? (
            <div className="bg-white rounded-2xl border border-gray-200 p-5 shadow-2xs flex flex-col gap-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-[#0B1C30]">
                    Hasil Peringkat Rekomendasi SPK ({hasilSpk.rekomendasi?.length || 0} Calon)
                  </h2>
                  <p className="text-xs text-gray-500 mt-0.5">{hasilSpk.catatan}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setHasilSpk(null)}
                  className="text-xs font-semibold text-gray-500 hover:text-gray-800 cursor-pointer"
                >
                  Reset
                </button>
              </div>

              {(!hasilSpk.rekomendasi || hasilSpk.rekomendasi.length === 0) ? (
                <p className="text-sm text-gray-500 py-6 text-center">Tidak ada calon bawahan yang memenuhi hierarki.</p>
              ) : (
                <div className="flex flex-col gap-3">
                  {hasilSpk.rekomendasi.map((cand) => (
                    <div
                      key={cand.id_pengguna}
                      className={`p-4 rounded-xl border transition-all ${
                        cand.peringkat === 1 && !cand.is_overload
                          ? 'border-[#0F5132] bg-[#F0FDF4]/60'
                          : cand.is_overload
                          ? 'border-red-200 bg-red-50/30'
                          : 'border-gray-200 bg-white'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                        <div className="flex items-start gap-3">
                          <div
                            className={`w-9 h-9 rounded-xl flex items-center justify-center font-extrabold text-sm shrink-0 ${
                              cand.peringkat === 1 && !cand.is_overload
                                ? 'bg-[#0F5132] text-white'
                                : 'bg-gray-100 text-[#0B1C30]'
                            }`}
                          >
                            #{cand.peringkat}
                          </div>
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-[#0B1C30]">{cand.nama}</span>
                              {cand.peringkat === 1 && !cand.is_overload && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#DCFCE7] text-[#0F5132]">
                                  Paling Direkomendasikan
                                </span>
                              )}
                              {cand.is_overload && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-100 text-red-800 border border-red-200">
                                  Overload
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-gray-500">
                              {cand.nama_jabatan} • {cand.nama_unit}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-3 self-end sm:self-center">
                          <div className="text-right">
                            <div className="text-[10px] font-bold uppercase text-gray-400">Skor SPK</div>
                            <div className="text-xl font-extrabold text-[#0F5132]">{cand.skor_kelayakan}</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleAssignClick(cand)}
                            className="px-3.5 py-2 rounded-xl bg-[#0F5132] hover:bg-[#14532D] text-white text-xs font-bold shadow-2xs cursor-pointer shrink-0"
                          >
                            Pilih &amp; Tugaskan
                          </button>
                        </div>
                      </div>

                      <p className="text-xs text-gray-600 mt-2.5">{cand.alasan_rekomendasi}</p>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3 pt-3 border-t border-gray-200/70 text-[11px]">
                        <div>
                          <span className="text-gray-400 block">Beban Kerja</span>
                          <strong className="text-[#0B1C30]">
                            {cand.indeks_beban_saat_ini} → {cand.indeks_beban_proyeksi}
                          </strong>
                        </div>
                        <div>
                          <span className="text-gray-400 block">Tugas Aktif</span>
                          <strong className="text-[#0B1C30]">{cand.tugas_aktif} tugas</strong>
                        </div>
                        <div>
                          <span className="text-gray-400 block">Ketersediaan</span>
                          <strong className="text-[#0F5132]">{cand.ketersediaan_persen}%</strong>
                        </div>
                        <div>
                          <span className="text-gray-400 block">Skor Tupoksi</span>
                          <strong className="text-[#0B1C30]">{cand.rincian_skor?.kesesuaian || 0}/100</strong>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-gray-200 p-5 shadow-2xs">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-base font-bold text-[#0B1C30]">Status Beban Kerja Calon Bawahan Saat Ini</h2>
                  <p className="text-xs text-gray-500">
                    Diurutkan dari beban kerja paling ringan &amp; ketersediaan tertinggi.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={loadCalon}
                  className="text-xs font-bold text-[#0F5132] hover:underline cursor-pointer"
                >
                  Muat Ulang
                </button>
              </div>

              {loadingCalon ? (
                <p className="text-sm text-gray-500 py-8 text-center">Memuat daftar calon bawahan...</p>
              ) : calonError ? (
                <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs">{calonError}</div>
              ) : calonList.length === 0 ? (
                <p className="text-sm text-gray-500 py-8 text-center">Belum ada calon bawahan aktif dalam hierarki Anda.</p>
              ) : (
                <div className="divide-y divide-gray-100">
                  {calonList.map((c) => (
                    <div key={c.id_pengguna} className="py-3 flex items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-sm text-[#0B1C30]">{c.nama}</span>
                          {c.is_overload && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-100 text-red-800">
                              Overload
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-gray-500">
                          {c.nama_jabatan} • {c.nama_unit}
                        </div>
                      </div>

                      <div className="flex items-center gap-3 text-right">
                        <div className="text-xs">
                          <div className="font-bold text-[#0B1C30]">{c.tugas_aktif} tugas aktif</div>
                          <div className="text-gray-500">
                            Indeks {c.indeks_beban} • Siap {c.ketersediaan_persen}%
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleAssignClick(c)}
                          className="px-3 py-1.5 rounded-lg border border-[#0F5132] text-[#0F5132] hover:bg-[#0F5132] hover:text-white text-xs font-bold cursor-pointer"
                        >
                          Pilih &amp; Tugaskan
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
