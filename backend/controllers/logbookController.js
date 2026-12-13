const logbookModel = require("../models/logbookModel");
const db = require("../config/database");
const emailService = require("../services/emailService");
const { getRoleDefinition } = require("../config/rbacConfig");
const { canValidateLogbook, isDekanOnly } = require("../services/logbookAccessService");
const fs = require("fs/promises");

function getTodayWibStr() {
    return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Jakarta",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).format(new Date());
}

async function listLogbooks(req, res) {
    try {
        const userId = req.query.userId || req.query.idPengguna;
        if (!userId) {
            return res.status(400).json({ success: false, message: "ID Pengguna wajib disertakan." });
        }

        const filters = {
            periode: req.query.periode,
            kategori: req.query.kategori,
            status: req.query.status,
            search: req.query.search
        };

        const [data, summary] = await Promise.all([
            logbookModel.findByUserId(userId, filters),
            logbookModel.getSummary(userId, filters.periode)
        ]);

        return res.json({
            success: true,
            data,
            summary
        });
    } catch (error) {
        console.error("Gagal mengambil daftar logbook:", error);
        return res.status(500).json({ success: false, message: "Gagal mengambil data logbook dari database." });
    }
}

async function getSummary(req, res) {
    try {
        const userId = req.query.userId || req.query.idPengguna;
        if (!userId) {
            return res.status(400).json({ success: false, message: "ID Pengguna wajib disertakan." });
        }
        const summary = await logbookModel.getSummary(userId, req.query.periode);
        return res.json({ success: true, summary });
    } catch (error) {
        console.error("Gagal mengambil ringkasan logbook:", error);
        return res.status(500).json({ success: false, message: "Gagal mengambil statistik logbook." });
    }
}

async function getLogbookAssignments(req, res) {
    try {
        const userId = req.user?.id_pengguna || req.query.userId || req.query.idPengguna;
        if (!userId) return res.status(400).json({ success: false, message: "ID Pengguna wajib disertakan." });
        const data = await logbookModel.getLogbookAssignments(userId);
        return res.json({ success: true, data });
    } catch (error) {
        console.error("Gagal mengambil penugasan logbook:", error);
        return res.status(500).json({ success: false, message: "Gagal mengambil daftar penugasan logbook." });
    }
}

async function getCommitteeReviewQueue(req, res) {
    try {
        const reviewerId = req.user?.id_pengguna || req.query.reviewerId || req.query.userId;
        if (!reviewerId) return res.status(400).json({ success: false, message: "ID pemeriksa wajib disertakan." });
        const data = await logbookModel.getCommitteeReviewQueue(reviewerId);
        return res.json({ success: true, data });
    } catch (error) {
        console.error("Gagal mengambil antrean logbook kepanitiaan:", error);
        return res.status(error.statusCode || 500).json({ success: false, message: error.message });
    }
}

async function createLogbook(req, res) {
    try {
        const { idPengguna, waktu, kategori, judul, nomorSk, uraian, target,
            berkasNama, berkasUkuran, jenisBerkas, berkasDataBase64, keteranganEviden } = req.body;

        // FR-01 (Tahap 7C): Paksa tanggal entri logbook menggunakan tanggal hari ini zona waktu WIB (Asia/Jakarta)
        const tglKegiatan = getTodayWibStr();
        const rawProgress = req.body.persenProgres ?? req.body.persen_progres ?? req.body.progress_percentage;
        const parsedProgress =
            rawProgress !== undefined && rawProgress !== null && String(rawProgress).trim() !== ""
                ? Number(rawProgress)
                : null;
        if (parsedProgress !== null && (Number.isNaN(parsedProgress) || parsedProgress < 0 || parsedProgress > 100)) {
            return res.status(400).json({ success: false, message: "Persentase progres logbook harus bernilai 0–100." });
        }

        const ownerId = req.user?.id_pengguna || idPengguna;
        // Patch 7F: Dekan dan Wakil Dekan I/II tidak membuat logbook pribadi
        const creatorDef = getRoleDefinition(req.user);
        if (creatorDef?.code === "LEVEL_1_DEKAN" || creatorDef?.code === "LEVEL_2_WAKIL_DEKAN") {
            return res.status(403).json({
                success: false,
                message: "Dekan dan Wakil Dekan tidak membuat logbook pribadi.",
            });
        }
        if (req.user?.nama_role === "Dosen" && kategori !== "Kepanitiaan") {
            return res.status(403).json({ success: false, message: "Dosen hanya dapat mencatat logbook dengan kategori Kepanitiaan." });
        }
        const manualSourceRoles = ["Dekan / Wakil Dekan", "Kepala Kantor", "Kasi", "Tendik"];
        const isManualSourceRole = manualSourceRoles.includes(req.user?.nama_role);
        const sourceText = kategori === "Penugasan Tambahan"
            ? req.body.sumberPenugasanTambahan : req.body.sumberKepanitiaan;
        const hasValidSourceText = typeof sourceText === "string" && Boolean(sourceText.trim()) && sourceText.trim().length <= 200;
        const validAssignmentSource = req.user?.nama_role === "Dosen"
            ? kategori === "Kepanitiaan" && hasValidSourceText
            : isManualSourceRole && kategori === "Penugasan Tambahan"
                ? hasValidSourceText
                : isManualSourceRole && kategori === "Kepanitiaan"
                    ? hasValidSourceText
                    : kategori === "Penugasan Tupoksi"
                        ? Boolean(req.body.idTupoksi)
                        : Boolean(req.body.idPenugasan);
        if (!ownerId || !tglKegiatan || !judul?.trim() || !uraian?.trim() ||
            !["Penugasan Tupoksi", "Penugasan Tambahan", "Kepanitiaan"].includes(kategori) ||
            !validAssignmentSource ||
            !Number.isFinite(Number(req.body.durasiJam)) || Number(req.body.durasiJam) <= 0) {
            return res.status(400).json({
                success: false,
                message: "Kategori, sumber penugasan, tanggal, judul, uraian, dan durasi positif wajib diisi."
            });
        }

        const idPenugasan = req.body.idPenugasan ?? req.body.assignment_id ?? null;

        const result = await logbookModel.createLogbook({
            idPengguna: ownerId,
            tglKegiatan,
            waktu,
            kategori,
            idPenugasan,
            idTupoksi: req.body.idTupoksi,
            sumberKepanitiaan: req.body.sumberKepanitiaan,
            sumberPenugasanTambahan: req.body.sumberPenugasanTambahan,
            judul,
            nomorSk,
            uraian,
            target,
            hasil: req.body.hasil,
            kuantitas: req.body.kuantitas,
            satuanKuantitas: req.body.satuanKuantitas || req.body.satuan,
            berkasNama,
            berkasUkuran,
            jenisBerkas,
            berkasDataBase64,
            keteranganEviden
        });

        // FR-02 (Tahap 7C): Simpan progres logbook harian & sinkronkan otomatis ke Lini Masa penugasan
        if (parsedProgress !== null && result.idLogbook) {
            await db.execute("UPDATE logbook SET persen_progres = ? WHERE id_logbook = ?", [
                parsedProgress,
                result.idLogbook,
            ]);
        }

        if (idPenugasan) {
            const conn = await db.getConnection();
            try {
                await conn.beginTransaction();
                const [[task]] = await conn.execute(
                    "SELECT * FROM penugasan WHERE id_penugasan = ? LIMIT 1 FOR UPDATE",
                    [Number(idPenugasan)]
                );
                if (task && ["Diterima", "Dikerjakan"].includes(task.status)) {
                    const nextProgress =
                        parsedProgress !== null && parsedProgress > Number(task.persen_progres || 0)
                            ? parsedProgress
                            : Number(task.persen_progres || 0);
                    const nextStatus =
                        nextProgress >= 100
                            ? "Selesai"
                            : task.status === "Diterima"
                              ? "Dikerjakan"
                              : task.status;

                    if (parsedProgress !== null && parsedProgress > Number(task.persen_progres || 0)) {
                        await conn.execute(
                            `UPDATE penugasan
                             SET persen_progres = ?,
                                 status = ?,
                                 catatan_progres = ?,
                                 tgl_selesai = CASE WHEN ? = 'Selesai' THEN ? ELSE tgl_selesai END
                             WHERE id_penugasan = ?`,
                            [nextProgress, nextStatus, `${judul}: ${uraian}`, nextStatus, tglKegiatan, task.id_penugasan]
                        );
                    }

                    const logNote = `[LOGBOOK HARIAN] (${tglKegiatan}) ${judul}: ${uraian}${
                        parsedProgress !== null ? ` (Progres: ${parsedProgress}%)` : ""
                    }`;
                    await conn.execute(
                        `INSERT INTO riwayat_penugasan (id_penugasan, id_pengguna, status_lama, status_baru, progres, catatan, waktu_perubahan)
                         VALUES (?, ?, ?, ?, ?, ?, NOW())`,
                        [task.id_penugasan, ownerId, task.status, nextStatus, nextProgress, logNote]
                    );
                }
                await conn.commit();
            } catch (syncErr) {
                await conn.rollback();
                console.warn("[logbookController] Gagal sinkronisasi logbook harian ke lini masa:", syncErr.message);
            } finally {
                conn.release();
            }
        }

        return res.status(201).json({
            success: true,
            tgl_kegiatan: tglKegiatan,
            message: result.reviewer
                ? `Logbook berhasil dikirim kepada ${result.reviewer.nama} (${result.reviewer.nama_role}) untuk diperiksa.`
                : "Logbook berhasil dicatat. Anda berada pada tahap tertinggi alur validasi.",
            id: result.idLogbook
        });
    } catch (error) {
        console.error("Gagal menyimpan logbook:", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: "Gagal menyimpan logbook ke database: " + error.message
        });
    }
}

async function submitRevision(req, res) {
    try {
        const idLogbook = Number(req.params.id);
        const { idPengguna, revisionNote, tglKegiatan, waktu, kategori, judul, nomorSk, uraian, target, hasil,
            kuantitas, satuan, keterangan, evidenceAction, berkasNama, jenisBerkas, berkasDataBase64, submit } = req.body;

        if (!idLogbook || !idPengguna) {
            return res.status(400).json({ success: false, message: "ID Logbook dan ID Pengguna wajib disertakan." });
        }

        const result = await logbookModel.resubmitRevision(idLogbook, idPengguna, {
            revisionNote, tglKegiatan, waktu, kategori, judul, nomorSk, uraian, target, hasil,
            kuantitas, satuan, keterangan, evidenceAction, berkasNama, jenisBerkas, berkasDataBase64, submit,
        });

        return res.json({
            success: true,
            status: result.status,
            message: submit === false
                ? "Perubahan logbook berhasil disimpan. Status masih Revisi."
                : "Revisi logbook berhasil dikirim ulang ke peninjau."
        });
    } catch (error) {
        console.error("Gagal mengirim revisi logbook:", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: "Gagal mengirim perbaikan logbook: " + error.message
        });
    }
}

async function getSubordinates(req, res) {
    try {
        const supervisorId = req.query.supervisorId || req.query.idPengguna;
        if (!supervisorId) {
            return res.status(400).json({ success: false, message: "ID Supervisor wajib disertakan." });
        }
        const subordinates = await logbookModel.getSubordinates(supervisorId);
        return res.json({ success: true, data: subordinates });
    } catch (error) {
        console.error("Gagal mengambil daftar bawahan:", error);
        return res.status(500).json({ success: false, message: "Gagal mengambil daftar bawahan: " + error.message });
    }
}

// Refactor 7F-2 (Single Source of Truth): GET /api/logbook/monitoring
// Endpoint seragam untuk Dekan (read-only), Wakil Dekan I & II, Kepala Kantor, dan Kasi
async function getMonitoringLogbooks(req, res) {
    try {
        const viewerId = req.user?.id_pengguna || req.query.supervisorId || req.query.userId;
        if (!viewerId) {
            return res.status(401).json({ success: false, message: "Autentikasi pengguna diperlukan." });
        }
        const filters = {
            role: req.query.role,
            status: req.query.status,
            divisi: req.query.divisi || req.query.unit,
            pegawai_id: req.query.pegawai_id || req.query.pegawaiId,
            periode: req.query.periode,
            tanggal: req.query.tanggal,
            search: req.query.search,
        };
        const { mode, rows } = await logbookModel.getUnifiedMonitoringLogbooks(viewerId, filters);
        return res.json({
            success: true,
            mode,
            readOnly: isDekanOnly(req.user) || mode === "dekan_readonly" || mode === "superadmin_readonly",
            data: rows,
        });
    } catch (error) {
        console.error("Gagal mengambil logbook monitoring terpadu:", error);
        return res.status(error.statusCode || 500).json({ success: false, message: error.message });
    }
}

async function getDekanAssignedLogbooks(req, res) {
    try {
        const supervisorId = req.query.supervisorId || req.query.idPengguna || req.query.userId;
        if (!supervisorId) {
            return res.status(400).json({ success: false, message: "ID Dekan/Wakil Dekan wajib disertakan." });
        }
        const filters = {
            role: req.query.role,
            status: req.query.status,
            divisi: req.query.divisi || req.query.unit,
            pegawai_id: req.query.pegawai_id || req.query.pegawaiId,
            periode: req.query.periode,
            tanggal: req.query.tanggal,
            search: req.query.search,
        };
        const data = await logbookModel.getDekanAssignedLogbooks(supervisorId, filters);
        return res.json({ success: true, readOnly: true, data });
    } catch (error) {
        console.error("Gagal mengambil logbook monitoring Dekanat:", error);
        return res.status(error.statusCode || 500).json({ success: false, message: error.message });
    }
}

async function getSubordinateLogbooks(req, res) {
    try {
        const supervisorId = req.query.supervisorId || req.query.idPengguna;
        const subordinateId = req.query.subordinateId;

        if (!supervisorId || !subordinateId) {
            return res.status(400).json({
                success: false,
                message: "ID Supervisor dan ID Bawahan wajib disertakan."
            });
        }

        const filters = {
            periode: req.query.periode,
            status: req.query.status,
            search: req.query.search
        };

        const result = await logbookModel.getSubordinateLogbookData(supervisorId, subordinateId, filters);
        return res.json({ success: true, ...result });
    } catch (error) {
        console.error("Gagal mengambil logbook bawahan:", error);
        const status = error.statusCode || 500;
        return res.status(status).json({ success: false, message: error.message });
    }
}

async function reviewSubordinateLogbook(req, res) {
    try {
        // Patch 7F: Dekan tidak boleh memvalidasi/mereview logbook (pure read-only monitoring)
        if (getRoleDefinition(req.user)?.code === "LEVEL_1_DEKAN") {
            return res.status(403).json({
                success: false,
                message: "Dekan hanya memiliki akses monitoring dan tidak dapat memvalidasi logbook.",
            });
        }
        const idLogbook = Number(req.params.id);
        const {
            idSupervisor,
            action,
            catatanRevisi,
            komentar,
            aspekRevisi,
            tenggatRevisi,
            namaBerkasRevisi,
            offsetRight,
            offsetBottom,
        } = req.body;
        const reviewerId = req.user?.id_pengguna || idSupervisor;

        if (!idLogbook || !reviewerId || !action) {
            return res.status(400).json({
                success: false,
                message: "ID Logbook, ID Supervisor, dan aksi review wajib disertakan."
            });
        }
        if (tenggatRevisi && String(tenggatRevisi).slice(0, 10) < getTodayWibStr()) {
            return res.status(400).json({
                success: false,
                message: "Tenggat revisi tidak boleh sebelum tanggal hari ini."
            });
        }

        const result = await logbookModel.reviewAndValidateLogbook(idLogbook, reviewerId, action, {
            catatanRevisi,
            komentar,
            aspekRevisi,
            tenggatRevisi,
            namaBerkasRevisi,
            offsetRight,
            offsetBottom,
        });

        const actionText = (action === 'validasi' || action === 'sah')
            ? 'divalidasi dan dibubuhi approval oleh atasan yang berwenang'
            : (action === 'simpan_catatan' || action === 'catatan')
            ? 'disimpan catatan evaluasinya'
            : 'diminta revisi';

        // Notifikasi email hasil review/validasi/revisi logbook ke pemilik (non-blocking, fail-safe)
        (async () => {
            const [[row]] = await db.execute(
                `SELECT l.judul, l.uraian, p.nama AS owner_name, p.username AS owner_email
                 FROM logbook l
                 INNER JOIN pengguna p ON p.id_pengguna = l.id_pengguna
                 WHERE l.id_logbook = ? LIMIT 1`,
                [idLogbook]
            );
            const [[reviewer]] = await db.execute("SELECT nama FROM pengguna WHERE id_pengguna = ? LIMIT 1", [reviewerId]);
            if (row) {
                emailService.sendLogbookReviewEmail({
                    to: row.owner_email,
                    ownerName: row.owner_name,
                    reviewerName: reviewer?.nama || "Atasan",
                    action,
                    judul: row.judul || row.uraian || `Logbook #${idLogbook}`,
                    catatan: catatanRevisi || komentar || "",
                    tenggatRevisi,
                });
            }
        })().catch(() => {});

        return res.json({
            success: true,
            message: `Logbook milik ${result.namaBawahan} berhasil ${actionText}.`,
            data: result
        });
    } catch (error) {
        console.error("Gagal mereview logbook bawahan:", error);
        const status = error.statusCode || 500;
        return res.status(status).json({ success: false, message: error.message });
    }
}

async function getLogbookDetail(req, res) {
    try {
        const idLogbook = Number(req.params.id);
        const supervisorId = req.query.supervisorId || req.query.idPengguna;

        if (!idLogbook) {
            return res.status(400).json({ success: false, message: "ID Logbook wajib disertakan." });
        }

        const data = await logbookModel.getLogbookDetail(idLogbook, supervisorId);
        return res.json({ success: true, data });
    } catch (error) {
        console.error("Gagal mengambil detail logbook:", error);
        const status = error.statusCode || 500;
        return res.status(status).json({ success: false, message: error.message });
    }
}

async function getLogbookEvidence(req, res) {
    try {
        const idLogbook = Number(req.params.id);
        const idBukti = Number(req.params.idBukti);
        const viewerId = Number(req.query.viewerId || req.query.userId);
        if (!idLogbook || !idBukti || !viewerId) {
            return res.status(400).json({ success: false, message: "ID logbook, bukti, dan pengguna wajib disertakan." });
        }

        const { evidence, diskPath, dataBerkas } = await logbookModel.getEvidenceFile(idLogbook, idBukti, viewerId);
        let diskAvailable = false;
        if (diskPath) {
            try {
                await fs.access(diskPath);
                diskAvailable = true;
            } catch {
                diskAvailable = false;
            }
        }

        if (diskAvailable) {
            const contentType = await logbookModel.getEvidenceContentType(diskPath, evidence);
            res.set("Content-Type", contentType);
            res.set("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(evidence.nama_berkas)}`);
            res.set("Cache-Control", "private, no-store");
            res.set("X-Content-Type-Options", "nosniff");
            return res.sendFile(diskPath, (sendError) => {
                if (!sendError || res.headersSent) return;
                if (sendError.code === "ENOENT") {
                    return res.status(404).json({ success: false, message: "File bukti kegiatan belum tersedia di penyimpanan." });
                }
                console.error("Gagal mengirim file bukti logbook:", sendError);
                return res.status(500).json({ success: false, message: "Gagal menampilkan file bukti kegiatan." });
            });
        }

        if (dataBerkas) {
            const buf = Buffer.isBuffer(dataBerkas) ? dataBerkas : Buffer.from(dataBerkas);
            if (diskPath) {
                const pathMod = require("path");
                fs.mkdir(pathMod.dirname(diskPath), { recursive: true })
                    .then(() => fs.writeFile(diskPath, buf))
                    .catch(() => {});
            }
            const storedMime = String(evidence.jenis_berkas || "").toLowerCase();
            const contentType = storedMime.startsWith("image/") || storedMime === "application/pdf"
                ? storedMime
                : "application/octet-stream";
            res.set("Content-Type", contentType);
            res.set("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(evidence.nama_berkas)}`);
            res.set("Cache-Control", "private, no-store");
            res.set("X-Content-Type-Options", "nosniff");
            return res.send(buf);
        }

        return res.status(404).json({ success: false, message: "File bukti kegiatan belum tersedia di penyimpanan." });
    } catch (error) {
        if (error.code === "ENOENT") {
            return res.status(404).json({ success: false, message: "File bukti kegiatan belum tersedia di penyimpanan." });
        }
        console.error("Gagal mengambil file bukti logbook:", error);
        return res.status(error.statusCode || 500).json({ success: false, message: error.message });
    }
}

async function getDailyWorksheet(req, res) {
    try {
        const userId = req.query.targetUserId || req.user?.id_pengguna || req.query.userId || req.query.idPengguna;
        const tanggal = req.query.tanggal || new Date().toISOString().slice(0, 10);
        if (!userId) {
            return res.status(400).json({ success: false, message: "ID Pengguna wajib disertakan." });
        }
        const prefetchedUser =
            req.user && Number(req.user.id_pengguna) === Number(userId) ? req.user : null;
        const data = await logbookModel.getDailyWorksheet(userId, tanggal, prefetchedUser);
        return res.json({ success: true, data });
    } catch (error) {
        console.error("Gagal memuat worksheet harian:", error);
        return res.status(error.statusCode || 500).json({ success: false, message: error.message });
    }
}

async function reviewDailyWorksheet(req, res) {
    try {
        // Patch 7F: Dekan tidak boleh memvalidasi worksheet harian (pure read-only monitoring)
        if (getRoleDefinition(req.user)?.code === "LEVEL_1_DEKAN") {
            return res.status(403).json({
                success: false,
                message: "Dekan hanya memiliki akses monitoring dan tidak dapat memvalidasi logbook.",
            });
        }
        const reviewerId = req.user?.id_pengguna || req.body.idSupervisor;
        const { idPengguna, tanggal, action, catatanRevisi, aspekRevisi, tenggatRevisi, komentar } = req.body;
        if (tenggatRevisi && String(tenggatRevisi).slice(0, 10) < getTodayWibStr()) {
            return res.status(400).json({
                success: false,
                message: "Tenggat revisi tidak boleh sebelum tanggal hari ini."
            });
        }
        const result = await logbookModel.reviewDailyWorksheet({
            idPengguna,
            tanggal,
            idSupervisor: reviewerId,
            action,
            catatanRevisi,
            aspekRevisi,
            tenggatRevisi,
            komentar,
        });

        emailService.sendLogbookReviewEmail({
            to: result.ownerEmail,
            ownerName: result.ownerName,
            reviewerName: result.reviewerName,
            action: result.action,
            judul: `Worksheet Harian (${result.tanggal} · ${result.affectedCount} kegiatan)`,
            catatan: catatanRevisi || komentar || "",
            tenggatRevisi,
        });

        return res.json({
            success: true,
            message: result.action === "revisi"
                ? `Worksheet tanggal ${result.tanggal} (${result.affectedCount} item) dikembalikan untuk revisi.`
                : `Worksheet tanggal ${result.tanggal} (${result.affectedCount} item) berhasil divalidasi.`,
            data: result,
        });
    } catch (error) {
        console.error("Gagal memproses validasi worksheet harian:", error);
        return res.status(error.statusCode || 500).json({ success: false, message: error.message });
    }
}

async function saveWorksheetItem(req, res) {
    try {
        const ownerId = req.user?.id_pengguna || req.body.idPengguna;
        if (!ownerId) {
            return res.status(400).json({ success: false, message: "ID Pengguna wajib disertakan." });
        }
        const {
            idLogbook, tglKegiatan, waktu, kategori, idTupoksi, idPenugasan,
            sumberPenugasanTambahan, judul, uraian, target, hasil,
            kuantitas, satuanKuantitas, satuan,
            berkasNama, berkasUkuran, jenisBerkas, berkasDataBase64, keteranganEviden,
        } = req.body;

        if (!idLogbook && (!tglKegiatan || !judul?.trim() || !uraian?.trim())) {
            return res.status(400).json({
                success: false,
                message: "Tanggal, judul/nama tugas, dan uraian kegiatan wajib diisi.",
            });
        }
        if (kategori && kategori === "Kepanitiaan") {
            return res.status(400).json({
                success: false,
                message: "Logbook Kepanitiaan dicatat pada modul Logbook Kepanitiaan.",
            });
        }

        const result = await logbookModel.saveWorksheetItem({
            idPengguna: ownerId,
            idLogbook,
            tglKegiatan,
            waktu: waktu || "08:00 - 16:00",
            kategori: kategori || (idPenugasan ? "Penugasan Tambahan" : "Penugasan Tupoksi"),
            idTupoksi,
            idPenugasan,
            sumberPenugasanTambahan,
            judul,
            uraian,
            target,
            hasil,
            kuantitas,
            satuanKuantitas: satuanKuantitas || satuan,
            berkasNama,
            berkasUkuran,
            jenisBerkas,
            berkasDataBase64,
            keteranganEviden,
        });

        return res.status(idLogbook ? 200 : 201).json({
            success: true,
            message: idLogbook
                ? "Item worksheet harian berhasil diperbarui."
                : "Item worksheet harian berhasil disimpan.",
            id: result.idLogbook,
        });
    } catch (error) {
        console.error("Gagal menyimpan item worksheet:", error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || "Gagal menyimpan item worksheet harian.",
        });
    }
}

async function getMyCommitteeLogbooks(req, res) {
    try {
        const userId = req.user?.id_pengguna || req.query.userId;
        if (!userId) {
            return res.status(400).json({ success: false, message: "ID Pengguna wajib disertakan." });
        }
        const data = await logbookModel.getMyCommitteeLogbooks(userId);
        return res.json({ success: true, data });
    } catch (error) {
        console.error("Gagal memuat logbook kepanitiaan pengguna:", error);
        return res.status(error.statusCode || 500).json({ success: false, message: error.message });
    }
}

async function uploadCommitteeEvidence(req, res) {
    try {
        const userId = req.user?.id_pengguna || req.body.idPengguna;
        const idLogbook = Number(req.params.id);
        if (!userId || !idLogbook) {
            return res.status(400).json({ success: false, message: "ID logbook dan pengguna wajib disertakan." });
        }
        const result = await logbookModel.uploadCommitteeLogbookEvidence({
            idLogbook,
            idPengguna: userId,
            hasil: req.body.hasil,
            berkasDataBase64: req.body.berkasDataBase64,
            jenisBerkas: req.body.jenisBerkas,
            berkasNama: req.body.berkasNama,
        });
        return res.json({
            success: true,
            message: "Bukti dan pembaruan logbook kepanitiaan berhasil disimpan.",
            data: result,
        });
    } catch (error) {
        console.error("Gagal mengunggah bukti logbook kepanitiaan:", error);
        return res.status(error.statusCode || 500).json({ success: false, message: error.message });
    }
}

// FR-03 & FR-04 (Tahap 7C): PATCH /api/logbook/:id/validate
// Validasi logbook oleh atasan langsung (Kasi, Kepala Kantor, Wakil Dekan I & II, Dekan)
// + Penolakan Kesalahan Fatal otomatis masuk ke tabel discipline_records (#74)
async function validateLogbook(req, res) {
    const idLogbook = Number(req.params.id);
    const validatorId = Number(req.user?.id_pengguna);
    const action = String(req.body.action || "").trim().toLowerCase();
    const reason = String(req.body.reason ?? req.body.alasan ?? "").trim();
    const isFatalError =
        req.body.is_fatal_error === true ||
        req.body.is_fatal_error === "true" ||
        req.body.is_fatal_error === 1;

    if (!idLogbook || !validatorId) {
        return res.status(400).json({ success: false, message: "ID logbook atau sesi validator tidak valid." });
    }
    if (!["approve", "revise", "reject"].includes(action)) {
        return res.status(400).json({ success: false, message: "Aksi validasi harus 'approve', 'revise', atau 'reject'." });
    }
    if ((action === "reject" || action === "revise") && !reason) {
        return res.status(400).json({
            success: false,
            message: action === "revise" ? "Catatan revisi logbook wajib diisi." : "Alasan penolakan logbook wajib diisi.",
        });
    }

    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        const [[entry]] = await connection.execute(
            `SELECT l.*,
                    owner.nama AS owner_nama,
                    owner.username AS owner_email,
                    owner.id_atasan AS owner_atasan,
                    ownerRole.nama_role AS owner_role,
                    pg.id_pemberi AS task_giver,
                    pg.is_bypass AS task_is_bypass,
                    pg.status AS task_status,
                    pg.persen_progres AS task_progres
             FROM logbook l
             INNER JOIN pengguna owner ON owner.id_pengguna = l.id_pengguna
             INNER JOIN \`role\` ownerRole ON ownerRole.id_role = owner.id_role
             LEFT JOIN penugasan pg ON pg.id_penugasan = l.id_penugasan
             WHERE l.id_logbook = ?
             LIMIT 1 FOR UPDATE`,
            [idLogbook]
        );
        if (!entry) {
            await connection.rollback();
            return res.status(404).json({ success: false, message: "Entri logbook tidak ditemukan." });
        }
        if (Number(entry.id_pengguna) === validatorId) {
            await connection.rollback();
            return res.status(403).json({ success: false, message: "Anda tidak dapat memvalidasi logbook milik sendiri." });
        }

        // Refactor 7F-2 (Single Source of Truth): Gunakan helper terpusat canValidateLogbook
        if (!canValidateLogbook(req.user, entry)) {
            await connection.rollback();
            const msg = isDekanOnly(req.user)
                ? "Dekan hanya memiliki akses monitoring dan tidak dapat memvalidasi logbook."
                : "Anda tidak memiliki wewenang untuk memvalidasi logbook pegawai ini.";
            return res.status(403).json({ success: false, message: msg });
        }

        const todayWib = getTodayWibStr();
        const judulLabel = entry.judul || entry.uraian || `Logbook #${idLogbook}`;

        if (action === "approve") {
            await connection.execute(
                `UPDATE logbook
                 SET status = 'divalidasi',
                     validation_status = 'disetujui',
                     validated_by = ?,
                     validated_at = NOW(),
                     rejection_reason = NULL,
                     is_fatal_error = FALSE
                 WHERE id_logbook = ?`,
                [validatorId, idLogbook]
            );

            if (entry.id_penugasan) {
                await connection.execute(
                    `INSERT INTO riwayat_penugasan (id_penugasan, id_pengguna, status_lama, status_baru, progres, catatan, waktu_perubahan)
                     VALUES (?, ?, ?, ?, ?, ?, NOW())`,
                    [
                        entry.id_penugasan,
                        validatorId,
                        entry.task_status || "Dikerjakan",
                        entry.task_status || "Dikerjakan",
                        Number(entry.task_progres || entry.persen_progres || 0),
                        `[VALIDASI LOGBOOK: DISETUJUI] Logbook "${judulLabel}" disetujui oleh ${req.user.nama} (${req.user.nama_jabatan}).`,
                    ]
                );
            }

            await connection.execute(
                `INSERT INTO notifikasi (id_penerima, id_pengirim, id_penugasan, jenis, judul, pesan)
                 VALUES (?, ?, ?, 'LOGBOOK_DISETUJUI', ?, ?)`,
                [
                    entry.id_pengguna,
                    validatorId,
                    entry.id_penugasan || null,
                    `Logbook Disetujui oleh ${req.user.nama}`,
                    `Laporan logbook "${judulLabel}" telah divalidasi dan disetujui oleh ${req.user.nama} (${req.user.nama_jabatan}).`,
                ]
            );

            await connection.commit();
            if (entry.owner_email) {
                emailService.sendLogbookReviewEmail({
                    to: entry.owner_email,
                    ownerName: entry.owner_nama,
                    reviewerName: req.user.nama,
                    action: "approve",
                    judul: judulLabel,
                });
            }
            return res.json({
                success: true,
                validation_status: "disetujui",
                is_fatal_error: false,
                message: `Logbook milik ${entry.owner_nama} berhasil disetujui.`,
            });
        }

        if (action === "revise") {
            await connection.execute(
                `UPDATE logbook
                 SET status = 'perlu_revisi',
                     validation_status = 'perlu_revisi',
                     validated_by = ?,
                     validated_at = NOW(),
                     rejection_reason = ?,
                     is_fatal_error = FALSE,
                     id_peninjau_aktif = ?
                 WHERE id_logbook = ?`,
                [validatorId, reason, validatorId, idLogbook]
            );

            await connection.execute(
                `INSERT INTO review_logbook (id_logbook, id_peninjau, komentar, catatan_revisi, status_review, waktu)
                 VALUES (?, ?, ?, ?, 'perlu_revisi', NOW())`,
                [idLogbook, validatorId, reason, reason]
            ).catch(() => {});

            if (entry.id_penugasan) {
                await connection.execute(
                    `INSERT INTO riwayat_penugasan (id_penugasan, id_pengguna, status_lama, status_baru, progres, catatan, waktu_perubahan)
                     VALUES (?, ?, ?, ?, ?, ?, NOW())`,
                    [
                        entry.id_penugasan,
                        validatorId,
                        entry.task_status || "Dikerjakan",
                        entry.task_status || "Dikerjakan",
                        Number(entry.task_progres || entry.persen_progres || 0),
                        `[VALIDASI LOGBOOK: PERLU REVISI] Logbook "${judulLabel}" diminta revisi oleh ${req.user.nama}. Catatan: ${reason}`,
                    ]
                );
            }

            await connection.execute(
                `INSERT INTO notifikasi (id_penerima, id_pengirim, id_penugasan, jenis, judul, pesan, alasan_penolakan)
                 VALUES (?, ?, ?, 'LOGBOOK_REVISI', ?, ?, ?)`,
                [
                    entry.id_pengguna,
                    validatorId,
                    entry.id_penugasan || null,
                    `Permintaan Revisi Logbook dari ${req.user.nama}`,
                    `Logbook "${judulLabel}" diminta untuk diperbaiki oleh ${req.user.nama} (${req.user.nama_jabatan}). Catatan: ${reason}`,
                    reason,
                ]
            );

            await connection.commit();
            if (entry.owner_email) {
                emailService.sendLogbookReviewEmail({
                    to: entry.owner_email,
                    ownerName: entry.owner_nama,
                    reviewerName: req.user.nama,
                    action: "revise",
                    judul: judulLabel,
                    catatan: reason,
                });
            }
            return res.json({
                success: true,
                validation_status: "perlu_revisi",
                is_fatal_error: false,
                message: `Permintaan revisi logbook milik ${entry.owner_nama} telah dikirim.`,
            });
        }

        // action === "reject" (Final — tidak dapat diperbarui lagi)
        const nextValidationStatus = isFatalError ? "ditolak_fatal" : "ditolak";
        const nextLogbookStatus = "dikembalikan";

        await connection.execute(
            `UPDATE logbook
             SET status = ?,
                 validation_status = ?,
                 validated_by = ?,
                 validated_at = NOW(),
                 rejection_reason = ?,
                 is_fatal_error = ?
             WHERE id_logbook = ?`,
            [nextLogbookStatus, nextValidationStatus, validatorId, reason, isFatalError ? 1 : 0, idLogbook]
        );

        let recordedDiscipline = false;
        if (isFatalError) {
            const desc = `Penolakan Logbook Kesalahan Fatal — "${judulLabel}". Alasan validator (${req.user.nama}): ${reason}`;
            const [ins] = await connection.execute(
                `INSERT IGNORE INTO discipline_records
                    (user_id, source_type, source_id, category, description, reported_by, event_date)
                 VALUES (?, 'logbook', ?, 'pelanggaran_logbook_fatal', ?, ?, ?)`,
                [entry.id_pengguna, idLogbook, desc, validatorId, todayWib]
            );
            recordedDiscipline = ins.affectedRows > 0;
        }

        if (entry.id_penugasan) {
            await connection.execute(
                `INSERT INTO riwayat_penugasan (id_penugasan, id_pengguna, status_lama, status_baru, progres, catatan, waktu_perubahan)
                 VALUES (?, ?, ?, ?, ?, ?, NOW())`,
                [
                    entry.id_penugasan,
                    validatorId,
                    entry.task_status || "Dikerjakan",
                    entry.task_status || "Dikerjakan",
                    Number(entry.task_progres || entry.persen_progres || 0),
                    isFatalError
                        ? `[VALIDASI LOGBOOK: DITOLAK FATAL] Logbook "${judulLabel}" ditolak dengan Kesalahan Fatal oleh ${req.user.nama} (otomatis dicatat ke Catatan Disiplin). Alasan: ${reason}`
                        : `[VALIDASI LOGBOOK: DITOLAK] Logbook "${judulLabel}" ditolak oleh ${req.user.nama}. Alasan: ${reason}`,
                ]
            );
        }

        await connection.execute(
            `INSERT INTO notifikasi (id_penerima, id_pengirim, id_penugasan, jenis, judul, pesan, alasan_penolakan)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
                entry.id_pengguna,
                validatorId,
                entry.id_penugasan || null,
                isFatalError ? "LOGBOOK_DITOLAK_FATAL" : "LOGBOOK_DITOLAK",
                isFatalError
                    ? `Logbook Ditolak (Kesalahan Fatal) oleh ${req.user.nama}`
                    : `Logbook Ditolak oleh ${req.user.nama}`,
                isFatalError
                    ? `Logbook "${judulLabel}" ditolak sebagai Kesalahan Fatal oleh ${req.user.nama} dan tercatat otomatis di Catatan Disiplin pimpinan. Alasan: ${reason}`
                    : `Logbook "${judulLabel}" perlu diperbaiki. Alasan: ${reason}`,
                reason,
            ]
        );

        await connection.commit();
        if (entry.owner_email) {
            emailService.sendLogbookReviewEmail({
                to: entry.owner_email,
                ownerName: entry.owner_nama,
                reviewerName: req.user.nama,
                action: "reject",
                judul: judulLabel,
                catatan: reason,
                isFatalError,
            });
        }
        return res.json({
            success: true,
            validation_status: nextValidationStatus,
            is_fatal_error: isFatalError,
            recorded_discipline: recordedDiscipline,
            message: isFatalError
                ? `Logbook milik ${entry.owner_nama} ditolak dengan Kesalahan Fatal dan otomatis dicatat ke Catatan Disiplin.`
                : `Logbook milik ${entry.owner_nama} ditolak untuk diperbaiki.`,
        });
    } catch (error) {
        await connection.rollback();
        console.error("Gagal memvalidasi logbook:", error);
        return res.status(500).json({ success: false, message: "Gagal memproses validasi logbook." });
    } finally {
        connection.release();
    }
}

module.exports = {
    listLogbooks,
    getSummary,
    createLogbook,
    validateLogbook,
    getDailyWorksheet,
    saveWorksheetItem,
    reviewDailyWorksheet,
    getMyCommitteeLogbooks,
    uploadCommitteeEvidence,
    getLogbookAssignments,
    getCommitteeReviewQueue,
    submitRevision,
    getSubordinates,
    getMonitoringLogbooks,
    getDekanAssignedLogbooks,
    getSubordinateLogbooks,
    reviewSubordinateLogbook,
    getLogbookDetail,
    getLogbookEvidence
};
