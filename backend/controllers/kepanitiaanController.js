const fs = require("fs/promises");
const path = require("path");
const crypto = require("crypto");
const db = require("../config/database");
const kepanitiaanModel = require("../models/kepanitiaanModel");
const { getRoleDefinition } = require("../config/rbacConfig");
const {
    extractSkWithGemini,
    matchMembersToCandidates,
} = require("../services/geminiOcrService");
const emailService = require("../services/emailService");

const ROLE_SUPERADMIN = "Superadmin";
const ROLE_DEKAN = "Dekan / Wakil Dekan";
const ROLE_KEPALA_KANTOR = "Kepala Kantor";
const ROLE_ANGGOTA = ["Kepala Kantor", "Kasi", "Dosen", "Tendik"];
const VALID_JENIS_DOKUMEN = ["SK", "Surat Tugas", "Lainnya"];
const PERAN = ["Ketua", "Wakil Ketua", "Sekretaris", "Bendahara", "Anggota"];
const MAX_BERKAS_BYTES = 5 * 1024 * 1024;
const uploadRoot = path.resolve(__dirname, "..", "uploads");
const berkasDirectory = path.join(uploadRoot, "kepanitiaan");

function httpError(statusCode, message) {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
}

function sendError(res, error) {
    const status = error.statusCode || 500;
    if (status >= 500) console.error("kepanitiaan error:", error);
    res.status(status).json({
        success: false,
        message: status >= 500 ? "Terjadi kesalahan pada server." : error.message,
    });
}

async function requireRole(userId, allowedRoles) {
    const id = Number(userId);
    if (!Number.isInteger(id) || id <= 0) throw httpError(401, "Pengguna tidak teridentifikasi.");
    const [[user]] = await db.execute(
        `SELECT p.id_pengguna, p.nama, p.status_akun, r.nama_role, j.nama_jabatan
         FROM pengguna p
         JOIN \`role\` r ON r.id_role = p.id_role
         LEFT JOIN jabatan j ON j.id_jabatan = p.id_jabatan
         WHERE p.id_pengguna = ?`,
        [id],
    );
    if (!user || user.status_akun !== "aktif") throw httpError(401, "Akun tidak ditemukan atau tidak aktif.");
    if (!allowedRoles.includes(user.nama_role)) {
        throw httpError(403, "Akses ditolak: peran Anda tidak berwenang untuk fitur kepanitiaan ini.");
    }
    return user;
}

function getRequestUserId(req) {
    return req.headers["x-user-id"] || req.query.userId || req.body?.idPengguna || req.body?.userId;
}

function todayWibString() {
    return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Jakarta",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).format(new Date());
}

function parseDate(value, label) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        throw httpError(400, `${label} harus berupa tanggal yang valid.`);
    }
    const date = new Date(`${value}T00:00:00Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
        throw httpError(400, `${label} bukan tanggal yang valid.`);
    }
    return value;
}

function decodePdf(data) {
    if (typeof data !== "string" || !data || data.length > Math.ceil(MAX_BERKAS_BYTES * 4 / 3) + 64) {
        throw httpError(400, "Dokumen SK maksimal 5 MB.");
    }
    const base64 = data.replace(/^data:application\/pdf;base64,/i, "");
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) throw httpError(400, "Data dokumen tidak valid.");
    const buffer = Buffer.from(base64, "base64");
    if (buffer.length > MAX_BERKAS_BYTES || buffer.subarray(0, 5).toString("ascii") !== "%PDF-") {
        throw httpError(400, "Dokumen harus berupa PDF yang valid dan maksimal 5 MB.");
    }
    return buffer;
}

async function list(req, res) {
    try {
        await requireRole(req.query.userId, [ROLE_SUPERADMIN, ROLE_DEKAN, ROLE_KEPALA_KANTOR]);
        res.json({ success: true, data: await kepanitiaanModel.findAllWithSummary() });
    } catch (error) {
        sendError(res, error);
    }
}

async function calonAnggota(req, res) {
    try {
        await requireRole(req.query.userId, [ROLE_KEPALA_KANTOR]);
        res.json({ success: true, data: await kepanitiaanModel.findCandidates() });
    } catch (error) {
        sendError(res, error);
    }
}

async function tambahAnggota(req, res) {
    try {
        const admin = await requireRole(req.body?.idPengguna, [ROLE_KEPALA_KANTOR]);
        const idKepanitiaan = parseId(req.params.id);
        const idAnggota = parseId(req.body?.idAnggota, "Anggota");
        const peran = String(req.body?.peran ?? "");
        if (!PERAN.includes(peran)) throw httpError(400, "Peran anggota tidak valid.");

        const eligible = await kepanitiaanModel.findEligibleUserIds([idAnggota]);
        if (eligible.length !== 1) {
            throw httpError(400, "Pengguna tidak aktif atau perannya tidak dapat menjadi anggota kepanitiaan.");
        }

        await kepanitiaanModel.addMember({ idKepanitiaan, idPengguna: idAnggota, peran, idPengundang: admin.id_pengguna });

        // Notifikasi email undangan kepanitiaan ke anggota baru (non-blocking, fail-safe)
        (async () => {
            const [[member]] = await db.execute("SELECT nama, username FROM pengguna WHERE id_pengguna = ? LIMIT 1", [idAnggota]);
            const [[k]] = await db.execute("SELECT nama_kegiatan, periode_mulai, periode_selesai FROM kepanitiaan WHERE id_kepanitiaan = ? LIMIT 1", [idKepanitiaan]);
            if (member && k) {
                emailService.sendCommitteeInvitationEmail({
                    to: member.username,
                    recipientName: member.nama,
                    committeeName: k.nama_kegiatan,
                    peran,
                    periodeMulai: k.periode_mulai,
                    periodeSelesai: k.periode_selesai,
                    inviterName: admin.nama,
                });
            }
        })().catch(() => {});

        res.status(201).json({
            success: true,
            message: "Anggota berhasil diundang. Menunggu respons anggota.",
            data: { idKepanitiaan, idPengguna: idAnggota, diundangOleh: admin.id_pengguna },
        });
    } catch (error) {
        sendError(res, error);
    }
}

async function detail(req, res) {
    try {
        await requireRole(req.query.userId, [ROLE_SUPERADMIN, ROLE_DEKAN, ROLE_KEPALA_KANTOR]);
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) throw httpError(400, "ID kepanitiaan tidak valid.");
        const data = await kepanitiaanModel.findDetail(id);
        if (!data) throw httpError(404, "Kepanitiaan tidak ditemukan.");
        res.json({ success: true, data });
    } catch (error) {
        sendError(res, error);
    }
}

async function berkas(req, res) {
    try {
        await requireRole(req.query.userId, [ROLE_SUPERADMIN, ROLE_DEKAN, ROLE_KEPALA_KANTOR]);
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) throw httpError(400, "ID kepanitiaan tidak valid.");
        const info = await kepanitiaanModel.findBerkas(id);
        await sendPdfFile(res, info);
    } catch (error) {
        sendError(res, error);
    }
}

async function create(req, res) {
    let savedPath = null;
    try {
        // Patch 7F: Pengelolaan/pembuatan kepanitiaan eksklusif Kepala Kantor (Superadmin read-only)
        const creator = await requireRole(req.body?.idPengguna || getRequestUserId(req), [ROLE_KEPALA_KANTOR]);

        const namaKegiatan = String(req.body?.namaKegiatan ?? "").trim();
        if (!namaKegiatan || namaKegiatan.length > 200) {
            throw httpError(400, "Nama kepanitiaan wajib diisi (maksimal 200 karakter).");
        }
        const periodeMulai = parseDate(req.body?.periodeMulai ?? req.body?.start_date, "Periode mulai");
        const periodeSelesai = parseDate(req.body?.periodeSelesai ?? req.body?.end_date, "Periode selesai");
        // FR-01 (#23): Tanggal mulai tidak boleh sebelum hari ini (WIB)
        if (periodeMulai < todayWibString()) {
            throw httpError(400, "Tanggal mulai kepanitiaan tidak boleh sebelum tanggal hari ini.");
        }
        if (periodeSelesai < periodeMulai) {
            throw httpError(400, "Periode selesai tidak boleh lebih awal dari periode mulai.");
        }
        const rawJenisDokumen = String(req.body?.jenisDokumen ?? req.body?.jenis_dokumen ?? "SK").trim();
        const jenisDokumen = VALID_JENIS_DOKUMEN.includes(rawJenisDokumen) ? rawJenisDokumen : "SK";
        const dasarPenugasan = String(req.body?.dasarPenugasan ?? "").trim();
        const nomorSk = String(req.body?.nomorDokumen ?? req.body?.nomor_dokumen ?? req.body?.nomorSk ?? req.body?.nomor_sk ?? "").trim();
        const konsideran = String(req.body?.konsideran ?? "").trim() || null;
        if (dasarPenugasan.length > 200) throw httpError(400, "Dasar penugasan maksimal 200 karakter.");
        if (nomorSk.length > 150) throw httpError(400, "Nomor dokumen maksimal 150 karakter.");
        const submissionIdRaw = req.body?.submissionId ?? req.body?.submission_id;
        const submissionId = submissionIdRaw ? parseId(submissionIdRaw, "ID pengajuan SK") : null;

        const input = Array.isArray(req.body?.anggota) ? req.body.anggota : [];
        if (!input.length) throw httpError(400, "Tambahkan minimal satu anggota kepanitiaan.");
        if (input.length > 200) throw httpError(400, "Jumlah anggota terlalu banyak.");

        const seen = new Set();
        const kasiChecks = [];
        const anggota = input.map((item) => {
            const idPengguna = Number(item?.idPengguna);
            const peran = String(item?.peran ?? "");
            if (!Number.isInteger(idPengguna) || idPengguna <= 0) throw httpError(400, "Data anggota tidak valid.");
            if (!PERAN.includes(peran)) throw httpError(400, "Peran anggota tidak valid.");
            if (seen.has(idPengguna)) throw httpError(400, "Satu pengguna tidak boleh ditambahkan dua kali.");
            seen.add(idPengguna);
            if (item?.kasiId !== undefined && item?.kasiId !== null && String(item.kasiId).trim() !== "") {
                const kasiId = Number(item.kasiId);
                if (!Number.isInteger(kasiId) || kasiId <= 0) {
                    throw httpError(400, "ID Unit/Kasi yang dipilih tidak valid.");
                }
                kasiChecks.push({ idPengguna, kasiId });
            }
            return { idPengguna, peran };
        });
        if (anggota.filter((member) => member.peran === "Ketua").length !== 1) {
            throw httpError(400, "Kepanitiaan harus memiliki tepat satu Ketua.");
        }
        // Ketua, Wakil Ketua, Sekretaris, dan Bendahara masing-masing maksimal 1 orang
        for (const peran of ["Wakil Ketua", "Sekretaris", "Bendahara"]) {
            if (anggota.filter((member) => member.peran === peran).length > 1) {
                throw httpError(400, `Kepanitiaan maksimal memiliki satu ${peran}.`);
            }
        }
        if (!anggota.some((member) => member.peran === "Anggota")) {
            throw httpError(400, "Kepanitiaan harus memiliki minimal satu Anggota.");
        }

        const eligible = await kepanitiaanModel.findEligibleUserIds([...seen]);
        if (eligible.length !== seen.size) {
            throw httpError(400, "Ada anggota yang tidak aktif atau perannya tidak dapat menjadi anggota kepanitiaan.");
        }

        // FR-03 (Tahap 7A): Validasi anti-bypass bahwa staf Tendik benar-benar bawahan Kasi terpilih
        for (const check of kasiChecks) {
            const [[row]] = await db.execute(
                `SELECT p.id_pengguna FROM pengguna p
                 INNER JOIN \`role\` r ON r.id_role = p.id_role
                 WHERE p.id_pengguna = ? AND p.id_atasan = ? AND p.status_akun = 'aktif' AND r.nama_role = 'Tendik'
                 LIMIT 1`,
                [check.idPengguna, check.kasiId]
            );
            if (!row) {
                throw httpError(400, "Staf Tendik yang dipilih tidak berada di bawah Unit / Kasi yang dipilih.");
            }
        }

        let berkasInfo = null;
        if (req.body?.berkasDataBase64) {
            const buffer = decodePdf(req.body.berkasDataBase64);
            const base = path.basename(String(req.body.berkasNama || "dokumen-sk"), path.extname(String(req.body.berkasNama || "")))
                .replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 150) || "dokumen-sk";
            await fs.mkdir(berkasDirectory, { recursive: true });
            const storedName = `${crypto.randomUUID()}.pdf`;
            savedPath = path.join(berkasDirectory, storedName);
            await fs.writeFile(savedPath, buffer, { flag: "wx" });
            berkasInfo = { namaAsli: `${base}.pdf`, path: `kepanitiaan/${storedName}`, ukuran: buffer.length, mimeType: "application/pdf", buffer };
        } else if (submissionId) {
            const submission = await kepanitiaanModel.findPengajuanSkById(submissionId);
            if (!submission) {
                throw httpError(404, "Pengajuan kepanitiaan tidak ditemukan.");
            }
            if (submission.skFilePath) {
                const subDiskPath = path.resolve(uploadRoot, submission.skFilePath);
                const subBuffer = await fs.readFile(subDiskPath).catch(() => null);
                berkasInfo = {
                    namaAsli: submission.skFileName,
                    path: submission.skFilePath,
                    ukuran: submission.skFileSize,
                    mimeType: submission.skMimeType,
                    buffer: subBuffer,
                };
            }
        }

        const id = await kepanitiaanModel.createWithMembers({
            namaKegiatan, periodeMulai, periodeSelesai, dasarPenugasan, jenisDokumen, nomorSk, konsideran,
            idPembuat: creator.id_pengguna, berkas: berkasInfo, anggota, submissionId,
        });

        // Notifikasi in-app ke Dekan (jika dari pengajuan) & seluruh anggota aktif (menghormati is_temporarily_inactive)
        (async () => {
            if (submissionId) {
                const sub = await kepanitiaanModel.findPengajuanSkById(submissionId);
                if (sub?.submittedBy) {
                    await db.execute(
                        `INSERT INTO notifikasi (id_penerima, id_pengirim, jenis, judul, pesan)
                         SELECT p.id_pengguna, ?, 'KEPANITIAAN_AKTIF', ?, ?
                         FROM pengguna p
                         WHERE p.id_pengguna = ? AND p.status_akun = 'aktif' AND p.is_temporarily_inactive = FALSE`,
                        [
                            creator.id_pengguna,
                            `Kepanitiaan "${namaKegiatan}" Telah Diaktifkan`,
                            `${creator.nama} telah menyusun ${anggota.length} anggota dan mengaktifkan kepanitiaan "${namaKegiatan}" (${jenisDokumen}${nomorSk ? ` · ${nomorSk}` : ""}).`,
                            sub.submittedBy,
                        ]
                    );
                }
            }
            for (const member of anggota) {
                if (Number(member.idPengguna) === Number(creator.id_pengguna)) continue;
                await db.execute(
                    `INSERT INTO notifikasi (id_penerima, id_pengirim, jenis, judul, pesan)
                     SELECT p.id_pengguna, ?, 'KEPANITIAAN_BARU', ?, ?
                     FROM pengguna p
                     WHERE p.id_pengguna = ? AND p.status_akun = 'aktif' AND p.is_temporarily_inactive = FALSE`,
                    [
                        creator.id_pengguna,
                        `Penunjukan Kepanitiaan: ${namaKegiatan}`,
                        `Anda ditunjuk sebagai ${member.peran} dalam kepanitiaan "${namaKegiatan}" (${jenisDokumen}).`,
                        member.idPengguna,
                    ]
                );
            }
        })().catch(() => {});

        // Notifikasi email undangan ke seluruh anggota kepanitiaan secara berurutan (aman dari rate-limit Gmail)
        (async () => {
            const ids = anggota.map((a) => a.idPengguna);
            const placeholders = ids.map(() => "?").join(",");
            const [users] = await db.execute(`SELECT id_pengguna, nama, username FROM pengguna WHERE id_pengguna IN (${placeholders})`, ids);
            const userMap = new Map(users.map((u) => [Number(u.id_pengguna), u]));
            for (const member of anggota) {
                const u = userMap.get(Number(member.idPengguna));
                if (u) {
                    await emailService.sendCommitteeInvitationEmail({
                        to: u.username,
                        recipientName: u.nama,
                        committeeName: namaKegiatan,
                        peran: member.peran,
                        periodeMulai,
                        periodeSelesai,
                        inviterName: creator.nama,
                    });
                }
            }
        })().catch((err) => console.warn("[kepanitiaan] Email undangan gagal:", err.message));

        res.status(201).json({ success: true, message: "Kepanitiaan berhasil dibuat.", data: { id } });
    } catch (error) {
        if (savedPath) await fs.unlink(savedPath).catch(() => {});
        sendError(res, error);
    }
}

function parseId(value, label = "ID kepanitiaan") {
    const id = Number(value);
    if (!Number.isInteger(id) || id <= 0) throw httpError(400, `${label} tidak valid.`);
    return id;
}

async function sendPdfFile(res, info) {
    if (!info?.berkas_path && !info?.berkas_data) throw httpError(404, "Dokumen SK belum diunggah.");
    const diskPath = info.berkas_path ? path.resolve(uploadRoot, info.berkas_path) : "";
    if (diskPath) {
        const relative = path.relative(uploadRoot, diskPath);
        if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
            throw httpError(404, "Lokasi dokumen tidak valid.");
        }
    }
    const safeFilename = (info.berkas_nama_asli || "dokumen-sk.pdf").replace(/[\r\n"]/g, "_");
    res.type(info.sk_mime_type || "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="${safeFilename}"`);
    if (diskPath) {
        try {
            await fs.access(diskPath);
            return res.sendFile(diskPath);
        } catch {
            // fallback ke berkas_data di database
        }
    }
    if (info.berkas_data) {
        const buf = Buffer.isBuffer(info.berkas_data) ? info.berkas_data : Buffer.from(info.berkas_data);
        if (diskPath) {
            fs.mkdir(path.dirname(diskPath), { recursive: true })
                .then(() => fs.writeFile(diskPath, buf))
                .catch(() => {});
        }
        return res.send(buf);
    }
    throw httpError(404, "File dokumen tidak ditemukan di penyimpanan.");
}

async function daftarSaya(req, res) {
    try {
        const user = await requireRole(req.query.userId, ROLE_ANGGOTA);
        res.json({ success: true, data: await kepanitiaanModel.findForUser(user.id_pengguna) });
    } catch (error) {
        sendError(res, error);
    }
}

async function jumlahMenunggu(req, res) {
    try {
        const user = await requireRole(req.query.userId, ROLE_ANGGOTA);
        res.json({ success: true, data: { jumlah: await kepanitiaanModel.countPending(user.id_pengguna) } });
    } catch (error) {
        sendError(res, error);
    }
}

async function detailSaya(req, res) {
    try {
        const user = await requireRole(req.query.userId, ROLE_ANGGOTA);
        const id = parseId(req.params.id);
        const saya = await kepanitiaanModel.findMember(id, user.id_pengguna);
        if (!saya) throw httpError(404, "Kepanitiaan tidak ditemukan.");
        if (saya.statusRespons === "ditolak") {
            throw httpError(403, "Anda sudah menolak penugasan ini, detail tidak dapat dibuka.");
        }
        const data = await kepanitiaanModel.findDetail(id);
        if (!data) throw httpError(404, "Kepanitiaan tidak ditemukan.");
        const anggota = data.anggota
            .map(({ id: idAnggota, idPengguna, nama, jabatan, unit, peran, statusRespons }) => ({
                id: idAnggota, idPengguna, nama, jabatan, unit, peran, statusRespons,
            }));
        res.json({
            success: true,
            data: {
                ...data,
                anggota,
                saya: { idPengguna: user.id_pengguna, peran: saya.peran, statusRespons: saya.statusRespons },
            },
        });
    } catch (error) {
        sendError(res, error);
    }
}

async function berkasSaya(req, res) {
    try {
        const user = await requireRole(req.query.userId, ROLE_ANGGOTA);
        const id = parseId(req.params.id);
        const saya = await kepanitiaanModel.findMember(id, user.id_pengguna);
        if (!saya || saya.statusRespons === "ditolak") throw httpError(404, "Dokumen tidak ditemukan.");
        await sendPdfFile(res, await kepanitiaanModel.findBerkas(id));
    } catch (error) {
        sendError(res, error);
    }
}

// FR-03 (#27): Blokir endpoint penolakan anggota kepanitiaan
function tolakDiblokir(_req, res) {
    return res.status(400).json({
        success: false,
        message: "Anggota kepanitiaan tidak dapat menolak penugasan kepanitiaan.",
    });
}

async function responSaya(req, res) {
    try {
        const user = await requireRole(req.body?.idPengguna, ROLE_ANGGOTA);
        const id = parseId(req.params.id);
        const status = String(req.body?.status ?? "");
        // FR-03 (#27): Anggota kepanitiaan tidak dapat menolak penugasan berbasis SK
        if (status === "ditolak") {
            throw httpError(400, "Anggota kepanitiaan tidak dapat menolak penugasan kepanitiaan.");
        }
        if (status !== "diterima") throw httpError(400, "Respons harus bernilai 'diterima'.");

        const saya = await kepanitiaanModel.findMember(id, user.id_pengguna);
        if (!saya) throw httpError(404, "Penugasan kepanitiaan tidak ditemukan.");
        if (saya.statusRespons !== "menunggu") throw httpError(409, "Anda sudah merespons penugasan ini.");

        const changed = await kepanitiaanModel.respond({
            idKepanitiaan: id, idPengguna: user.id_pengguna, status: "diterima", alasan: null,
        });
        if (!changed) throw httpError(409, "Anda sudah merespons penugasan ini.");

        // Notifikasi email respons anggota ke pembuat kepanitiaan (non-blocking, fail-safe)
        (async () => {
            const [[row]] = await db.execute(
                `SELECT k.nama_kegiatan, p.nama AS nama_pembuat, p.username AS email_pembuat
                 FROM kepanitiaan k
                 INNER JOIN pengguna p ON p.id_pengguna = k.id_pembuat
                 WHERE k.id_kepanitiaan = ? LIMIT 1`,
                [id]
            );
            if (row) {
                emailService.sendCommitteeResponseEmail({
                    to: row.email_pembuat,
                    creatorName: row.nama_pembuat,
                    memberName: user.nama,
                    committeeName: row.nama_kegiatan,
                    peran: saya.peran,
                    status,
                    alasan: null,
                });
            }
        })().catch(() => {});

        res.json({
            success: true,
            message: "Penugasan kepanitiaan diterima.",
        });
    } catch (error) {
        sendError(res, error);
    }
}

const PRIORITAS = ["Tinggi", "Sedang", "Rendah"];

async function requireAnggotaDiterima(userId, idKepanitiaan) {
    const saya = await kepanitiaanModel.findMember(idKepanitiaan, userId);
    if (!saya || saya.statusRespons !== "diterima") {
        throw httpError(403, "Fitur tugas hanya tersedia bagi anggota yang sudah menerima penugasan kepanitiaan.");
    }
    return saya;
}

async function tugasSaya(req, res) {
    try {
        const user = await requireRole(req.query.userId, ROLE_ANGGOTA);
        const id = parseId(req.params.id);
        const saya = await requireAnggotaDiterima(user.id_pengguna, id);
        const isKetua = saya.peran === "Ketua";
        const tugas = await kepanitiaanModel.findTugas(id, isKetua ? null : user.id_pengguna);
        const selesai = await kepanitiaanModel.isSelesai(id);
        const logbookBelumValidasi = isKetua ? await kepanitiaanModel.countUnvalidatedLogbooks(id) : 0;
        const anggotaAktif = isKetua
            ? (await kepanitiaanModel.findAcceptedMembers(id)).filter((a) => a.idPengguna !== Number(user.id_pengguna))
            : [];
        res.json({ success: true, data: { peran: saya.peran, isKetua, selesai, logbookBelumValidasi, tugas, anggotaAktif } });
    } catch (error) {
        sendError(res, error);
    }
}

async function buatTugas(req, res) {
    try {
        const user = await requireRole(req.body?.idPengguna, ROLE_ANGGOTA);
        const id = parseId(req.params.id);
        const saya = await requireAnggotaDiterima(user.id_pengguna, id);
        if (saya.peran !== "Ketua") throw httpError(403, "Hanya Ketua kepanitiaan yang dapat memberi tugas.");

        const idPenerima = parseId(req.body?.idPenerima, "Penerima tugas");
        // FR-05 (#72): Dukung array multi-poin tugas (rincianTugas / task_items) sekaligus tetap isi deskripsi untuk kompatibilitas
        const rawItems = Array.isArray(req.body?.rincianTugas)
            ? req.body.rincianTugas
            : Array.isArray(req.body?.task_items)
            ? req.body.task_items
            : null;

        let rincianTugas = [];
        let deskripsi = "";

        if (rawItems) {
            rincianTugas = rawItems.map((x) => String(x ?? "").trim()).filter(Boolean);
            if (rincianTugas.length === 0) {
                throw httpError(400, "Minimal satu poin rincian tugas wajib diisi.");
            }
            deskripsi =
                rincianTugas.length === 1
                    ? rincianTugas[0]
                    : rincianTugas.map((item, idx) => `${idx + 1}. ${item}`).join("\n");
        } else {
            deskripsi = String(req.body?.deskripsi ?? "").trim();
            if (!deskripsi) {
                throw httpError(400, "Deskripsi tugas wajib diisi (maksimal 1000 karakter).");
            }
            rincianTugas = [deskripsi];
        }

        if (deskripsi.length > 2000) {
            throw httpError(400, "Total rincian tugas maksimal 2000 karakter.");
        }
        const prioritas = String(req.body?.prioritas ?? "Sedang");
        if (!PRIORITAS.includes(prioritas)) throw httpError(400, "Prioritas harus Tinggi, Sedang, atau Rendah.");
        const tenggat = parseDate(req.body?.tenggat, "Tenggat");
        if (tenggat < todayWibString()) {
            throw httpError(400, "Tenggat waktu tugas kepanitiaan tidak boleh sebelum tanggal hari ini.");
        }

        const aktif = await kepanitiaanModel.findAcceptedMembers(id);
        const penerima = aktif.find((a) => a.idPengguna === idPenerima);
        if (!penerima || idPenerima === Number(user.id_pengguna)) {
            throw httpError(400, "Tugas hanya dapat diberikan kepada anggota lain yang sudah menerima penugasan kepanitiaan.");
        }

        const idTugas = await kepanitiaanModel.createTugas({
            idKepanitiaan: id,
            idPemberi: user.id_pengguna,
            namaPemberi: user.nama,
            idPenerima,
            deskripsi,
            rincianTugas,
            prioritas,
            tenggat,
        });

        // Notifikasi email tugas kepanitiaan baru ke anggota penerima (non-blocking, fail-safe)
        (async () => {
            const [[target]] = await db.execute("SELECT nama, username FROM pengguna WHERE id_pengguna = ? LIMIT 1", [idPenerima]);
            const [[k]] = await db.execute("SELECT nama_kegiatan FROM kepanitiaan WHERE id_kepanitiaan = ? LIMIT 1", [id]);
            if (target) {
                emailService.sendCommitteeTaskEmail({
                    to: target.username,
                    recipientName: target.nama,
                    giverName: user.nama,
                    committeeName: k?.nama_kegiatan || "Kepanitiaan",
                    deskripsi,
                    prioritas,
                    tenggat,
                    idTugas,
                });
            }
        })().catch(() => {});

        res.status(201).json({
            success: true,
            message: `Tugas berhasil diberikan kepada ${penerima.nama}.`,
            data: { id: idTugas, rincianTugas, task_items: rincianTugas },
        });
    } catch (error) {
        sendError(res, error);
    }
}

async function updateProgresTugas(req, res) {
    try {
        const user = await requireRole(req.body?.idPengguna, ROLE_ANGGOTA);
        const id = parseId(req.params.id);
        const idTugas = parseId(req.params.idTugas, "ID tugas");
        await requireAnggotaDiterima(user.id_pengguna, id);

        const persen = Number(req.body?.persenProgres);
        if (!Number.isInteger(persen) || persen < 0 || persen > 100 || persen % 5 !== 0) {
            throw httpError(400, "Progres harus berupa kelipatan 5 antara 0 sampai 100.");
        }
        const catatan = String(req.body?.catatan ?? "").trim();
        if (catatan.length > 500) throw httpError(400, "Catatan progres maksimal 500 karakter.");

        const tugas = await kepanitiaanModel.findTugasById(idTugas);
        if (!tugas || tugas.idKepanitiaan !== id) throw httpError(404, "Tugas tidak ditemukan.");
        if (tugas.idPenerima !== Number(user.id_pengguna)) {
            throw httpError(403, "Anda hanya dapat memperbarui progres tugas milik Anda.");
        }

        const bukti = req.body?.berkasDataBase64 && req.body?.jenisBerkas
            ? {
                berkasDataBase64: req.body.berkasDataBase64,
                jenisBerkas: req.body.jenisBerkas,
                berkasNama: req.body.berkasNama,
                keteranganEviden: catatan || tugas.deskripsi,
            }
            : null;
        const hasil = await kepanitiaanModel.updateProgresTugas({
            idPenugasan: idTugas,
            idKepanitiaan: id,
            idPengguna: user.id_pengguna,
            persen,
            catatan,
            bukti,
        });

        // Notifikasi email tugas kepanitiaan selesai ke pemberi tugas / Ketua (non-blocking, fail-safe)
        if (hasil.status === "Selesai" && tugas.idPemberi) {
            (async () => {
                const [[giver]] = await db.execute("SELECT nama, username FROM pengguna WHERE id_pengguna = ? LIMIT 1", [tugas.idPemberi]);
                if (giver) {
                    emailService.sendTaskCompletedEmail({
                        to: giver.username,
                        giverName: giver.nama,
                        recipientName: user.nama,
                        deskripsi: tugas.deskripsi,
                        idPenugasan: idTugas,
                    });
                }
            })().catch(() => {});
        }

        res.json({
            success: true,
            message: hasil.status === "Selesai"
                ? "Tugas ditandai selesai (100%) dan otomatis tercatat ke Logbook Kepanitiaan."
                : "Progres berhasil diperbarui.",
            data: hasil,
        });
    } catch (error) {
        sendError(res, error);
    }
}

async function tugasPantau(req, res) {
    try {
        await requireRole(req.query.userId, [ROLE_SUPERADMIN, ROLE_DEKAN, ROLE_KEPALA_KANTOR]);
        const id = parseId(req.params.id);
        const data = await kepanitiaanModel.findDetail(id);
        if (!data) throw httpError(404, "Kepanitiaan tidak ditemukan.");
        res.json({ success: true, data: await kepanitiaanModel.findTugas(id) });
    } catch (error) {
        sendError(res, error);
    }
}

async function selesaikan(req, res) {
    try {
        const user = await requireRole(req.body?.idPengguna, ROLE_ANGGOTA);
        const id = parseId(req.params.id);
        const saya = await kepanitiaanModel.findMember(id, user.id_pengguna);
        if (!saya || saya.statusRespons !== "diterima" || saya.peran !== "Ketua") {
            throw httpError(403, "Hanya Ketua Panitia yang dapat menyelesaikan kepanitiaan.");
        }
        await kepanitiaanModel.tutup({ idKepanitiaan: id, idPengguna: user.id_pengguna, namaPenutup: user.nama });
        res.json({ success: true, message: "Kepanitiaan berhasil diselesaikan." });
    } catch (error) {
        sendError(res, error);
    }
}

// =============================================================================
// TAHAP 6 (#51, #24, #25): Pengajuan SK Dekan -> Superadmin & OCR Gemini API
// =============================================================================

async function buatPengajuanSk(req, res) {
    try {
        const user = await requireRole(getRequestUserId(req), [ROLE_DEKAN]);
        const def = getRoleDefinition(user);
        if (def?.code !== "LEVEL_1_DEKAN") {
            throw httpError(403, "Hanya Dekan yang berwenang mengajukan permintaan kepanitiaan.");
        }
        const namaKepanitiaan = String(req.body?.namaKepanitiaan ?? req.body?.nama_kepanitiaan ?? "").trim();
        const rawJenisDokumen = String(req.body?.jenisDokumen ?? req.body?.jenis_dokumen ?? "SK").trim();
        const jenisDokumen = VALID_JENIS_DOKUMEN.includes(rawJenisDokumen) ? rawJenisDokumen : "SK";
        const konsideran = String(req.body?.konsideran ?? "").trim();
        const catatanDekan = String(req.body?.catatanDekan ?? req.body?.catatan ?? "").trim();
        const rawMulai = String(req.body?.tanggalMulai ?? req.body?.tanggal_mulai ?? req.body?.periodeMulai ?? "").trim();
        const rawSelesai = String(req.body?.tanggalSelesai ?? req.body?.tanggal_selesai ?? req.body?.periodeSelesai ?? "").trim();

        if (!req.file && !namaKepanitiaan) {
            throw httpError(400, "Isi Nama Kepanitiaan atau unggah file dokumen (SK / Surat Tugas) terlebih dahulu.");
        }
        if (namaKepanitiaan.length > 200) throw httpError(400, "Nama kepanitiaan maksimal 200 karakter.");
        if (catatanDekan.length > 500) throw httpError(400, "Catatan maksimal 500 karakter.");

        let tanggalMulai = null;
        let tanggalSelesai = null;
        if (rawMulai) {
            tanggalMulai = parseDate(rawMulai, "Tanggal mulai");
            if (tanggalMulai < todayWibString()) {
                throw httpError(400, "Tanggal mulai kepanitiaan tidak boleh sebelum tanggal hari ini.");
            }
        }
        if (rawSelesai) {
            tanggalSelesai = parseDate(rawSelesai, "Tanggal selesai");
            if (tanggalMulai && tanggalSelesai < tanggalMulai) {
                throw httpError(400, "Tanggal selesai tidak boleh lebih awal dari tanggal mulai.");
            }
        }

        const relativePath = req.file ? `pengajuan-sk/${req.file.filename}` : null;
        const id = await kepanitiaanModel.createPengajuanSk({
            namaKepanitiaan: namaKepanitiaan || null,
            jenisDokumen,
            konsideran: konsideran || null,
            tanggalMulai,
            tanggalSelesai,
            skFilePath: relativePath,
            skFileName: req.file ? req.file.originalname : null,
            skMimeType: req.file ? req.file.mimetype : null,
            skFileSize: req.file ? req.file.size : null,
            catatanDekan: catatanDekan || null,
            submittedBy: user.id_pengguna,
        });

        // FR-02 (Tahap 7D): Notifikasi permintaan kepanitiaan ke Kepala Kantor (hormati is_temporarily_inactive)
        (async () => {
            const [kaRows] = await db.execute(
                `SELECT p.id_pengguna
                 FROM pengguna p
                 INNER JOIN \`role\` r ON r.id_role = p.id_role
                 WHERE r.nama_role = 'Kepala Kantor'
                   AND p.status_akun = 'aktif'
                   AND p.is_temporarily_inactive = FALSE`
            );
            for (const kk of kaRows) {
                await db.execute(
                    `INSERT INTO notifikasi (id_penerima, id_pengirim, jenis, judul, pesan)
                     VALUES (?, ?, 'PENGAJUAN_KEPANITIAAN', ?, ?)`,
                    [
                        kk.id_pengguna,
                        user.id_pengguna,
                        `Permintaan Kepanitiaan Baru dari Dekan`,
                        `${user.nama} mengajukan pembentukan kepanitiaan "${namaKepanitiaan || req.file?.originalname || "Baru"}" (${jenisDokumen}) untuk penyusunan anggota.`,
                    ]
                );
            }
        })().catch(() => {});

        return res.status(201).json({
            success: true,
            message: "Permintaan kepanitiaan berhasil dikirim ke Kepala Kantor untuk penyusunan anggota.",
            data: {
                id,
                namaKepanitiaan: namaKepanitiaan || null,
                jenisDokumen,
                konsideran: konsideran || null,
                skFileName: req.file ? req.file.originalname : null,
                skMimeType: req.file ? req.file.mimetype : null,
                status: "menunggu_penyusunan_anggota",
            },
        });
    } catch (error) {
        if (req.file?.path) {
            await fs.unlink(req.file.path).catch(() => {});
        }
        return sendError(res, error);
    }
}

async function listPengajuanSk(req, res) {
    try {
        const user = await requireRole(getRequestUserId(req), [ROLE_KEPALA_KANTOR, ROLE_DEKAN]);
        const canSeeAll = user.nama_role === ROLE_SUPERADMIN || user.nama_role === ROLE_KEPALA_KANTOR;
        const status = req.query.status ? String(req.query.status) : null;
        const rows = await kepanitiaanModel.listPengajuanSk({
            submittedBy: canSeeAll ? null : user.id_pengguna,
            status,
        });
        return res.json({ success: true, data: rows });
    } catch (error) {
        return sendError(res, error);
    }
}

async function filePengajuanSk(req, res) {
    try {
        const user = await requireRole(getRequestUserId(req), [ROLE_KEPALA_KANTOR, ROLE_DEKAN]);
        const id = parseId(req.params.id, "ID pengajuan kepanitiaan");
        const submission = await kepanitiaanModel.findPengajuanSkById(id);
        if (!submission || !submission.skFilePath) {
            throw httpError(404, "Dokumen pengajuan kepanitiaan tidak ditemukan.");
        }
        const canAccessAny = user.nama_role === ROLE_SUPERADMIN || user.nama_role === ROLE_KEPALA_KANTOR;
        if (!canAccessAny && Number(submission.submittedBy) !== Number(user.id_pengguna)) {
            throw httpError(403, "Anda tidak memiliki izin mengakses dokumen ini.");
        }
        const diskPath = path.resolve(uploadRoot, submission.skFilePath);
        const relative = path.relative(uploadRoot, diskPath);
        if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
            throw httpError(404, "Lokasi file SK tidak valid.");
        }
        try {
            await fs.access(diskPath);
        } catch {
            throw httpError(404, "File SK tidak ditemukan di server.");
        }
        const safeName = String(submission.skFileName || "dokumen-sk").replace(/[\r\n"]/g, "_");
        res.setHeader("Content-Type", submission.skMimeType || "application/pdf");
        res.setHeader("Content-Disposition", `inline; filename="${safeName}"`);
        return res.sendFile(diskPath);
    } catch (error) {
        return sendError(res, error);
    }
}

async function ocrSk(req, res) {
    let tempUploadPath = req.file?.path || null;
    try {
        // Patch 7F: Scan OCR SK eksklusif untuk Kepala Kantor (Superadmin read-only)
        await requireRole(getRequestUserId(req), [ROLE_KEPALA_KANTOR]);

        let fileBuffer = null;
        let mimeType = "application/pdf";
        let fileName = "dokumen-sk.pdf";

        const inferMime = (rawMime, name) => {
            const m = String(rawMime || "").toLowerCase().trim();
            if (m && m !== "application/octet-stream") {
                return m === "image/jpg" ? "image/jpeg" : m;
            }
            const ext = path.extname(String(name || "")).toLowerCase();
            if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
            if (ext === ".png") return "image/png";
            return "application/pdf";
        };

        if (req.file) {
            fileBuffer = await fs.readFile(req.file.path);
            fileName = req.file.originalname;
            mimeType = inferMime(req.file.mimetype, fileName);
        } else {
            const subId = parseId(req.body?.submission_id ?? req.body?.submissionId, "ID pengajuan SK");
            const submission = await kepanitiaanModel.findPengajuanSkById(subId);
            if (!submission) {
                throw httpError(404, "Pengajuan SK tidak ditemukan.");
            }
            const diskPath = path.resolve(uploadRoot, submission.skFilePath);
            try {
                fileBuffer = await fs.readFile(diskPath);
            } catch {
                throw httpError(404, "File fisik SK tidak ditemukan di server.");
            }
            fileName = submission.skFileName || "dokumen-sk.pdf";
            mimeType = inferMime(submission.skMimeType, fileName);
        }

        const candidates = await kepanitiaanModel.findCandidates();

        try {
            const extracted = await extractSkWithGemini(fileBuffer, mimeType);
            const matchedMembers = matchMembersToCandidates(extracted.anggota, candidates);
            return res.json({
                success: true,
                fallback: false,
                message: "Ekstraksi OCR SK berhasil.",
                data: {
                    jenis_dokumen: extracted.jenis_dokumen,
                    nama_kepanitiaan: extracted.nama_kepanitiaan,
                    nomor_dokumen: extracted.nomor_dokumen,
                    nomor_sk: extracted.nomor_sk,
                    konsideran: extracted.konsideran,
                    tanggal_mulai: extracted.tanggal_mulai,
                    tanggal_selesai: extracted.tanggal_selesai,
                    anggota: matchedMembers,
                    file_name: fileName,
                    mime_type: mimeType,
                },
            });
        } catch (ocrErr) {
            console.warn("Gemini OCR fallback:", ocrErr.message);
            return res.json({
                success: false,
                fallback: true,
                message: "Ekstraksi OCR otomatis gagal, silakan isi form secara manual sambil melihat preview SK.",
                detail: ocrErr.message,
                data: null,
            });
        }
    } catch (error) {
        return sendError(res, error);
    } finally {
        if (tempUploadPath) {
            await fs.unlink(tempUploadPath).catch(() => {});
        }
    }
}

async function ubahPengajuanSk(req, res) {
    try {
        const user = await requireRole(getRequestUserId(req), [ROLE_DEKAN]);
        const def = getRoleDefinition(user);
        if (def?.code !== "LEVEL_1_DEKAN") {
            throw httpError(403, "Hanya Dekan yang dapat mengubah pengajuan SK kepanitiaan.");
        }
        const id = parseId(req.params.id, "ID pengajuan SK");
        const existing = await kepanitiaanModel.findPengajuanSkById(id);
        if (!existing) {
            throw httpError(404, "Pengajuan SK tidak ditemukan.");
        }
        if (Number(existing.submittedBy) !== Number(user.id_pengguna)) {
            throw httpError(403, "Anda hanya dapat mengubah pengajuan SK milik Anda sendiri.");
        }
        if (existing.status !== "pending_admin") {
            throw httpError(409, "Pengajuan SK yang sudah diproses Superadmin tidak dapat diubah.");
        }

        const catatanDekan =
            req.body?.catatanDekan !== undefined
                ? String(req.body.catatanDekan).trim()
                : existing.catatanDekan || "";
        if (catatanDekan.length > 500) {
            throw httpError(400, "Catatan maksimal 500 karakter.");
        }

        let newFilePayload = { catatanDekan };
        if (req.file) {
            newFilePayload = {
                skFilePath: `pengajuan-sk/${req.file.filename}`,
                skFileName: req.file.originalname,
                skMimeType: req.file.mimetype,
                skFileSize: req.file.size,
                catatanDekan,
            };
        }

        await kepanitiaanModel.updatePengajuanSk(id, newFilePayload);

        // Hapus file SK lama jika diganti dengan file baru
        if (req.file && existing.skFilePath) {
            const oldDiskPath = path.resolve(uploadRoot, existing.skFilePath);
            await fs.unlink(oldDiskPath).catch(() => {});
        }

        const updated = await kepanitiaanModel.findPengajuanSkById(id);
        return res.json({
            success: true,
            message: "Pengajuan SK Kepanitiaan berhasil diperbarui.",
            data: updated,
        });
    } catch (error) {
        if (req.file?.path) {
            await fs.unlink(req.file.path).catch(() => {});
        }
        return sendError(res, error);
    }
}

async function hapusPengajuanSk(req, res) {
    try {
        const user = await requireRole(getRequestUserId(req), [ROLE_DEKAN]);
        const def = getRoleDefinition(user);
        if (def?.code !== "LEVEL_1_DEKAN") {
            throw httpError(403, "Hanya Dekan yang dapat menghapus pengajuan SK kepanitiaan.");
        }
        const id = parseId(req.params.id, "ID pengajuan SK");
        const existing = await kepanitiaanModel.findPengajuanSkById(id);
        if (!existing) {
            throw httpError(404, "Pengajuan SK tidak ditemukan.");
        }
        if (Number(existing.submittedBy) !== Number(user.id_pengguna)) {
            throw httpError(403, "Anda hanya dapat menghapus pengajuan SK milik Anda sendiri.");
        }
        if (existing.status !== "pending_admin") {
            throw httpError(409, "Pengajuan SK yang sudah diproses Superadmin tidak dapat dihapus.");
        }

        const deleted = await kepanitiaanModel.deletePengajuanSk(id);
        if (!deleted) {
            throw httpError(409, "Pengajuan SK gagal dihapus karena status sudah berubah.");
        }

        if (existing.skFilePath) {
            const oldDiskPath = path.resolve(uploadRoot, existing.skFilePath);
            await fs.unlink(oldDiskPath).catch(() => {});
        }

        return res.json({
            success: true,
            message: "Pengajuan SK Kepanitiaan berhasil dihapus.",
        });
    } catch (error) {
        return sendError(res, error);
    }
}

module.exports = {
    list, calonAnggota, tambahAnggota, detail, berkas, create,
    buatPengajuanSk, listPengajuanSk, filePengajuanSk, ubahPengajuanSk, hapusPengajuanSk, ocrSk,
    daftarSaya, jumlahMenunggu, detailSaya, berkasSaya, responSaya, tolakDiblokir,
    tugasSaya, buatTugas, updateProgresTugas,
    tugasPantau, selesaikan,
};
