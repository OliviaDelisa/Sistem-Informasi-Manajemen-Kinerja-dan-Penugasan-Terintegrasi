import { useEffect, useRef, useState } from 'react';
import { hitungRekomendasiSpk } from '../services/kinerjaApi';

export default function AssignmentRecommendation({ userId, input, candidates, onSelect, disabled = false }) {
  const [recommendation, setRecommendation] = useState(null);
  const recommendationRequest = useRef(null);
  useEffect(() => () => recommendationRequest.current?.abort(), []);

  const rankedCandidates = recommendation?.data?.rekomendasi.filter((candidate) =>
    candidates.some((subordinate) => Number(subordinate.id_pengguna) === candidate.id_pengguna)
  ) || [];

  const clearRecommendation = () => {
    recommendationRequest.current?.abort();
    setRecommendation(null);
  };

  const loadRecommendations = async () => {
    if (!input.tenggat) {
      setRecommendation({ error: 'Isi tenggat tugas untuk melihat rekomendasi.' });
      return;
    }

    recommendationRequest.current?.abort();
    const request = new AbortController();
    recommendationRequest.current = request;
    setRecommendation({ loading: true });
    try {
      const result = await hitungRekomendasiSpk(userId, input, request.signal);
      if (!request.signal.aborted) setRecommendation({ data: result });
    } catch (error) {
      if (!request.signal.aborted) {
        setRecommendation({ error: error.message || 'Gagal menghitung rekomendasi.' });
      }
    } finally {
      if (recommendationRequest.current === request) recommendationRequest.current = null;
    }
  };

  return (
    <div className="space-y-2">
      <div className="text-right">
        <button
          type="button"
          onClick={loadRecommendations}
          disabled={recommendation?.loading || disabled || candidates.length === 0}
          className="text-[11px] font-bold text-[#0F5132] hover:underline cursor-pointer disabled:opacity-50"
        >
          {recommendation?.loading ? 'Menghitung…' : recommendation?.data ? 'Hitung ulang' : 'Lihat Rekomendasi Penerima Tugas (SPK)'}
        </button>
      </div>
      {recommendation && (
        <section aria-label="Rekomendasi penerima tugas" aria-busy={Boolean(recommendation.loading)} className="p-3.5 rounded-xl bg-[#F0FDF4] border border-[#BBF7D0] space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-[#0F5132]">Rekomendasi SAW</h3>
            <button type="button" className="text-xs text-slate-600 hover:underline" onClick={clearRecommendation}>Tutup</button>
          </div>
          {recommendation.loading && <p className="text-xs text-slate-600" role="status">Menghitung skor kandidat…</p>}
          {recommendation.error && <p className="text-xs text-rose-700" role="alert">{recommendation.error}</p>}
          {recommendation.data && (
            rankedCandidates.length === 0 ? (
              <p className="text-xs text-slate-600">Tidak ada kandidat aktif yang dapat dipilih.</p>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {rankedCandidates.map((candidate, index) => (
                  <div key={candidate.id_pengguna} className="rounded-lg border border-emerald-100 bg-white p-3">
                    <div className="flex items-start justify-between gap-2">
                      <strong className="text-xs text-slate-900">{index + 1}. {candidate.nama}</strong>
                      <span className="shrink-0 text-xs font-bold text-[#0F5132]">
                        {candidate.skor_kelayakan.toLocaleString('id-ID')} / 100
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600">{candidate.alasan_rekomendasi}</p>
                    <details className="mt-2 text-xs text-slate-600">
                      <summary className="cursor-pointer font-medium">Rincian skor</summary>
                      <ul className="mt-1.5 grid grid-cols-1 sm:grid-cols-2 gap-1">
                        {recommendation.data.kriteria.map(({ key, nama, bobot }) => (
                          <li key={key}>
                            {nama} ({bobot.toLocaleString('id-ID', { maximumFractionDigits: 2 })}%) · {candidate.rincian_skor[key].toLocaleString('id-ID')}/100
                          </li>
                        ))}
                      </ul>
                    </details>
                    <button
                      type="button"
                      onClick={() => {
                        onSelect(String(candidate.id_pengguna));
                        clearRecommendation();
                      }}
                      className="mt-2 rounded-lg border border-emerald-200 px-2.5 py-1.5 text-xs font-semibold text-[#0F5132] hover:bg-emerald-50"
                    >
                      Pilih {candidate.nama}
                    </button>
                  </div>
                ))}
              </div>
            )
          )}
        </section>
      )}
    </div>
  );
}
