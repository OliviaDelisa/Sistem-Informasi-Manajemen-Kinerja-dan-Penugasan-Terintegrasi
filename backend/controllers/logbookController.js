const logbookModel = require("../models/logbookModel");
const db = require("../config/database");
const emailService = require("../services/emailService");
const fs = require("fs/promises");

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
        const { idPengguna, tglKegiatan, waktu, kategori, judul, nomorSk, uraian, target,
            berkasNama, berkasUkuran, jenisBerkas, berkasDataBase64, keteranganEviden } = req.body;

        const ownerId = req.user?.id_pengguna || idPengguna;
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

        const result = await logbookModel.createLogbook({
            idPengguna: ownerId,
            tglKegiatan,
            waktu,
            kategori,
            idPenugasan: req.body.idPenugasan,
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

        return res.status(201).json({
            success: true,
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

async function getDekanAssignedLogbooks(req, res) {
    try {
        const supervisorId = req.query.supervisorId || req.query.idPengguna || req.query.userId;
        if (!supervisorId) {
            return res.status(400).json({ success: false, message: "ID Dekan/Wakil Dekan wajib disertakan." });
        }
        const filters = {
            role: req.query.role,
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

        const { evidence, diskPath } = await logbookModel.getEvidenceFile(idLogbook, idBukti, viewerId);
        await fs.access(diskPath);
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
        const data = await logbookModel.getDailyWorksheet(userId, tanggal);
        return res.json({ success: true, data });
    } catch (error) {
        console.error("Gagal memuat worksheet harian:", error);
        return res.status(error.statusCode || 500).json({ success: false, message: error.message });
    }
}

async function reviewDailyWorksheet(req, res) {
    try {
        const reviewerId = req.user?.id_pengguna || req.body.idSupervisor;
        const { idPengguna, tanggal, action, catatanRevisi, aspekRevisi, tenggatRevisi, komentar } = req.body;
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

module.exports = {
    listLogbooks,
    getSummary,
    createLogbook,
    getDailyWorksheet,
    saveWorksheetItem,
    reviewDailyWorksheet,
    getMyCommitteeLogbooks,
    uploadCommitteeEvidence,
    getLogbookAssignments,
    getCommitteeReviewQueue,
    submitRevision,
    getSubordinates,
    getDekanAssignedLogbooks,
    getSubordinateLogbooks,
    reviewSubordinateLogbook,
    getLogbookDetail,
    getLogbookEvidence
};
