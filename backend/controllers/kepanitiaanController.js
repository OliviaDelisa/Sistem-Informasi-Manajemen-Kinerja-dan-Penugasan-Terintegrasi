const fs = require("fs/promises");
const path = require("path");
const crypto = require("crypto");
const db = require("../config/database");
const kepanitiaanModel = require("../models/kepanitiaanModel");
const logbookModel = require("../models/logbookModel");
const emailService = require("../services/emailService");

const ROLE_SUPERADMIN = "Superadmin";
const ROLE_DEKAN = "Dekan / Wakil Dekan";
const ROLE_ANGGOTA = ["Kepala Kantor", "Kasi", "Dosen", "Tendik"];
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
        `SELECT p.id_pengguna, p.nama, p.status_akun, r.nama_role
         FROM pengguna p JOIN \`role\` r ON r.id_role = p.id_role
         WHERE p.id_pengguna = ?`,
        [id],
    );
    if (!user || user.status_akun !== "aktif") throw httpError(401, "Akun tidak ditemukan atau tidak aktif.");
    if (!allowedRoles.includes(user.nama_role)) {
        throw httpError(403, "Akses ditolak: peran Anda tidak berwenang untuk fitur kepanitiaan ini.");
    }
    return user;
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
        await requireRole(req.query.userId, [ROLE_SUPERADMIN, ROLE_DEKAN]);
        res.json({ success: true, data: await kepanitiaanModel.findAllWithSummary() });
    } catch (error) {
        sendError(res, error);
    }
}

async function calonAnggota(req, res) {
    try {
        await requireRole(req.query.userId, [ROLE_SUPERADMIN]);
        res.json({ success: true, data: await kepanitiaanModel.findCandidates() });
    } catch (error) {
        sendError(res, error);
    }
}

async function tambahAnggota(req, res) {
    try {
        const admin = await requireRole(req.body?.idPengguna, [ROLE_SUPERADMIN]);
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
        await requireRole(req.query.userId, [ROLE_SUPERADMIN, ROLE_DEKAN]);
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
        await requireRole(req.query.userId, [ROLE_SUPERADMIN, ROLE_DEKAN]);
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) throw httpError(400, "ID kepanitiaan tidak valid.");
        const info = await kepanitiaanModel.findBerkas(id);
        if (!info?.berkas_path) throw httpError(404, "Dokumen SK belum diunggah.");
        const diskPath = path.resolve(uploadRoot, info.berkas_path);
        const relative = path.relative(uploadRoot, diskPath);
        if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
            throw httpError(404, "Lokasi dokumen tidak valid.");
        }
        try {
            await fs.access(diskPath);
        } catch {
            throw httpError(404, "File dokumen tidak ditemukan di penyimpanan.");
        }
        res.type("application/pdf");
        res.sendFile(diskPath);
    } catch (error) {
        sendError(res, error);
    }
}

async function create(req, res) {
    let savedPath = null;
    try {
        const creator = await requireRole(req.body?.idPengguna, [ROLE_SUPERADMIN]);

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
        const dasarPenugasan = String(req.body?.dasarPenugasan ?? "").trim();
        if (dasarPenugasan.length > 200) throw httpError(400, "Dasar penugasan maksimal 200 karakter.");

        const input = Array.isArray(req.body?.anggota) ? req.body.anggota : [];
        if (!input.length) throw httpError(400, "Tambahkan minimal satu anggota kepanitiaan.");
        if (input.length > 200) throw httpError(400, "Jumlah anggota terlalu banyak.");

        const seen = new Set();
        const anggota = input.map((item) => {
            const idPengguna = Number(item?.idPengguna);
            const peran = String(item?.peran ?? "");
            if (!Number.isInteger(idPengguna) || idPengguna <= 0) throw httpError(400, "Data anggota tidak valid.");
            if (!PERAN.includes(peran)) throw httpError(400, "Peran anggota tidak valid.");
            if (seen.has(idPengguna)) throw httpError(400, "Satu pengguna tidak boleh ditambahkan dua kali.");
            seen.add(idPengguna);
            return { idPengguna, peran };
        });
        if (anggota.filter((member) => member.peran === "Ketua").length !== 1) {
            throw httpError(400, "Kepanitiaan harus memiliki tepat satu Ketua.");
        }
        // FR-02 (#26): Wakil Ketua, Sekretaris, dan Bendahara bersifat opsional (0 atau maksimal 1)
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

        let berkasInfo = null;
        if (req.body?.berkasDataBase64) {
            const buffer = decodePdf(req.body.berkasDataBase64);
            const base = path.basename(String(req.body.berkasNama || "dokumen-sk"), path.extname(String(req.body.berkasNama || "")))
                .replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 150) || "dokumen-sk";
            await fs.mkdir(berkasDirectory, { recursive: true });
            const storedName = `${crypto.randomUUID()}.pdf`;
            savedPath = path.join(berkasDirectory, storedName);
            await fs.writeFile(savedPath, buffer, { flag: "wx" });
            berkasInfo = { namaAsli: `${base}.pdf`, path: `kepanitiaan/${storedName}`, ukuran: buffer.length };
        }

        const id = await kepanitiaanModel.createWithMembers({
            namaKegiatan, periodeMulai, periodeSelesai, dasarPenugasan,
            idPembuat: creator.id_pengguna, berkas: berkasInfo, anggota,
        });

        // Notifikasi email undangan ke seluruh anggota kepanitiaan (non-blocking, fail-safe)
        (async () => {
            const ids = anggota.map((a) => a.idPengguna);
            const placeholders = ids.map(() => "?").join(",");
            const [users] = await db.execute(`SELECT id_pengguna, nama, username FROM pengguna WHERE id_pengguna IN (${placeholders})`, ids);
            const userMap = new Map(users.map((u) => [Number(u.id_pengguna), u]));
            for (const member of anggota) {
                const u = userMap.get(Number(member.idPengguna));
                if (u) {
                    emailService.sendCommitteeInvitationEmail({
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
        })().catch(() => {});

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
    if (!info?.berkas_path) throw httpError(404, "Dokumen SK belum diunggah.");
    const diskPath = path.resolve(uploadRoot, info.berkas_path);
    const relative = path.relative(uploadRoot, diskPath);
    if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
        throw httpError(404, "Lokasi dokumen tidak valid.");
    }
    try {
        await fs.access(diskPath);
    } catch {
        throw httpError(404, "File dokumen tidak ditemukan di penyimpanan.");
    }
    res.type("application/pdf");
    res.sendFile(diskPath);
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
                    alasan,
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
        const anggotaAktif = isKetua
            ? (await kepanitiaanModel.findAcceptedMembers(id)).filter((a) => a.idPengguna !== Number(user.id_pengguna))
            : [];
        res.json({ success: true, data: { peran: saya.peran, isKetua, selesai, tugas, anggotaAktif } });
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

        const hasil = await kepanitiaanModel.updateProgresTugas({
            idPenugasan: idTugas,
            idPengguna: user.id_pengguna,
            persen,
            catatan,
        });

        // Modul 7 (#73): Auto-sync tugas kepanitiaan 100% ke Logbook Kepanitiaan
        let syncedLogbook = null;
        if (hasil.status === "Selesai") {
            const bukti = req.body?.berkasDataBase64 && req.body?.jenisBerkas
                ? {
                    berkasDataBase64: req.body.berkasDataBase64,
                    jenisBerkas: req.body.jenisBerkas,
                    berkasNama: req.body.berkasNama,
                    keteranganEviden: catatan || tugas.deskripsi,
                }
                : null;
            syncedLogbook = await logbookModel.syncCompletedCommitteeTaskToLogbook({
                idKepanitiaan: id,
                idTugas,
                idPengguna: user.id_pengguna,
                catatanProgres: catatan,
                bukti,
            });
        }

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
            data: { ...hasil, syncedLogbookId: syncedLogbook?.idLogbook || null },
        });
    } catch (error) {
        sendError(res, error);
    }
}

async function tugasPantau(req, res) {
    try {
        await requireRole(req.query.userId, [ROLE_SUPERADMIN, ROLE_DEKAN]);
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

module.exports = {
    list, calonAnggota, tambahAnggota, detail, berkas, create,
    daftarSaya, jumlahMenunggu, detailSaya, berkasSaya, responSaya, tolakDiblokir,
    tugasSaya, buatTugas, updateProgresTugas,
    tugasPantau, selesaikan,
};
