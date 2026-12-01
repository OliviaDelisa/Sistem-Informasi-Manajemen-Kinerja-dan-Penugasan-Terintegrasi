const db = require("../config/database");
const { getScopedEmployees, parseAndValidatePeriod, calculateWorkloadMetrics } = require("../services/rbacScopeService");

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
    return {
        clause: `(${ids.map(() => "?").join(",")})`,
        params: ids,
    };
}

/**
 * GET /api/dashboard?periode=YYYY-MM (atau startDate & endDate)
 * UC-03: Dashboard Monitoring Kinerja sesuai RBAC lingkup data
 */
async function getDashboard(req, res) {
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

        // ============================================================
        // 1. SUPERADMIN: Ringkasan sistem + kepanitiaan + impor presensi + audit trail
        // ============================================================
        if (actor.roleKey === "superadmin") {
            const [[akunStats]] = await db.execute(
                `SELECT COUNT(*) AS total_akun,
                        SUM(CASE WHEN status_akun = 'aktif' THEN 1 ELSE 0 END) AS akun_aktif,
                        SUM(CASE WHEN status_akun = 'nonaktif' THEN 1 ELSE 0 END) AS akun_nonaktif,
                        SUM(CASE WHEN terkunci_sampai IS NOT NULL AND terkunci_sampai > NOW() THEN 1 ELSE 0 END) AS akun_terkunci
                 FROM pengguna`,
            );

            const [roleRows] = await db.execute(
                `SELECT r.id_role, r.nama_role, COUNT(p.id_pengguna) AS total
                 FROM \`role\` r
                 LEFT JOIN pengguna p ON p.id_role = r.id_role
                 GROUP BY r.id_role, r.nama_role
                 ORDER BY r.id_role ASC`,
            );

            const [[unitStats]] = await db.execute("SELECT COUNT(*) AS total FROM unit_kerja WHERE aktif = TRUE");
            const [[jabatanStats]] = await db.execute("SELECT COUNT(*) AS total FROM jabatan WHERE aktif = TRUE");

            const [[kepanitiaanStats]] = await db.execute(
                `SELECT COUNT(*) AS total,
                        SUM(CASE WHEN status_kepanitiaan = 'aktif' THEN 1 ELSE 0 END) AS aktif,
                        SUM(CASE WHEN status_kepanitiaan = 'selesai' THEN 1 ELSE 0 END) AS selesai
                 FROM kepanitiaan`,
            );

            const [recentKepanitiaan] = await db.execute(
                `SELECT k.id_kepanitiaan, k.nama_kegiatan, k.periode_mulai, k.periode_selesai,
                        k.status_kepanitiaan, p.nama AS nama_pembuat,
                        (SELECT COUNT(*) FROM anggota_kepanitiaan ak WHERE ak.id_kepanitiaan = k.id_kepanitiaan) AS jumlah_anggota
                 FROM kepanitiaan k
                 LEFT JOIN pengguna p ON p.id_pengguna = k.id_pembuat
                 ORDER BY k.id_kepanitiaan DESC
                 LIMIT 10`,
            );

            const [recentImpor] = await db.execute(
                `SELECT ip.id_impor, ip.nama_berkas, ip.periode, ip.baris_berhasil, ip.baris_gagal,
                        ip.waktu_impor, p.nama AS nama_pengimpor
                 FROM impor_presensi ip
                 LEFT JOIN pengguna p ON p.id_pengguna = ip.id_pengimpor
                 ORDER BY ip.waktu_impor DESC, ip.id_impor DESC
                 LIMIT 5`,
            );

            const auditWhere = [];
            const auditParams = [];
            if (period.startDate && period.endDate) {
                auditWhere.push("DATE(a.waktu) BETWEEN ? AND ?");
                auditParams.push(period.startDate, period.endDate);
            }
            const auditWhereSql = auditWhere.length ? `WHERE ${auditWhere.join(" AND ")}` : "";

            const [recentAudit] = await db.execute(
                `SELECT a.id_aktivitas, a.id_pengguna, a.jenis_aktivitas, a.objek_diubah, a.id_objek,
                        a.keterangan, a.waktu, p.nama AS nama_pengguna, r.nama_role
                 FROM audit_trail a
                 LEFT JOIN pengguna p ON p.id_pengguna = a.id_pengguna
                 LEFT JOIN \`role\` r ON r.id_role = p.id_role
                 ${auditWhereSql}
                 ORDER BY a.waktu DESC, a.id_aktivitas DESC
                 LIMIT 12`,
                auditParams,
            );

            const [akunList] = await db.execute(
                `SELECT p.id_pengguna, p.nama, p.username, p.status_akun, r.nama_role, j.nama_jabatan, u.nama_unit
                 FROM pengguna p
                 INNER JOIN \`role\` r ON r.id_role = p.id_role
                 INNER JOIN jabatan j ON j.id_jabatan = p.id_jabatan
                 INNER JOIN unit_kerja u ON u.id_unit = p.id_unit
                 ORDER BY p.status_akun ASC, p.nama ASC`,
            );

            const isEmpty =
                Number(akunStats.total_akun || 0) === 0 &&
                recentImpor.length === 0 &&
                recentAudit.length === 0;

            return res.json({
                roleKey: "superadmin",
                scopeLabel: "Seluruh Sistem SIM-KP FTI UNAND",
                periode: period.periodeLabel,
                isEmpty,
                systemSummary: {
                    totalAkun: Number(akunStats.total_akun || 0),
                    akunAktif: Number(akunStats.akun_aktif || 0),
                    akunNonaktif: Number(akunStats.akun_nonaktif || 0),
                    akunTerkunci: Number(akunStats.akun_terkunci || 0),
                    totalUnit: Number(unitStats.total || 0),
                    totalJabatan: Number(jabatanStats.total || 0),
                    kepanitiaanTotal: Number(kepanitiaanStats.total || 0),
                    kepanitiaanAktif: Number(kepanitiaanStats.aktif || 0),
                    kepanitiaanSelesai: Number(kepanitiaanStats.selesai || 0),
                    imporTerakhir: recentImpor[0] || null,
                },
                usersByRole: roleRows.map((r) => ({
                    roleId: r.id_role,
                    roleName: r.nama_role,
                    total: Number(r.total || 0),
                })),
                recentImpor,
                recentAudit,
                drilldown: {
                    akunAktif: akunList.filter((a) => a.status_akun === "aktif"),
                    akunNonaktif: akunList.filter((a) => a.status_akun !== "aktif"),
                    kepanitiaan: recentKepanitiaan,
                    imporPresensi: recentImpor,
                    auditTrail: recentAudit,
                },
            });
        }

        // ============================================================
        // 2. NON-SUPERADMIN: Dekan, Kepala Kantor, Kasi, Tendik, Dosen
        // ============================================================
        const includeSelf = ["tendik", "dosen"].includes(actor.roleKey);
        const scopedEmployees = await getScopedEmployees(actor, { includeSelf });
        const employeeIds = scopedEmployees.map((e) => e.id_pengguna);

        const scopeLabelMap = {
            dekan: "Seluruh Pegawai Fakultas Teknologi Informasi",
            kepalaKantor: `Bawahan di Bawah Pengawasan (${actor.nama_unit})`,
            kasi: `Tendik Seksi (${actor.nama_jabatan})`,
            tendik: `Kinerja Pribadi — ${actor.nama}`,
            dosen: `Kinerja Pribadi — ${actor.nama}`,
        };

        if (employeeIds.length === 0) {
            return res.json({
                roleKey: actor.roleKey,
                scopeLabel: scopeLabelMap[actor.roleKey] || actor.nama_unit,
                periode: period.periodeLabel,
                isEmpty: true,
                totalPegawai: 0,
                penugasanSummary: { total: 0, rataProgres: 0, perStatus: {}, mendekatiTenggat: 0 },
                logbookSummary: { total: 0, perStatus: {} },
                presensiSummary: { totalSesi: 0, sesiSelesai: 0, sesiTerbuka: 0, rataKehadiranEvent: 0 },
                distribusiPegawai: [],
                trenBulanan: [],
                drilldown: { penugasan: [], logbook: [], presensi: [] },
            });
        }

        const inEmployees = buildInClause(employeeIds);

        // --- Query Penugasan ---
        const taskWhere = [`pg.id_penerima IN ${inEmployees.clause}`];
        const taskParams = [...inEmployees.params];
        if (period.startDate && period.endDate) {
            taskWhere.push("(pg.tgl_penugasan BETWEEN ? AND ? OR pg.tenggat BETWEEN ? AND ?)");
            taskParams.push(period.startDate, period.endDate, period.startDate, period.endDate);
        }

        const [tasks] = await db.execute(
            `SELECT pg.id_penugasan, pg.id_pemberi, pg.id_penerima, pg.deskripsi, pg.prioritas,
                    pg.tenggat, pg.status, pg.persen_progres, pg.catatan_progres,
                    pg.tgl_penugasan, pg.tgl_selesai,
                    p_terima.nama AS nama_penerima, j_terima.nama_jabatan AS jabatan_penerima,
                    u_terima.nama_unit AS unit_penerima,
                    p_beri.nama AS nama_pemberi
             FROM penugasan pg
             INNER JOIN pengguna p_terima ON p_terima.id_pengguna = pg.id_penerima
             INNER JOIN jabatan j_terima ON j_terima.id_jabatan = p_terima.id_jabatan
             INNER JOIN unit_kerja u_terima ON u_terima.id_unit = p_terima.id_unit
             INNER JOIN pengguna p_beri ON p_beri.id_pengguna = pg.id_pemberi
             WHERE ${taskWhere.join(" AND ")}
             ORDER BY pg.tgl_penugasan DESC, pg.id_penugasan DESC`,
            taskParams,
        );

        // --- Query Logbook ---
        const lbWhere = [`l.id_pengguna IN ${inEmployees.clause}`];
        const lbParams = [...inEmployees.params];
        if (period.startDate && period.endDate) {
            lbWhere.push("l.tgl_kegiatan BETWEEN ? AND ?");
            lbParams.push(period.startDate, period.endDate);
        }

        const [logbooks] = await db.execute(
            `SELECT l.id_logbook, l.id_pengguna, l.tgl_kegiatan, l.kategori, l.judul, l.uraian,
                    l.target, l.hasil, l.periode, l.status, l.tgl_pengajuan,
                    p.nama AS nama_pegawai, u.nama_unit, j.nama_jabatan
             FROM logbook l
             INNER JOIN pengguna p ON p.id_pengguna = l.id_pengguna
             INNER JOIN unit_kerja u ON u.id_unit = p.id_unit
             INNER JOIN jabatan j ON j.id_jabatan = p.id_jabatan
             WHERE ${lbWhere.join(" AND ")}
             ORDER BY l.tgl_kegiatan DESC, l.id_logbook DESC`,
            lbParams,
        );

        // --- Query Presensi ---
        const emails = scopedEmployees.map((e) => String(e.username || "").toLowerCase()).filter(Boolean);
        const inEmails = buildInClause(emails);
        const presWhere = [
            `(pr.id_pengguna IN ${inEmployees.clause} OR LOWER(pr.email) IN ${inEmails.clause})`,
        ];
        const presParams = [...inEmployees.params, ...inEmails.params];
        if (period.startDate && period.endDate) {
            presWhere.push("pr.tgl_sesi BETWEEN ? AND ?");
            presParams.push(period.startDate, period.endDate);
        }

        const [presensiRows] = await db.execute(
            `SELECT pr.id_presensi, pr.id_pengguna, pr.tgl_sesi, pr.nomor_pegawai, pr.nama_pegawai,
                    pr.email, pr.unit, pr.mode_kerja, pr.status_sesi, pr.event_wajib,
                    pr.event_selesai, pr.jam_mulai, pr.jam_akhir
             FROM presensi pr
             WHERE ${presWhere.join(" AND ")}
             ORDER BY pr.tgl_sesi DESC, pr.id_presensi DESC`,
            presParams,
        );

        // --- Hitung Ringkasan Penugasan ---
        const statusKeys = ["Ditugaskan", "Diterima", "Ditolak", "Dikerjakan", "Selesai", "Diverifikasi", "Dibatalkan"];
        const perStatusTugas = Object.fromEntries(statusKeys.map((k) => [k, 0]));
        const today = new Date();
        today.setHours(0, 0, 0, 0);

        let sumProgres = 0;
        let progresCount = 0;
        let mendekatiTenggat = 0;
        let tugasAktifTotal = 0;

        for (const t of tasks) {
            const st = t.status || "Ditugaskan";
            if (perStatusTugas[st] === undefined) perStatusTugas[st] = 0;
            perStatusTugas[st] += 1;

            if (!["Dibatalkan", "Ditolak"].includes(st)) {
                sumProgres += Number(t.persen_progres || 0);
                progresCount += 1;
            }
            if (["Ditugaskan", "Diterima", "Dikerjakan"].includes(st)) {
                tugasAktifTotal += 1;
                if (t.tenggat) {
                    const diffDays = Math.ceil((new Date(t.tenggat) - today) / (1000 * 60 * 60 * 24));
                    if (diffDays <= 7) mendekatiTenggat += 1;
                }
            }
        }

        // --- Hitung Ringkasan Logbook ---
        const perStatusLogbook = {
            Draft: 0,
            Diajukan: 0,
            "Perlu Perbaikan": 0,
            Tervalidasi: 0,
        };
        for (const lb of logbooks) {
            const normalized = normalizeLogbookStatus(lb.status);
            perStatusLogbook[normalized] = (perStatusLogbook[normalized] || 0) + 1;
        }

        // --- Hitung Ringkasan Presensi ---
        const totalSesi = presensiRows.length;
        const sesiSelesai = presensiRows.filter((p) => p.status_sesi === "CLOSED").length;
        const sesiTerbuka = presensiRows.filter((p) => p.status_sesi === "OPEN").length;
        const rataKehadiranEvent = totalSesi
            ? Math.round(
                  presensiRows.reduce((acc, row) => {
                      const wajib = Math.max(1, Number(row.event_wajib || 4));
                      return acc + (Number(row.event_selesai || 0) / wajib) * 100;
                  }, 0) / totalSesi,
              )
            : 0;

        // --- Distribusi kinerja per pegawai (untuk grafik & tabel mini) ---
        const distribusiPegawai = scopedEmployees.map((emp) => {
            const empTasks = tasks.filter((t) => Number(t.id_penerima) === emp.id_pengguna);
            const activeTasks = empTasks.filter((t) => ["Ditugaskan", "Diterima", "Dikerjakan"].includes(t.status));
            const selesaiTasks = empTasks.filter((t) => ["Selesai", "Diverifikasi"].includes(t.status));
            const empLogbooks = logbooks.filter((l) => Number(l.id_pengguna) === emp.id_pengguna);
            const lbValid = empLogbooks.filter((l) => normalizeLogbookStatus(l.status) === "Tervalidasi").length;
            const workload = calculateWorkloadMetrics(activeTasks);

            return {
                id_pengguna: emp.id_pengguna,
                nama: emp.nama,
                jabatan: emp.nama_jabatan,
                unit: emp.nama_unit,
                role: emp.nama_role,
                total_tugas: empTasks.length,
                tugas_aktif: activeTasks.length,
                tugas_selesai: selesaiTasks.length,
                rata_progres: empTasks.length
                    ? Math.round(empTasks.reduce((s, x) => s + Number(x.persen_progres || 0), 0) / empTasks.length)
                    : 0,
                total_logbook: empLogbooks.length,
                logbook_tervalidasi: lbValid,
                indeks_beban: workload.indeks_beban,
                kategori_beban: workload.kategori_beban,
                is_overload: workload.is_overload,
            };
        });

        // --- Tren bulanan (6 bulan terakhir dari data yang ada) ---
        const monthMap = new Map();
        for (const t of tasks) {
            const ym = t.tgl_penugasan ? String(t.tgl_penugasan).slice(0, 7) : null;
            if (!ym) continue;
            if (!monthMap.has(ym)) monthMap.set(ym, { bulan: ym, penugasan: 0, selesai: 0, logbook: 0, tervalidasi: 0 });
            const item = monthMap.get(ym);
            item.penugasan += 1;
            if (["Selesai", "Diverifikasi"].includes(t.status)) item.selesai += 1;
        }
        for (const lb of logbooks) {
            const ym = lb.periode || (lb.tgl_kegiatan ? String(lb.tgl_kegiatan).slice(0, 7) : null);
            if (!ym) continue;
            if (!monthMap.has(ym)) monthMap.set(ym, { bulan: ym, penugasan: 0, selesai: 0, logbook: 0, tervalidasi: 0 });
            const item = monthMap.get(ym);
            item.logbook += 1;
            if (normalizeLogbookStatus(lb.status) === "Tervalidasi") item.tervalidasi += 1;
        }
        const trenBulanan = Array.from(monthMap.values())
            .sort((a, b) => a.bulan.localeCompare(b.bulan))
            .slice(-6);

        const isEmpty = tasks.length === 0 && logbooks.length === 0 && presensiRows.length === 0;

        return res.json({
            roleKey: actor.roleKey,
            scopeLabel: scopeLabelMap[actor.roleKey] || actor.nama_unit,
            periode: period.periodeLabel,
            isEmpty,
            totalPegawai: scopedEmployees.length,
            penugasanSummary: {
                total: tasks.length,
                aktif: tugasAktifTotal,
                selesai: (perStatusTugas.Selesai || 0) + (perStatusTugas.Diverifikasi || 0),
                rataProgres: progresCount ? Math.round(sumProgres / progresCount) : 0,
                mendekatiTenggat,
                perStatus: perStatusTugas,
            },
            logbookSummary: {
                total: logbooks.length,
                perStatus: perStatusLogbook,
            },
            presensiSummary: {
                totalSesi,
                sesiSelesai,
                sesiTerbuka,
                rataKehadiranEvent,
            },
            distribusiPegawai,
            trenBulanan,
            drilldown: {
                penugasan: tasks,
                logbook: logbooks.map((lb) => ({
                    ...lb,
                    statusLabel: normalizeLogbookStatus(lb.status),
                })),
                presensi: presensiRows.slice(0, 100),
            },
        });
    } catch (error) {
        console.error("[dashboardController] Gagal memuat data dashboard:", error);
        return res.status(500).json({ message: "Data dashboard gagal dimuat." });
    }
}

module.exports = { getDashboard };
