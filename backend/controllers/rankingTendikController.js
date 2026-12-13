const db = require("../config/database");

function getTodayWib() {
    return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Jakarta",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).format(new Date());
}

function toDateOnlyStr(val) {
    if (!val) return null;
    if (val instanceof Date) {
        const y = val.getFullYear();
        const m = String(val.getMonth() + 1).padStart(2, "0");
        const d = String(val.getDate()).padStart(2, "0");
        return `${y}-${m}-${d}`;
    }
    return String(val).slice(0, 10);
}

function isValidDateStr(val) {
    return typeof val === "string" && /^\d{4}-\d{2}-\d{2}$/.test(val.trim());
}

function isWithinDateRange(dateStr, startDate, endDate) {
    if (!startDate && !endDate) return true;
    if (!dateStr) return false;
    if (startDate && dateStr < startDate) return false;
    if (endDate && dateStr > endDate) return false;
    return true;
}

const VALID_SORTS = new Set([
    "tugas_terbanyak",
    "tugas_tersedikit",
    "total_tugas_terbanyak",
    "total_tugas_tersedikit",
    "logbook_terbanyak",
]);

/**
 * GET /api/rekap-kinerja/ranking-tendik
 * Tahap 7E: Pemeringkatan Tendik Terbaik & Filter Terbanyak-Tersedikit pada Monitoring Atasan
 * Role diizinkan: dekan (Dekan, Wadek I & II), kepalaKantor, kasi, superadmin
 */
async function getRankingTendik(req, res) {
    try {
        const viewer = req.user;
        const roleKey = viewer?.roleKey;
        const sortByRaw = String(req.query.sort_by || "tugas_terbanyak").trim();
        const sortBy = VALID_SORTS.has(sortByRaw) ? sortByRaw : "tugas_terbanyak";
        const search = String(req.query.search || "").trim().toLowerCase();
        const startDate = isValidDateStr(req.query.start_date) ? req.query.start_date.trim() : null;
        const endDate = isValidDateStr(req.query.end_date) ? req.query.end_date.trim() : null;

        let effectiveKasiId = null;
        if (roleKey === "kasi") {
            // Kasi hanya boleh melihat staf Tendik bawahan langsungnya sendiri
            effectiveKasiId = Number(viewer.id_pengguna);
        } else if (req.query.kasi_id && /^\d+$/.test(String(req.query.kasi_id).trim())) {
            effectiveKasiId = Number(req.query.kasi_id);
        }

        const todayWib = getTodayWib();

        // 1. Ambil daftar Tendik aktif sesuai cakupan hierarki
        const params = [];
        let whereClause = "r.nama_role = 'Tendik' AND p.status_akun = 'aktif'";
        if (effectiveKasiId !== null) {
            whereClause += " AND p.id_atasan = ?";
            params.push(effectiveKasiId);
        }

        const [tendikRows] = await db.execute(
            `SELECT p.id_pengguna, p.nama, p.nip, p.username AS email, p.id_atasan,
                    j.nama_jabatan,
                    u.nama_unit,
                    atasan.nama AS nama_kasi,
                    jatasan.nama_jabatan AS jabatan_kasi
             FROM pengguna p
             INNER JOIN \`role\` r ON r.id_role = p.id_role
             LEFT JOIN jabatan j ON j.id_jabatan = p.id_jabatan
             LEFT JOIN unit_kerja u ON u.id_unit = p.id_unit
             LEFT JOIN pengguna atasan ON atasan.id_pengguna = p.id_atasan
             LEFT JOIN jabatan jatasan ON jatasan.id_jabatan = atasan.id_jabatan
             WHERE ${whereClause}
             ORDER BY p.nama ASC`,
            params
        );

        if (tendikRows.length === 0) {
            return res.status(200).json({
                success: true,
                meta: {
                    sort_by: sortBy,
                    kasi_id: effectiveKasiId,
                    start_date: startDate,
                    end_date: endDate,
                    today_wib: todayWib,
                },
                summary: {
                    top_performer: null,
                    total_tendik: 0,
                    rata_rata_tugas_selesai: 0,
                    total_pelanggaran_disiplin: 0,
                    total_pelanggaran_fatal: 0,
                },
                data: [],
            });
        }

        const tendikIds = tendikRows.map((t) => Number(t.id_pengguna));
        const placeholders = tendikIds.map(() => "?").join(",");

        // Inisialisasi accumulator metrik per Tendik
        const metricsMap = new Map();
        for (const t of tendikRows) {
            metricsMap.set(Number(t.id_pengguna), {
                id_pengguna: Number(t.id_pengguna),
                nama: t.nama,
                nip: t.nip || "-",
                email: t.email || "",
                nama_jabatan: t.nama_jabatan || "Tenaga Kependidikan",
                nama_unit: t.nama_unit || "Kantor FTI",
                id_kasi: t.id_atasan ? Number(t.id_atasan) : null,
                nama_kasi: t.nama_kasi || "-",
                jabatan_kasi: t.jabatan_kasi || "-",
                tugas_total_aktif: 0,
                tugas_selesai: 0,
                tugas_tepat_waktu: 0,
                tugas_selesai_terlambat: 0,
                tugas_overdue: 0,
                tugas_terlambat: 0,
                logbook_disetujui: 0,
                pelanggaran_fatal: 0,
                presensi_terlambat: 0,
                total_catatan_disiplin: 0,
            });
        }

        // 2. Agregasi data Penugasan (kecuali status Dibatalkan & Ditolak)
        const [taskRows] = await db.execute(
            `SELECT id_penugasan, id_penerima, status, tenggat, tgl_penugasan, tgl_selesai
             FROM penugasan
             WHERE id_penerima IN (${placeholders})
               AND status NOT IN ('Dibatalkan', 'Ditolak')`,
            tendikIds
        );

        for (const task of taskRows) {
            const m = metricsMap.get(Number(task.id_penerima));
            if (!m) continue;

            const tenggatStr = toDateOnlyStr(task.tenggat);
            const selesaiStr = toDateOnlyStr(task.tgl_selesai);
            const dibuatStr = toDateOnlyStr(task.tgl_penugasan);
            const refDate =
                task.status === "Selesai"
                    ? selesaiStr || dibuatStr || tenggatStr
                    : tenggatStr || dibuatStr;

            if (!isWithinDateRange(refDate, startDate, endDate)) continue;

            if (task.status === "Selesai") {
                m.tugas_selesai += 1;
                if (selesaiStr && tenggatStr && selesaiStr > tenggatStr) {
                    m.tugas_selesai_terlambat += 1;
                } else {
                    m.tugas_tepat_waktu += 1;
                }
            } else {
                m.tugas_total_aktif += 1;
                if (tenggatStr && tenggatStr < todayWib) {
                    m.tugas_overdue += 1;
                }
            }
        }

        // 3. Agregasi Logbook Disetujui
        try {
            const [logbookRows] = await db.execute(
                `SELECT id_pengguna, tgl_kegiatan
                 FROM logbook
                 WHERE id_pengguna IN (${placeholders})
                   AND (validation_status = 'disetujui' OR status = 'divalidasi')`,
                tendikIds
            );

            for (const lb of logbookRows) {
                const m = metricsMap.get(Number(lb.id_pengguna));
                if (!m) continue;
                const tglStr = toDateOnlyStr(lb.tgl_kegiatan);
                if (!isWithinDateRange(tglStr, startDate, endDate)) continue;
                m.logbook_disetujui += 1;
            }
        } catch (err) {
            console.warn("Ranking Tendik - query logbook dilewati:", err.message);
        }

        // 4. Agregasi Pelanggaran Logbook Fatal (discipline_records dari Tahap 7C)
        try {
            const [discRows] = await db.execute(
                `SELECT user_id, event_date
                 FROM discipline_records
                 WHERE user_id IN (${placeholders})
                   AND category = 'pelanggaran_logbook_fatal'`,
                tendikIds
            );

            for (const dr of discRows) {
                const m = metricsMap.get(Number(dr.user_id));
                if (!m) continue;
                const eventStr = toDateOnlyStr(dr.event_date);
                if (!isWithinDateRange(eventStr, startDate, endDate)) continue;
                m.pelanggaran_fatal += 1;
            }
        } catch (err) {
            console.warn("Ranking Tendik - query discipline_records dilewati:", err.message);
        }

        // 5. Agregasi Keterlambatan Presensi (opsional & fault-tolerant)
        try {
            const [presensiRows] = await db.execute(
                `SELECT id_pengguna, tgl_sesi
                 FROM presensi
                 WHERE id_pengguna IN (${placeholders})
                   AND jam_mulai IS NOT NULL
                   AND TIMESTAMPDIFF(MINUTE, CONCAT(tgl_sesi, ' 08:00:00'), jam_mulai) > 0`,
                tendikIds
            );

            for (const pr of presensiRows) {
                const m = metricsMap.get(Number(pr.id_pengguna));
                if (!m) continue;
                const tglStr = toDateOnlyStr(pr.tgl_sesi);
                if (!isWithinDateRange(tglStr, startDate, endDate)) continue;
                m.presensi_terlambat += 1;
            }
        } catch (err) {
            console.warn("Ranking Tendik - query presensi dilewati:", err.message);
        }

        // 6. Agregasi total tugas & catatan disiplin tanpa rumus skor berbobot
        const computedList = Array.from(metricsMap.values()).map((m) => {
            m.tugas_terlambat = m.tugas_overdue + m.tugas_selesai_terlambat;
            m.total_catatan_disiplin =
                m.tugas_terlambat + m.pelanggaran_fatal + m.presensi_terlambat;
            const totalTugas = m.tugas_selesai + m.tugas_total_aktif;

            return {
                ...m,
                total_tugas: totalTugas,
            };
        });

        // 7. Tentukan urutan dasar (original_rank) berdasarkan tugas selesai terbanyak
        const rankedByTasks = [...computedList].sort((a, b) => {
            if (b.tugas_selesai !== a.tugas_selesai) return b.tugas_selesai - a.tugas_selesai;
            if (b.tugas_tepat_waktu !== a.tugas_tepat_waktu) {
                return b.tugas_tepat_waktu - a.tugas_tepat_waktu;
            }
            if (b.total_tugas !== a.total_tugas) return b.total_tugas - a.total_tugas;
            if (a.pelanggaran_fatal !== b.pelanggaran_fatal) {
                return a.pelanggaran_fatal - b.pelanggaran_fatal;
            }
            return a.nama.localeCompare(b.nama, "id");
        });

        rankedByTasks.forEach((item, idx) => {
            item.original_rank = idx + 1;
            item.is_top_performer = idx === 0 && item.tugas_selesai > 0;
            item.is_top_3 = idx < 3 && item.tugas_selesai > 0;
        });

        // 8. Terapkan filter pencarian nama/jabatan/kasi jika ada
        let filtered = rankedByTasks;
        if (search) {
            filtered = rankedByTasks.filter((item) =>
                [item.nama, item.nama_jabatan, item.nama_kasi, item.jabatan_kasi, item.nama_unit]
                    .filter(Boolean)
                    .some((field) => String(field).toLowerCase().includes(search))
            );
        }

        // 9. Terapkan pengurutan sesuai pilihan user (sort_by)
        const sorted = [...filtered].sort((a, b) => {
            if (sortBy === "tugas_tersedikit") {
                if (a.tugas_selesai !== b.tugas_selesai) return a.tugas_selesai - b.tugas_selesai;
                if (a.total_tugas !== b.total_tugas) return a.total_tugas - b.total_tugas;
                return a.nama.localeCompare(b.nama, "id");
            }
            if (sortBy === "total_tugas_terbanyak") {
                if (b.total_tugas !== a.total_tugas) return b.total_tugas - a.total_tugas;
                if (b.tugas_selesai !== a.tugas_selesai) return b.tugas_selesai - a.tugas_selesai;
                return a.nama.localeCompare(b.nama, "id");
            }
            if (sortBy === "total_tugas_tersedikit") {
                if (a.total_tugas !== b.total_tugas) return a.total_tugas - b.total_tugas;
                if (a.tugas_selesai !== b.tugas_selesai) return a.tugas_selesai - b.tugas_selesai;
                return a.nama.localeCompare(b.nama, "id");
            }
            if (sortBy === "logbook_terbanyak") {
                if (b.logbook_disetujui !== a.logbook_disetujui) {
                    return b.logbook_disetujui - a.logbook_disetujui;
                }
                if (b.tugas_selesai !== a.tugas_selesai) return b.tugas_selesai - a.tugas_selesai;
                return a.nama.localeCompare(b.nama, "id");
            }
            // default: tugas_terbanyak
            return a.original_rank - b.original_rank;
        });

        const finalData = sorted.map((item, idx) => ({
            ...item,
            rank: idx + 1,
        }));

        // 10. Ringkasan kartu highlight
        const topPerformerObj = rankedByTasks[0]
            ? {
                  id_pengguna: rankedByTasks[0].id_pengguna,
                  nama: rankedByTasks[0].nama,
                  nama_jabatan: rankedByTasks[0].nama_jabatan,
                  nama_kasi: rankedByTasks[0].nama_kasi,
                  tugas_selesai: rankedByTasks[0].tugas_selesai,
                  total_tugas: rankedByTasks[0].total_tugas,
              }
            : null;

        const totalTendik = finalData.length;
        const totalTugasSelesai = finalData.reduce((acc, cur) => acc + cur.tugas_selesai, 0);
        const rataRataTugasSelesai =
            totalTendik > 0 ? Math.round((totalTugasSelesai / totalTendik) * 10) / 10 : 0;
        const totalPelanggaranDisiplin = finalData.reduce(
            (acc, cur) => acc + cur.total_catatan_disiplin,
            0
        );
        const totalPelanggaranFatal = finalData.reduce(
            (acc, cur) => acc + cur.pelanggaran_fatal,
            0
        );

        return res.status(200).json({
            success: true,
            meta: {
                sort_by: sortBy,
                kasi_id: effectiveKasiId,
                start_date: startDate,
                end_date: endDate,
                today_wib: todayWib,
            },
            summary: {
                top_performer: topPerformerObj,
                total_tendik: totalTendik,
                rata_rata_tugas_selesai: rataRataTugasSelesai,
                total_pelanggaran_disiplin: totalPelanggaranDisiplin,
                total_pelanggaran_fatal: totalPelanggaranFatal,
            },
            data: finalData,
        });
    } catch (error) {
        console.error("getRankingTendik error:", error);
        return res.status(500).json({
            success: false,
            message: "Terjadi kesalahan saat menghitung pemeringkatan Tendik.",
        });
    }
}

module.exports = {
    getRankingTendik,
};
