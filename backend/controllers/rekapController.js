const db = require("../config/database");
const {
    getScopedEmployees,
    parseAndValidatePeriod,
    calculateWorkloadMetrics,
} = require("../services/rbacScopeService");

function normalizeLogbookStatus(status) {
    const s = String(status || "").toLowerCase();
    if (s === "draf" || s === "draft") return "Draft";
    if (s === "diajukan" || s === "direview") return "Diajukan";
    if (s === "perlu_revisi" || s === "dikembalikan" || s === "perlu perbaikan") return "Perlu Perbaikan";
    if (s === "divalidasi" || s === "tervalidasi") return "Tervalidasi";
    return "Draft";
}

function buildInClause(ids) {
    if (!ids.length) return { clause: "(0)", params: [] };
    return { clause: `(${ids.map(() => "?").join(",")})`, params: ids };
}

async function getCommitteeMemberships(employeeIds, period) {
    const employees = buildInClause(employeeIds);
    const where = [`a.id_pengguna IN ${employees.clause}`, "a.status_respons IN ('menunggu', 'diterima')"];
    const params = [...employees.params];
    if (period.startDate && period.endDate) {
        where.push("k.periode_mulai <= ? AND k.periode_selesai >= ?");
        params.push(period.endDate, period.startDate);
    }
    const [memberships] = await db.execute(
        `SELECT a.id_pengguna, a.peran, a.status_respons, k.id_kepanitiaan, k.nama_kegiatan,
                k.periode_mulai, k.periode_selesai, k.status_kepanitiaan
         FROM anggota_kepanitiaan a
         JOIN kepanitiaan k ON k.id_kepanitiaan = a.id_kepanitiaan
         WHERE ${where.join(" AND ")}
         ORDER BY k.periode_mulai DESC, k.id_kepanitiaan DESC`,
        params,
    );
    return memberships;
}

function isCommitteeLogbook(logbook) {
    return logbook.id_kepanitiaan != null || logbook.kategori === "Kepanitiaan";
}

/**
 * GET /api/rekap?periode=...&startDate=...&endDate=...&unit=...&pegawai=...
 * UC-18: Rekap Kinerja, Beban Kerja & Presensi
 */
async function getRekapKinerja(req, res) {
    const period = parseAndValidatePeriod({
        periode: req.query.periode,
        startDate: req.query.startDate,
        endDate: req.query.endDate,
    });

    if (!period.valid) {
        return res.status(400).json({ message: period.error });
    }

    try {
        const actor = req.user;
        const includeSelf = ["tendik", "dosen"].includes(actor.roleKey);
        const scopedEmployees = await getScopedEmployees(actor, { includeSelf });

        // Filter opsional unit & pegawai dengan verifikasi RBAC
        const unitFilter = req.query.unit ? String(req.query.unit).trim() : "";
        const pegawaiFilter = req.query.pegawai ? Number(req.query.pegawai) : null;

        if (pegawaiFilter && !scopedEmployees.some((e) => e.id_pengguna === pegawaiFilter)) {
            return res.status(403).json({
                message: "Akses ditolak. Pegawai yang diminta berada di luar lingkup pengawasan Anda.",
            });
        }

        const filteredEmployees = scopedEmployees.filter((emp) => {
            if (pegawaiFilter && emp.id_pengguna !== pegawaiFilter) return false;
            if (unitFilter && unitFilter !== "semua") {
                const matchById = Number(unitFilter) === emp.id_unit;
                const matchByName = emp.nama_unit.toLowerCase() === unitFilter.toLowerCase();
                if (!matchById && !matchByName) return false;
            }
            return true;
        });

        const unitOptions = Array.from(
            new Map(scopedEmployees.map((e) => [e.id_unit, { id_unit: e.id_unit, nama_unit: e.nama_unit }])).values(),
        );
        const pegawaiOptions = scopedEmployees.map((e) => ({
            id_pengguna: e.id_pengguna,
            nama: e.nama,
            nama_jabatan: e.nama_jabatan,
            nama_unit: e.nama_unit,
        }));

        if (filteredEmployees.length === 0) {
            return res.json({
                periode: period.periodeLabel,
                data: [],
                ringkasan: {
                    totalPegawai: 0,
                    totalOverload: 0,
                    rataIndeksBeban: 0,
                    rataProgresTugas: 0,
                    totalLogbookTervalidasi: 0,
                    rataKehadiranPersen: 0,
                },
                filterOptions: { units: unitOptions, pegawai: pegawaiOptions },
            });
        }

        const empIds = filteredEmployees.map((e) => e.id_pengguna);
        const inEmp = buildInClause(empIds);
        const memberships = await getCommitteeMemberships(empIds, period);

        // 1. Penugasan dalam periode + tugas aktif saat ini (untuk indeks beban kerja aktual)
        const taskWhere = [`pg.id_penerima IN ${inEmp.clause}`];
        const taskParams = [...inEmp.params];
        if (period.startDate && period.endDate) {
            taskWhere.push("(pg.tgl_penugasan BETWEEN ? AND ? OR pg.tenggat BETWEEN ? AND ?)");
            taskParams.push(period.startDate, period.endDate, period.startDate, period.endDate);
        }
        const [periodTasks] = await db.execute(
            `SELECT pg.*, p_beri.nama AS nama_pemberi
             FROM penugasan pg
             LEFT JOIN pengguna p_beri ON p_beri.id_pengguna = pg.id_pemberi
             WHERE ${taskWhere.join(" AND ")}
             ORDER BY pg.tenggat ASC, pg.id_penugasan DESC`,
            taskParams,
        );

        const [allActiveTasks] = await db.execute(
            `SELECT pg.id_penugasan, pg.id_penerima, pg.id_kepanitiaan, pg.deskripsi, pg.prioritas, pg.tenggat,
                    pg.status, pg.persen_progres, pg.tgl_penugasan
             FROM penugasan pg
             WHERE pg.id_penerima IN ${inEmp.clause}
               AND pg.status IN ('Ditugaskan', 'Diterima', 'Dikerjakan')`,
            inEmp.params,
        );

        // 2. Logbook dalam periode
        const lbWhere = [`l.id_pengguna IN ${inEmp.clause}`];
        const lbParams = [...inEmp.params];
        if (period.startDate && period.endDate) {
            lbWhere.push("l.tgl_kegiatan BETWEEN ? AND ?");
            lbParams.push(period.startDate, period.endDate);
        }
        const [logbooks] = await db.execute(
            `SELECT l.id_logbook, l.id_pengguna, l.id_kepanitiaan, l.tgl_kegiatan, l.kategori, l.judul,
                    l.uraian, l.hasil, l.periode, l.status
             FROM logbook l
             WHERE ${lbWhere.join(" AND ")}
             ORDER BY l.tgl_kegiatan DESC`,
            lbParams,
        );

        // 3. Presensi dalam periode (cocokkan via id_pengguna atau email)
        const emails = filteredEmployees.map((e) => String(e.username || "").toLowerCase()).filter(Boolean);
        const inEmails = buildInClause(emails);
        const presWhere = [`(pr.id_pengguna IN ${inEmp.clause} OR LOWER(pr.email) IN ${inEmails.clause})`];
        const presParams = [...inEmp.params, ...inEmails.params];
        if (period.startDate && period.endDate) {
            presWhere.push("pr.tgl_sesi BETWEEN ? AND ?");
            presParams.push(period.startDate, period.endDate);
        }
        const [presensiRows] = await db.execute(
            `SELECT pr.*
             FROM presensi pr
             WHERE ${presWhere.join(" AND ")}
             ORDER BY pr.tgl_sesi DESC`,
            presParams,
        );

        // 4. Pelanggaran disiplin dalam periode (tambahan indikator kepatuhan)
        const disWhere = [`pd.id_pegawai IN ${inEmp.clause}`];
        const disParams = [...inEmp.params];
        if (period.startDate && period.endDate) {
            disWhere.push("pd.tgl_kejadian BETWEEN ? AND ?");
            disParams.push(period.startDate, period.endDate);
        }
        const [disiplinRows] = await db.execute(
            `SELECT pd.id_pelanggaran, pd.id_pegawai, pd.jenis_pelanggaran, pd.tgl_kejadian
             FROM pelanggaran_disiplin pd
             WHERE ${disWhere.join(" AND ")}`,
            disParams,
        );

        // 5. Gabungkan per pegawai
        const rows = filteredEmployees.map((emp) => {
            const pTasks = periodTasks.filter((t) => Number(t.id_penerima) === emp.id_pengguna);
            const activeTasks = allActiveTasks.filter((t) => Number(t.id_penerima) === emp.id_pengguna);
            const workload = calculateWorkloadMetrics(activeTasks);
            const committeeTasks = pTasks.filter((task) => task.id_kepanitiaan != null).length;

            const tugasSelesai = pTasks.filter((t) => ["Selesai", "Diverifikasi"].includes(t.status)).length;
            const tugasValidCount = pTasks.filter((t) => !["Dibatalkan", "Ditolak"].includes(t.status));
            const rataProgres = tugasValidCount.length
                ? Math.round(
                      tugasValidCount.reduce((s, t) => s + Number(t.persen_progres || 0), 0) / tugasValidCount.length,
                  )
                : 0;

            const empLogbooks = logbooks.filter((l) => Number(l.id_pengguna) === emp.id_pengguna);
            const committeeLogbooks = empLogbooks.filter(isCommitteeLogbook).length;
            const logbookTervalidasi = empLogbooks.filter(
                (l) => normalizeLogbookStatus(l.status) === "Tervalidasi",
            ).length;
            const logbookDiajukan = empLogbooks.filter(
                (l) => normalizeLogbookStatus(l.status) === "Diajukan",
            ).length;
            const logbookRevisi = empLogbooks.filter(
                (l) => normalizeLogbookStatus(l.status) === "Perlu Perbaikan",
            ).length;

            const empEmail = String(emp.username || "").toLowerCase();
            const empPresensi = presensiRows.filter(
                (pr) => Number(pr.id_pengguna) === emp.id_pengguna || String(pr.email || "").toLowerCase() === empEmail,
            );
            const totalSesi = empPresensi.length;
            const sesiHadirLengkap = empPresensi.filter(
                (pr) => pr.status_sesi === "CLOSED" || Number(pr.event_selesai || 0) >= Number(pr.event_wajib || 4),
            ).length;
            const sesiTerbuka = empPresensi.filter((pr) => pr.status_sesi === "OPEN").length;
            const persenPresensi = totalSesi
                ? Math.round(
                      empPresensi.reduce((acc, pr) => {
                          const wajib = Math.max(1, Number(pr.event_wajib || 4));
                          return acc + (Number(pr.event_selesai || 0) / wajib) * 100;
                      }, 0) / totalSesi,
                  )
                : 0;

            const jumlahPelanggaran = disiplinRows.filter((d) => Number(d.id_pegawai) === emp.id_pengguna).length;

            return {
                id_pengguna: emp.id_pengguna,
                nama: emp.nama,
                username: emp.username,
                nama_role: emp.nama_role,
                nama_jabatan: emp.nama_jabatan,
                id_unit: emp.id_unit,
                nama_unit: emp.nama_unit,
                penugasan: {
                    total_periode: pTasks.length,
                    reguler_periode: pTasks.length - committeeTasks,
                    kepanitiaan_periode: committeeTasks,
                    aktif: workload.tugas_aktif,
                    aktif_kepanitiaan: workload.tugas_aktif_kepanitiaan,
                    selesai: tugasSelesai,
                    rata_progres: rataProgres,
                    mendesak: workload.tugas_mendesak,
                    terlambat: workload.tugas_terlambat,
                },
                jumlah_kepanitiaan: memberships.filter((item) => Number(item.id_pengguna) === emp.id_pengguna).length,
                beban_kerja: {
                    indeks: workload.indeks_beban,
                    poin: workload.poin_beban,
                    kategori: workload.kategori_beban,
                    is_overload: workload.is_overload,
                    ketersediaan_persen: workload.ketersediaan_persen,
                    prioritas_tinggi: workload.prioritas_tinggi,
                },
                logbook: {
                    total: empLogbooks.length,
                    kegiatan: empLogbooks.length - committeeLogbooks,
                    kepanitiaan: committeeLogbooks,
                    tervalidasi: logbookTervalidasi,
                    diajukan: logbookDiajukan,
                    perlu_perbaikan: logbookRevisi,
                },
                presensi: {
                    total_sesi: totalSesi,
                    sesi_lengkap: sesiHadirLengkap,
                    sesi_terbuka: sesiTerbuka,
                    persentase_event: persenPresensi,
                },
                jumlah_pelanggaran: jumlahPelanggaran,
            };
        });

        const totalPegawai = rows.length;
        const ringkasan = {
            totalPegawai,
            totalOverload: rows.filter((r) => r.beban_kerja.is_overload).length,
            rataIndeksBeban: totalPegawai
                ? Math.round(rows.reduce((s, r) => s + r.beban_kerja.indeks, 0) / totalPegawai)
                : 0,
            rataProgresTugas: totalPegawai
                ? Math.round(rows.reduce((s, r) => s + r.penugasan.rata_progres, 0) / totalPegawai)
                : 0,
            totalLogbookTervalidasi: rows.reduce((s, r) => s + r.logbook.tervalidasi, 0),
            rataKehadiranPersen: totalPegawai
                ? Math.round(rows.reduce((s, r) => s + r.presensi.persentase_event, 0) / totalPegawai)
                : 0,
        };

        return res.json({
            periode: period.periodeLabel,
            data: rows,
            ringkasan,
            filterOptions: { units: unitOptions, pegawai: pegawaiOptions },
        });
    } catch (error) {
        console.error("[rekapController] Gagal memuat rekap kinerja:", error);
        return res.status(500).json({ message: "Gagal memuat rekap kinerja, beban kerja, dan presensi." });
    }
}

/**
 * GET /api/rekap/:idPegawai?periode=...&startDate=...&endDate=...
 * Drill-down detail per pegawai (dibatasi RBAC)
 */
async function getDetailRekapPegawai(req, res) {
    const idPegawai = Number(req.params.idPegawai);
    if (!Number.isInteger(idPegawai) || idPegawai <= 0) {
        return res.status(400).json({ message: "ID pegawai tidak valid." });
    }

    const period = parseAndValidatePeriod({
        periode: req.query.periode,
        startDate: req.query.startDate,
        endDate: req.query.endDate,
    });
    if (!period.valid) {
        return res.status(400).json({ message: period.error });
    }

    try {
        const actor = req.user;
        const includeSelf = ["tendik", "dosen"].includes(actor.roleKey);
        const scopedEmployees = await getScopedEmployees(actor, { includeSelf });
        const target = scopedEmployees.find((e) => e.id_pengguna === idPegawai);

        if (!target) {
            return res.status(403).json({
                message: "Akses ditolak. Pegawai tidak berada dalam lingkup wewenang Anda.",
            });
        }
        const memberships = await getCommitteeMemberships([idPegawai], period);

        const taskWhere = ["pg.id_penerima = ?"];
        const taskParams = [idPegawai];
        if (period.startDate && period.endDate) {
            taskWhere.push("(pg.tgl_penugasan BETWEEN ? AND ? OR pg.tenggat BETWEEN ? AND ?)");
            taskParams.push(period.startDate, period.endDate, period.startDate, period.endDate);
        }

        const [tasks] = await db.execute(
            `SELECT pg.*, p_beri.nama AS nama_pemberi, k.nama_kegiatan AS nama_kepanitiaan
             FROM penugasan pg
             LEFT JOIN pengguna p_beri ON p_beri.id_pengguna = pg.id_pemberi
             LEFT JOIN kepanitiaan k ON k.id_kepanitiaan = pg.id_kepanitiaan
             WHERE ${taskWhere.join(" AND ")}
             ORDER BY pg.tenggat ASC, pg.id_penugasan DESC`,
            taskParams,
        );

        const [activeTasks] = await db.execute(
            `SELECT * FROM penugasan
             WHERE id_penerima = ? AND status IN ('Ditugaskan', 'Diterima', 'Dikerjakan')
             ORDER BY tenggat ASC`,
            [idPegawai],
        );

        const lbWhere = ["l.id_pengguna = ?"];
        const lbParams = [idPegawai];
        if (period.startDate && period.endDate) {
            lbWhere.push("l.tgl_kegiatan BETWEEN ? AND ?");
            lbParams.push(period.startDate, period.endDate);
        }
        const [logbooks] = await db.execute(
            `SELECT l.*, k.nama_kegiatan AS nama_kepanitiaan,
                    v.keputusan, v.waktu_validasi, v.status_tanda_tangan, p_val.nama AS nama_validator
             FROM logbook l
             LEFT JOIN kepanitiaan k ON k.id_kepanitiaan = l.id_kepanitiaan
             LEFT JOIN validasi_logbook v ON v.id_validasi = (
                 SELECT v2.id_validasi FROM validasi_logbook v2
                 WHERE v2.id_logbook = l.id_logbook
                 ORDER BY v2.waktu_validasi DESC, v2.id_validasi DESC LIMIT 1
             )
             LEFT JOIN pengguna p_val ON p_val.id_pengguna = v.id_validator
             WHERE ${lbWhere.join(" AND ")}
             ORDER BY l.tgl_kegiatan DESC`,
            lbParams,
        );

        const presWhere = ["(pr.id_pengguna = ? OR LOWER(pr.email) = LOWER(?))"];
        const presParams = [idPegawai, target.username || ""];
        if (period.startDate && period.endDate) {
            presWhere.push("pr.tgl_sesi BETWEEN ? AND ?");
            presParams.push(period.startDate, period.endDate);
        }
        const [presensi] = await db.execute(
            `SELECT pr.* FROM presensi pr WHERE ${presWhere.join(" AND ")} ORDER BY pr.tgl_sesi DESC LIMIT 60`,
            presParams,
        );

        const [pelanggaran] = await db.execute(
            `SELECT pd.*, p_cat.nama AS nama_pencatat
             FROM pelanggaran_disiplin pd
             LEFT JOIN pengguna p_cat ON p_cat.id_pengguna = pd.id_pencatat
             WHERE pd.id_pegawai = ?
             ORDER BY pd.tgl_kejadian DESC`,
            [idPegawai],
        );

        return res.json({
            pegawai: target,
            periode: period.periodeLabel,
            beban_kerja: calculateWorkloadMetrics(activeTasks),
            penugasan: tasks,
            kepanitiaan: memberships,
            logbook: logbooks.map((lb) => ({
                ...lb,
                is_kepanitiaan: isCommitteeLogbook(lb),
                statusLabel: normalizeLogbookStatus(lb.status),
            })),
            presensi,
            pelanggaran,
        });
    } catch (error) {
        console.error("[rekapController] Gagal memuat detail pegawai:", error);
        return res.status(500).json({ message: "Gagal memuat detail kinerja pegawai." });
    }
}

module.exports = {
    getRekapKinerja,
    getDetailRekapPegawai,
};
