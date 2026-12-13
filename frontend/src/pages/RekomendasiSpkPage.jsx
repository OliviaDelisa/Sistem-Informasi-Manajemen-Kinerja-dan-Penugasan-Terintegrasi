import React, { useState, useEffect, useCallback } from 'react';
import { fetchCalonRekomendasi, hitungRekomendasiSpk } from '../services/kinerjaApi';

function defaultDueDate() {
  const d = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

export default function RekomendasiSpkPage({ user, onSelectCandidateForAssignment }) {
  const [calonList, setCalonList] = useState([]);
  const [loadingCalon, setLoadingCalon] = useState(true);
  const [calonError, setCalonError] = useState('');

  const [deskripsi, setDeskripsi] = useState('');
  const [prioritas, setPrioritas] = useState('penting');
  const [tenggat, setTenggat] = useState(defaultDueDate);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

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
    if (!tenggat) {
      setFormError('Tenggat waktu wajib diisi.');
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
      <div>
        <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
          Rekomendasi Penerima Tugas (SPK)
        </h1>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Kiri: Parameter SPK */}
        <form
          onSubmit={handleAnalyze}
          className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/80 p-6 shadow-2xs flex flex-col gap-4"
        >
          <h2 className="text-sm font-bold text-slate-900">Parameter Penugasan</h2>

          {formError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
              {formError}
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-slate-700">
              Deskripsi Tugas (opsional)
            </label>
            <textarea
              rows={4}
              value={deskripsi}
              onChange={(e) => setDeskripsi(e.target.value)}
              placeholder="Uraian singkat penugasan..."
              className="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/70 text-xs text-slate-900 focus:bg-white focus:border-[#0F5132] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-slate-700">Prioritas</label>
              <select
                value={prioritas}
                onChange={(e) => setPrioritas(e.target.value)}
                className="h-10 px-3 rounded-xl border border-slate-200 bg-slate-50/70 text-xs font-medium focus:bg-white focus:border-[#0F5132] focus:outline-none"
              >
                <option value="normal">Normal</option>
                <option value="penting">Penting</option>
                <option value="mendesak">Mendesak</option>
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-slate-700">Tenggat</label>
              <input
                type="date"
                min={new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())}
                value={tenggat}
                onChange={(e) => setTenggat(e.target.value)}
                className="h-10 px-3 rounded-xl border border-slate-200 bg-slate-50/70 text-xs font-medium focus:bg-white focus:border-[#0F5132] focus:outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-9 rounded-xl bg-gradient-to-b from-[#115e36] to-[#0b4627] hover:from-[#157041] hover:to-[#0e5430] disabled:opacity-60 text-white text-[11.5px] font-semibold shadow-xs transition-all cursor-pointer"
          >
            {submitting ? 'Menghitung...' : 'Hitung Rekomendasi'}
          </button>
        </form>

        {/* Kanan: Peringkat SPK / Status Bawahan */}
        <div className="lg:col-span-7 flex flex-col gap-4">
          {hasilSpk ? (
            <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-2xs flex flex-col gap-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-sm font-bold text-slate-900">
                  Peringkat Rekomendasi ({hasilSpk.rekomendasi?.length || 0})
                </h2>
                <button
                  type="button"
                  onClick={() => setHasilSpk(null)}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  Reset
                </button>
              </div>

              {!hasilSpk.rekomendasi || hasilSpk.rekomendasi.length === 0 ? (
                <p className="text-xs text-slate-400 py-8 text-center">Tidak ada calon bawahan aktif.</p>
              ) : (
                <div className="flex flex-col gap-3">
                  {hasilSpk.rekomendasi.map((cand) => (
                    <div
                      key={cand.id_pengguna}
                      className={`p-4 rounded-2xl border transition-all ${
                        cand.peringkat === 1 && !cand.is_overload
                          ? 'border-emerald-300 bg-emerald-50/40'
                          : cand.is_overload
                          ? 'border-rose-200 bg-rose-50/30'
                          : 'border-slate-200/80 bg-white'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div
                            className={`w-9 h-9 rounded-xl flex items-center justify-center font-extrabold text-xs shrink-0 ${
                              cand.peringkat === 1 && !cand.is_overload
                                ? 'bg-[#0F5132] text-white'
                                : 'bg-slate-100 text-slate-800'
                            }`}
                          >
                            #{cand.peringkat}
                          </div>
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-sm text-slate-900">{cand.nama}</span>
                              {cand.peringkat === 1 && !cand.is_overload && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-[#0F5132]">
                                  Rekomendasi Utama
                                </span>
                              )}
                              {cand.is_overload && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700">
                                  Overload
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-500">
                              {cand.nama_jabatan} · {cand.nama_unit}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-3 self-end sm:self-center">
                          <div className="text-right">
                            <div className="text-[10px] font-semibold uppercase text-slate-400">Skor</div>
                            <div className="text-lg font-extrabold text-[#0F5132]">{cand.skor_kelayakan}</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleAssignClick(cand)}
                            className="px-3.5 py-2 rounded-xl bg-[#0F5132] hover:bg-[#146c43] text-white text-xs font-bold shadow-2xs cursor-pointer shrink-0"
                          >
                            Tugaskan
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3 pt-3 border-t border-slate-200/60 text-[11px]">
                        <div>
                          <span className="text-slate-400 block">Beban Kerja</span>
                          <strong className="text-slate-800">
                            {cand.indeks_beban_saat_ini} → {cand.indeks_beban_proyeksi}
                          </strong>
                        </div>
                        <div>
                          <span className="text-slate-400 block">Tugas Aktif</span>
                          <strong className="text-slate-800">{cand.tugas_aktif}</strong>
                        </div>
                        <div>
                          <span className="text-slate-400 block">Ketersediaan</span>
                          <strong className="text-[#0F5132]">{cand.ketersediaan_persen}%</strong>
                        </div>
                        <div>
                          <span className="text-slate-400 block">Konflik Tenggat</span>
                          <strong className="text-slate-800">{cand.konflik_tenggat}</strong>
                        </div>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-600">
                        {hasilSpk.kriteria.map(({ key, nama, bobot }) => (
                          <span key={key}>
                            {nama} ({bobot.toLocaleString('id-ID', { maximumFractionDigits: 2 })}%) · {cand.rincian_skor[key].toLocaleString('id-ID')}/100
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-2xs">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-bold text-slate-900">Ketersediaan Bawahan</h2>
                <button
                  type="button"
                  onClick={loadCalon}
                  className="text-xs font-bold text-[#0F5132] hover:underline cursor-pointer"
                >
                  Segarkan
                </button>
              </div>

              {loadingCalon ? (
                <p className="text-xs text-slate-400 py-8 text-center">Memuat...</p>
              ) : calonError ? (
                <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">{calonError}</div>
              ) : calonList.length === 0 ? (
                <p className="text-xs text-slate-400 py-8 text-center">Belum ada bawahan aktif.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {calonList.map((c) => (
                    <div key={c.id_pengguna} className="py-3.5 flex items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-xs sm:text-sm text-slate-900">{c.nama}</span>
                          {c.is_overload && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700">
                              Overload
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500">
                          {c.nama_jabatan} · {c.nama_unit}
                        </div>
                      </div>

                      <div className="flex items-center gap-3 text-right">
                        <div className="text-xs">
                          <div className="font-bold text-slate-900">{c.tugas_aktif} tugas aktif</div>
                          <div className="text-[11px] text-slate-500">
                            Indeks {c.indeks_beban} · Siap {c.ketersediaan_persen}%
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleAssignClick(c)}
                          className="px-3 py-1.5 rounded-xl border border-slate-200 text-[#0F5132] hover:bg-emerald-50 hover:border-emerald-200 text-xs font-bold transition-colors cursor-pointer"
                        >
                          Tugaskan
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
