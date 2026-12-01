import React, { useState, useEffect, useCallback } from 'react';
import {
  fetchDaftarDisiplin,
  createDisiplinApi,
  updateDisiplinApi,
  downloadBuktiDisiplinApi,
} from '../services/kinerjaApi';

const JENIS_PRESET = [
  'Keterlambatan Kehadiran Berulang',
  'Mangkir Tanpa Keterangan',
  'Pelanggaran Prosedur Kerja / SOP',
  'Keterlambatan Penyelesaian Tugas Kritis',
  'Pelanggaran Etika & Tata Tertib Kantor',
  'Lainnya',
];

function formatDate(val) {
  if (!val) return '-';
  return String(val).slice(0, 10);
}

export default function DisiplinPage({ user }) {
  const [rows, setRows] = useState([]);
  const [pegawaiList, setPegawaiList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');

  // Filter
  const [filterPegawai, setFilterPegawai] = useState('');
  const [search, setSearch] = useState('');

  // Modal Form (Tambah / Ubah)
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [idPegawai, setIdPegawai] = useState('');
  const [jenisPelanggaran, setJenisPelanggaran] = useState(JENIS_PRESET[0]);
  const [jenisKustom, setJenisKustom] = useState('');
  const [tglKejadian, setTglKejadian] = useState(() => new Date().toISOString().slice(0, 10));
  const [uraian, setUraian] = useState('');
  const [buktiFile, setBuktiFile] = useState(null);
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetchDaftarDisiplin(user.id, {
        id_pegawai: filterPegawai || undefined,
        search: search.trim() || undefined,
      });
      setRows(res.data || []);
      setPegawaiList(res.pegawaiBawahan || []);
    } catch (err) {
      setError(err.message || 'Gagal memuat daftar pelanggaran disiplin.');
    } finally {
      setLoading(false);
    }
  }, [user?.id, filterPegawai, search]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openCreateModal = () => {
    setEditingItem(null);
    setIdPegawai(pegawaiList[0] ? String(pegawaiList[0].id_pengguna) : '');
    setJenisPelanggaran(JENIS_PRESET[0]);
    setJenisKustom('');
    setTglKejadian(new Date().toISOString().slice(0, 10));
    setUraian('');
    setBuktiFile(null);
    setFormError('');
    setModalOpen(true);
  };

  const openEditModal = (item) => {
    setEditingItem(item);
    setIdPegawai(String(item.id_pegawai));
    if (JENIS_PRESET.includes(item.jenis_pelanggaran)) {
      setJenisPelanggaran(item.jenis_pelanggaran);
      setJenisKustom('');
    } else {
      setJenisPelanggaran('Lainnya');
      setJenisKustom(item.jenis_pelanggaran || '');
    }
    setTglKejadian(formatDate(item.tgl_kejadian));
    setUraian(item.uraian || '');
    setBuktiFile(null);
    setFormError('');
    setModalOpen(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');
    const finalJenis = jenisPelanggaran === 'Lainnya' ? jenisKustom.trim() : jenisPelanggaran;

    if (!idPegawai || !finalJenis || !tglKejadian || !uraian.trim()) {
      setFormError('Pegawai, jenis pelanggaran, tanggal kejadian, dan uraian wajib diisi.');
      return;
    }

    const fd = new FormData();
    fd.append('id_pegawai', idPegawai);
    fd.append('jenis_pelanggaran', finalJenis);
    fd.append('tgl_kejadian', tglKejadian);
    fd.append('uraian', uraian.trim());
    if (buktiFile) fd.append('bukti', buktiFile);

    setSubmitting(true);
    try {
      if (editingItem) {
        const res = await updateDisiplinApi(user.id, editingItem.id_pelanggaran, fd);
        setBanner(res.message || 'Catatan pelanggaran disiplin berhasil diperbarui.');
      } else {
        const res = await createDisiplinApi(user.id, fd);
        setBanner(res.message || 'Catatan pelanggaran disiplin berhasil disimpan.');
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      setFormError(err.message || 'Gagal menyimpan catatan pelanggaran disiplin.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadBukti = async (item) => {
    try {
      await downloadBuktiDisiplinApi(user.id, item.id_pelanggaran, item.bukti_nama_asli || `bukti_${item.id_pelanggaran}`);
    } catch (err) {
      setError(err.message || 'Gagal mengunduh berkas bukti.');
    }
  };

  return (
    <div className="p-6 md:p-8 max-w-7xl mx-auto w-full flex flex-col gap-6">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-gray-200 p-5 shadow-2xs flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[11px] font-bold tracking-wider uppercase px-2.5 py-0.5 rounded-full bg-[#DCFCE7] text-[#0F5132]">
              UC-21 • Pencatatan Pelanggaran Disiplin
            </span>
            <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800">
              Khusus Kepala Kantor • Terekam di Audit Trail
            </span>
          </div>
          <h1 className="text-2xl font-bold text-[#0B1C30] mt-1.5">Catatan Pelanggaran Disiplin Pegawai</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Pencatatan dan pembaruan pelanggaran disiplin pegawai di bawah pengawasan Anda.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="px-4 py-2.5 rounded-xl bg-[#0F5132] hover:bg-[#14532D] text-white text-sm font-bold shadow-2xs self-start md:self-auto cursor-pointer"
        >
          + Catat Pelanggaran Disiplin
        </button>
      </div>

      {banner && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-[#0F5132] text-sm font-semibold flex items-center justify-between">
          <span>✓ {banner}</span>
          <button type="button" onClick={() => setBanner('')} className="text-xs font-bold cursor-pointer">
            Tutup
          </button>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm font-medium flex items-center justify-between">
          <span>{error}</span>
          <button
            type="button"
            onClick={loadData}
            className="px-3 py-1 rounded-lg bg-red-700 text-white text-xs font-semibold cursor-pointer"
          >
            Muat Ulang
          </button>
        </div>
      )}

      {/* Filter Bar */}
      <div className="bg-white rounded-2xl border border-gray-200 p-4 shadow-2xs flex flex-wrap items-center gap-3">
        <select
          value={filterPegawai}
          onChange={(e) => setFilterPegawai(e.target.value)}
          className="px-3 py-2 rounded-xl border border-gray-300 text-sm bg-white min-w-[220px]"
        >
          <option value="">Semua Pegawai Bawahan</option>
          {pegawaiList.map((p) => (
            <option key={p.id_pengguna} value={p.id_pengguna}>
              {p.nama} ({p.nama_jabatan})
            </option>
          ))}
        </select>

        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cari nama pegawai, jenis pelanggaran, atau uraian..."
          className="flex-1 min-w-[220px] px-3.5 py-2 rounded-xl border border-gray-300 text-sm"
        />

        <button
          type="button"
          onClick={loadData}
          className="px-4 py-2 rounded-xl bg-[#0F5132] hover:bg-[#14532D] text-white text-sm font-semibold cursor-pointer"
        >
          Cari
        </button>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-2xs overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-gray-500">Memuat catatan pelanggaran disiplin...</div>
        ) : rows.length === 0 ? (
          <div className="p-12 text-center">
            <h3 className="text-base font-bold text-[#0B1C30]">Belum ada catatan pelanggaran disiplin</h3>
            <p className="text-sm text-gray-500 mt-1">
              Gunakan tombol <strong>+ Catat Pelanggaran Disiplin</strong> untuk menambahkan catatan baru.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-left text-xs font-bold text-gray-500 uppercase border-b border-gray-200">
                <tr>
                  <th className="px-5 py-3.5">Tanggal</th>
                  <th className="px-4 py-3.5">Pegawai</th>
                  <th className="px-4 py-3.5">Jenis Pelanggaran</th>
                  <th className="px-4 py-3.5">Uraian</th>
                  <th className="px-4 py-3.5">Bukti</th>
                  <th className="px-4 py-3.5 text-center">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {rows.map((item) => (
                  <tr key={item.id_pelanggaran} className="hover:bg-gray-50/70">
                    <td className="px-5 py-3.5 text-xs font-semibold text-gray-700 whitespace-nowrap">
                      {formatDate(item.tgl_kejadian)}
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="font-bold text-[#0B1C30]">{item.nama_pegawai}</div>
                      <div className="text-xs text-gray-500">{item.nama_jabatan}</div>
                    </td>
                    <td className="px-4 py-3.5">
                      <span className="inline-block px-2.5 py-1 rounded-full text-xs font-bold bg-red-50 text-red-800 border border-red-200">
                        {item.jenis_pelanggaran}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-gray-700 max-w-xs">
                      <p className="line-clamp-3">{item.uraian}</p>
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      {item.bukti ? (
                        <button
                          type="button"
                          onClick={() => handleDownloadBukti(item)}
                          className="text-[#0F5132] font-semibold hover:underline cursor-pointer"
                        >
                          📎 {item.bukti_nama_asli || 'Unduh Bukti'}
                        </button>
                      ) : (
                        <span className="text-gray-400">Tidak ada</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-center">
                      <button
                        type="button"
                        onClick={() => openEditModal(item)}
                        className="px-3 py-1.5 rounded-lg border border-[#0F5132] text-[#0F5132] hover:bg-[#0F5132] hover:text-white text-xs font-semibold cursor-pointer"
                      >
                        Ubah
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Tambah / Ubah */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl border border-gray-200 w-full max-w-xl overflow-hidden my-auto">
            <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#0F5132]">
                  UC-21 • {editingItem ? `UBAH CATATAN #${editingItem.id_pelanggaran}` : 'CATATAN BARU'}
                </span>
                <h2 className="text-lg font-bold text-[#0B1C30]">
                  {editingItem ? 'Perbarui Pelanggaran Disiplin' : 'Catat Pelanggaran Disiplin'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="w-8 h-8 rounded-lg hover:bg-gray-100 text-gray-500 font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 flex flex-col gap-4">
              {formError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs font-medium">
                  {formError}
                </div>
              )}

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-[#0B1C30]">
                  Pegawai (Bawahan) <span className="text-red-600">*</span>
                </label>
                <select
                  value={idPegawai}
                  onChange={(e) => setIdPegawai(e.target.value)}
                  className="px-3 py-2.5 rounded-xl border border-gray-300 text-sm bg-white"
                  required
                >
                  <option value="">-- Pilih Pegawai --</option>
                  {pegawaiList.map((p) => (
                    <option key={p.id_pengguna} value={p.id_pengguna}>
                      {p.nama} — {p.nama_jabatan}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-bold text-[#0B1C30]">
                    Jenis Pelanggaran <span className="text-red-600">*</span>
                  </label>
                  <select
                    value={jenisPelanggaran}
                    onChange={(e) => setJenisPelanggaran(e.target.value)}
                    className="px-3 py-2.5 rounded-xl border border-gray-300 text-sm bg-white"
                  >
                    {JENIS_PRESET.map((j) => (
                      <option key={j} value={j}>
                        {j}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-bold text-[#0B1C30]">
                    Tanggal Kejadian <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="date"
                    value={tglKejadian}
                    onChange={(e) => setTglKejadian(e.target.value)}
                    className="px-3 py-2.5 rounded-xl border border-gray-300 text-sm bg-white"
                    required
                  />
                </div>
              </div>

              {jenisPelanggaran === 'Lainnya' && (
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-bold text-[#0B1C30]">
                    Sebutkan Jenis Pelanggaran <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    value={jenisKustom}
                    onChange={(e) => setJenisKustom(e.target.value)}
                    placeholder="Masukkan jenis pelanggaran..."
                    className="px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm"
                    required
                  />
                </div>
              )}

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-[#0B1C30]">
                  Uraian Kejadian <span className="text-red-600">*</span>
                </label>
                <textarea
                  rows={4}
                  value={uraian}
                  onChange={(e) => setUraian(e.target.value)}
                  placeholder="Jelaskan kronologi dan detail pelanggaran disiplin..."
                  className="px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm"
                  required
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-[#0B1C30]">
                  Bukti Pendukung <span className="text-gray-400 font-normal">(Opsional — PDF/JPG/PNG/DOCX, maks 5MB)</span>
                </label>
                <input
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png,.doc,.docx"
                  onChange={(e) => setBuktiFile(e.target.files?.[0] || null)}
                  className="text-xs file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-[#DCFCE7] file:text-[#0F5132] file:font-bold hover:file:bg-[#BBF7D0]"
                />
                {editingItem?.bukti_nama_asli && !buktiFile && (
                  <span className="text-[11px] text-gray-500">
                    Berkas saat ini: <strong>{editingItem.bukti_nama_asli}</strong> (unggah baru jika ingin mengganti)
                  </span>
                )}
              </div>

              <div className="flex justify-end gap-2.5 pt-2 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-gray-300 text-gray-700 text-xs font-bold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 rounded-xl bg-[#0F5132] hover:bg-[#14532D] disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
                >
                  {submitting ? 'Menyimpan...' : editingItem ? 'Simpan Perubahan' : 'Simpan Catatan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
