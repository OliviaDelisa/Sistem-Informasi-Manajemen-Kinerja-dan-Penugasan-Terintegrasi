const path = require("path");
const fs = require("fs");
const fsPromises = require("fs/promises");
const db = require("../config/database");
const { getRejectedUserIdsForTask, evaluateDelegationState } = require("../services/delegationService");
const emailService = require("../services/emailService");
const logbookModel = require("../models/logbookModel");
const {
    getRoleDefinition,
    getHierarchyLevel,
    validateStrictOneLevelDown,
} = require("../config/rbacConfig");

const { appCache } = require("../utils/memoryCache");

const PENUGASAN_CACHE_PREFIX = "penugasan:user:";
const PENUGASAN_CACHE_TTL_MS = 10 * 1000;

function invalidatePenugasanCache() {
    appCache.invalidatePrefix(PENUGASAN_CACHE_PREFIX);
}

const VALID_PRIORITIES = Object.freeze({
    mendesak: "mendesak",
    tinggi: "mendesak",
    penting: "penting",
    sedang: "penting",
    normal: "normal",
    rendah: "normal",
});

const PRIORITY_RANK = Object.freeze({
    mendesak: 1,
    penting: 2,
    normal: 3,
});

function normalizePriority(raw) {
    const key = String(raw || "").trim().toLowerCase();
    return VALID_PRIORITIES[key] || null;
}

function getTodayWibDateStr(offsetDays = 0) {
    const now = new Date(Date.now() + offsetDays * 24 * 60 * 60 * 1000);
    return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Jakarta",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).format(now);
}

// Helper: cek dan buat pengingat tenggat H-1 (<= 24 jam WIB) dengan deduplikasi anti-spam
// Guard: jangan buat/kirim notifikasi bila akun nonaktif atau sedang nonaktif sementara (is_temporarily_inactive)
async function checkAndCreateDeadlineReminders(connection, userId) {
    if (!userId) return;
    const [[targetUser]] = await connection.execute(
        "SELECT status_akun, is_temporarily_inactive FROM pengguna WHERE id_pengguna = ? LIMIT 1",
        [userId]
    );
    if (!targetUser || targetUser.status_akun !== "aktif" || Boolean(targetUser.is_temporarily_inactive)) {
        return;
    }
    const todayWib = getTodayWibDateStr(0);
    const tomorrowWib = getTodayWibDateStr(1);

    const [dueTasks] = await connection.execute(
        `SELECT id_penugasan, deskripsi, tenggat, prioritas, persen_progres
         FROM penugasan
         WHERE id_penerima = ?
           AND status NOT IN ('Selesai', 'Dibatalkan', 'Ditolak')
           AND tenggat IS NOT NULL
           AND deadline_reminder_sent = FALSE
           AND DATE(tenggat) BETWEEN ? AND ?`,
        [userId, todayWib, tomorrowWib]
    );

    for (const task of dueTasks) {
        const tenggatStr =
            task.tenggat instanceof Date
                ? new Intl.DateTimeFormat("en-CA", {
                      timeZone: "Asia/Jakarta",
                      year: "numeric",
                      month: "2-digit",
                      day: "2-digit",
                  }).format(task.tenggat)
                : String(task.tenggat).slice(0, 10);

        const [[existingNotif]] = await connection.execute(
            `SELECT id_notifikasi FROM notifikasi
             WHERE id_penerima = ? AND id_penugasan = ? AND jenis = 'deadline_reminder'
             LIMIT 1`,
            [userId, task.id_penugasan]
        );

        if (!existingNotif) {
            await createNotification(connection, {
                id_penerima: userId,
                id_pengirim: null,
                id_penugasan: task.id_penugasan,
                jenis: "deadline_reminder",
                judul: `Pengingat Tenggat (H-1) #PN-${String(task.id_penugasan).padStart(3, "0")}`,
                pesan: `Tugas "${task.deskripsi}" mendekati tenggat waktu (${tenggatStr}, progres ${task.persen_progres || 0}%). Segera selesaikan sebelum melewati batas waktu.`,
            });
        }

        await connection.execute(
            "UPDATE penugasan SET deadline_reminder_sent = TRUE WHERE id_penugasan = ?",
            [task.id_penugasan]
        );

        // Kirim email pengingat tenggat H-1 (non-blocking)
        (async () => {
            const [[u]] = await db.execute(
                "SELECT nama, username FROM pengguna WHERE id_pengguna = ? AND status_akun = 'aktif' LIMIT 1",
                [userId]
            );
            if (u) {
                await emailService.sendDeadlineReminderEmail({
                    to: u.username,
                    recipientName: u.nama,
                    deskripsi: task.deskripsi,
                    tenggat: task.tenggat,
                    persenProgres: task.persen_progres || 0,
                    idPenugasan: task.id_penugasan,
                });
            }
        })().catch(() => {});
    }
}

// Helper: ambil informasi lengkap pengguna beserta role & jabatan
async function getUserInfo(connection, userId) {
    if (!userId) return null;
    const [rows] = await connection.execute(
        `SELECT p.id_pengguna, p.nama, p.username, p.id_atasan, p.id_unit, p.id_jabatan, p.id_role,
                r.nama_role, j.nama_jabatan, u.nama_unit
         FROM pengguna p
         INNER JOIN \`role\` r ON r.id_role = p.id_role
         INNER JOIN jabatan j ON j.id_jabatan = p.id_jabatan
         INNER JOIN unit_kerja u ON u.id_unit = p.id_unit
         WHERE p.id_pengguna = ? LIMIT 1`,
        [userId]
    );
    return rows[0] || null;
}

// Helper: buat notifikasi ke pengguna target (tanpa duplikasi ke diri sendiri)
async function createNotification(
    connection,
    {
        id_penerima,
        id_pengirim = null,
        id_penugasan = null,
        jenis = "INFO_PENUGASAN",
        judul,
        pesan,
        alasan_penolakan = null,
    }
) {
    if (!id_penerima) return null;
    if (id_pengirim && Number(id_penerima) === Number(id_pengirim)) return null;
    // Guard: jangan kirim notifikasi ke akun yang nonaktif atau sedang nonaktif sementara (jabatan kosong/di-bypass)
    const [[recipientStatus]] = await connection.execute(
        "SELECT status_akun, is_temporarily_inactive FROM pengguna WHERE id_pengguna = ? LIMIT 1",
        [Number(id_penerima)]
    );
    if (
        !recipientStatus ||
        recipientStatus.status_akun !== "aktif" ||
        Boolean(recipientStatus.is_temporarily_inactive)
    ) {
        return null;
    }
    const [res] = await connection.execute(
        `INSERT INTO notifikasi
            (id_penerima, id_pengirim, id_penugasan, jenis, judul, pesan, alasan_penolakan, sudah_dibaca, waktu)
         VALUES (?, ?, ?, ?, ?, ?, ?, FALSE, NOW())`,
        [
            Number(id_penerima),
            id_pengirim ? Number(id_pengirim) : null,
            id_penugasan ? Number(id_penugasan) : null,
            jenis,
            judul,
            pesan,
            alasan_penolakan,
        ]
    );
    return res.insertId;
}

/**
 * Helper: Sinkronisasi Progres Otomatis ke Atasan (Cascading Auto Progress Roll-up)
 * Ketika bawahan memperbarui progres atau menyelesaikan tugas, progres dan status
 * pada tugas induk di sisi atasan (Kasi -> Kepala Kantor -> Dekan/Wadek) ikut ter-update otomatis.
 * Mendukung delegasi 1-ke-1 maupun 1-ke-banyak (rata-rata progres tugas pecahan aktif).
 */
async function rollUpParentProgress(connection, childTask, actor, latestCatatan = "") {
    if (!childTask || !childTask.id_penugasan_asal) return [];

    const updatedParents = [];
    const notifiedSupervisors = new Set();
    // Pemberi langsung dari childTask sudah diberi notifikasi di pemanggil utama
    if (childTask.id_pemberi) {
        notifiedSupervisors.add(Number(childTask.id_pemberi));
    }

    let currentParentId = Number(childTask.id_penugasan_asal);
    let currentChildAssigneeId = Number(childTask.id_penerima);
    let currentChildStatus = childTask.status;
    const visited = new Set([Number(childTask.id_penugasan)]);

    while (currentParentId && !visited.has(currentParentId)) {
        visited.add(currentParentId);

        const [[parentTask]] = await connection.execute(
            "SELECT * FROM penugasan WHERE id_penugasan = ? LIMIT 1",
            [currentParentId]
        );
        if (!parentTask) break;

        // Sinkronkan status pada tabel delegasi_penugasan untuk hubungan parent -> child ini
        await connection.execute(
            `UPDATE delegasi_penugasan
             SET status_delegasi = ?
             WHERE id_penugasan = ? AND id_penerima_delegasi = ?
               AND status_delegasi <> 'Ditolak'`,
            [currentChildStatus, currentParentId, currentChildAssigneeId]
        );

        // Ambil seluruh sub-tugas aktif (tidak dibatalkan dan tidak ditolak) di bawah parentTask ini
        const [activeChildren] = await connection.execute(
            `SELECT id_penugasan, id_penerima, status, persen_progres, catatan_progres
             FROM penugasan
             WHERE id_penugasan_asal = ?
               AND status NOT IN ('Dibatalkan', 'Ditolak')`,
            [currentParentId]
        );

        if (activeChildren.length === 0) break;

        // Hitung agregasi progres (jika 1-ke-1 nilainya sama persis; jika 1-ke-banyak dihitung rata-rata)
        const totalProgres = activeChildren.reduce(
            (sum, item) => sum + Number(item.persen_progres || 0),
            0
        );
        let rolledProgres = Math.round(totalProgres / activeChildren.length);

        const allCompleted = activeChildren.every(
            (item) => item.status === "Selesai" || Number(item.persen_progres) === 100
        );
        const anyWorking = activeChildren.some(
            (item) =>
                item.status === "Dikerjakan" ||
                item.status === "Selesai" ||
                Number(item.persen_progres) > 0
        );

        let rolledStatus = parentTask.status;
        if (allCompleted) {
            rolledStatus = "Selesai";
            rolledProgres = 100;
        } else if (anyWorking) {
            rolledStatus = "Dikerjakan";
        } else {
            rolledStatus = "Diterima";
        }

        const actorLabel = actor ? `${actor.nama} (${actor.nama_jabatan})` : "Bawahan";
        const rolledCatatan = latestCatatan
            ? `[Sinkronisasi Progres Bawahan - ${actor ? actor.nama : "Bawahan"}]: ${latestCatatan}`
            : parentTask.catatan_progres;

        if (rolledStatus === "Selesai") {
            await connection.execute(
                `UPDATE penugasan
                 SET persen_progres = 100,
                     status = 'Selesai',
                     catatan_progres = ?,
                     tgl_selesai = CURRENT_DATE
                 WHERE id_penugasan = ?`,
                [rolledCatatan, currentParentId]
            );
        } else {
            await connection.execute(
                `UPDATE penugasan
                 SET persen_progres = ?,
                     status = ?,
                     catatan_progres = ?,
                     tgl_selesai = NULL
                 WHERE id_penugasan = ?`,
                [rolledProgres, rolledStatus, rolledCatatan, currentParentId]
            );
        }

        // Catat ke riwayat_penugasan pada tugas induk
        await connection.execute(
            `INSERT INTO riwayat_penugasan
                (id_penugasan, id_pengguna, status_lama, status_baru, progres, catatan, waktu_perubahan)
             VALUES (?, ?, ?, ?, ?, ?, NOW())`,
            [
                currentParentId,
                actor ? actor.id_pengguna : parentTask.id_penerima,
                parentTask.status,
                rolledStatus,
                rolledProgres,
                `Sinkronisasi progres otomatis dari ${actorLabel}: ${rolledProgres}% (${rolledStatus}).${
                    latestCatatan ? ` Catatan: ${latestCatatan}` : ""
                }`,
            ]
        );

        // Catat ke audit_trail
        await connection.execute(
            `INSERT INTO audit_trail
                (id_pengguna, jenis_aktivitas, objek_diubah, id_objek, data_sebelum, data_sesudah, keterangan)
             VALUES (?, 'AUTO_ROLLUP_PROGRES', 'PENUGASAN', ?, ?, ?, ?)`,
            [
                actor ? actor.id_pengguna : parentTask.id_penerima,
                currentParentId,
                JSON.stringify({
                    status: parentTask.status,
                    persen_progres: parentTask.persen_progres,
                }),
                JSON.stringify({
                    status: rolledStatus,
                    persen_progres: rolledProgres,
                    catatan_progres: rolledCatatan,
                }),
                `Auto roll-up progres penugasan induk #${currentParentId} menjadi ${rolledProgres}% (${rolledStatus})`,
            ]
        );

        // Kirim notifikasi ke pemberi tugas induk (atasan di level atasnya) jika belum dinotifikasi
        if (
            parentTask.id_pemberi &&
            !notifiedSupervisors.has(Number(parentTask.id_pemberi))
        ) {
            notifiedSupervisors.add(Number(parentTask.id_pemberi));
            await createNotification(connection, {
                id_penerima: parentTask.id_pemberi,
                id_pengirim: actor ? actor.id_pengguna : parentTask.id_penerima,
                id_penugasan: currentParentId,
                jenis: rolledStatus === "Selesai" ? "TUGAS_SELESAI" : "PROGRES_DIPERBARUI",
                judul: `Progres Tugas #PN-${String(currentParentId).padStart(3, "0")} Naik ke ${rolledProgres}% (${rolledStatus})`,
                pesan: `Progres penugasan "${parentTask.deskripsi}" otomatis diperbarui menjadi ${rolledProgres}% (${rolledStatus}) melalui pembaruan kerja ${actorLabel}.${
                    latestCatatan ? ` Catatan: ${latestCatatan}` : ""
                }`,
            });
        }

        updatedParents.push({
            id_penugasan: currentParentId,
            status: rolledStatus,
            persen_progres: rolledProgres,
        });

        currentChildAssigneeId = Number(parentTask.id_penerima);
        currentChildStatus = rolledStatus;
        currentParentId = parentTask.id_penugasan_asal
            ? Number(parentTask.id_penugasan_asal)
            : null;
    }

    return updatedParents;
}

// Helper: daftar calon bawahan sesuai hierarki organisasi ketat 1-level di bawah (Strict 1-Level Down RBAC)
async function getSubordinatesForUser(connection, giver) {
    if (!giver) return [];
    const giverDef = getRoleDefinition(giver);
    // Level 4 (Staff / Tendik) atau role yang tidak memiliki target 1-level-down tidak punya bawahan
    if (!giverDef || !giverDef.canDelegate || !giverDef.allowedTargetLevel) {
        return [];
    }

    const rolePlaceholders = giverDef.allowedTargetDbRoles.map(() => "?").join(", ");
    const hasPositionWhitelist = Array.isArray(giverDef.allowedTargetPositions) && giverDef.allowedTargetPositions.length > 0;
    const posPlaceholders = hasPositionWhitelist
        ? giverDef.allowedTargetPositions.map(() => "?").join(", ")
        : "";

    let query = `
        SELECT p.id_pengguna, p.nama, p.username, p.id_atasan, p.id_jabatan,
               j.nama_jabatan, u.nama_unit, r.nama_role,
               (SELECT COUNT(*) FROM penugasan pg
                WHERE pg.id_penerima = p.id_pengguna
                  AND pg.status IN ('Ditugaskan', 'Diterima', 'Dikerjakan')) AS tugas_aktif,
               (SELECT COUNT(*) FROM penugasan pg
                WHERE pg.id_penerima = p.id_pengguna AND pg.id_kepanitiaan IS NOT NULL
                  AND pg.status IN ('Ditugaskan', 'Diterima', 'Dikerjakan')) AS tugas_aktif_kepanitiaan,
               (SELECT COUNT(*) FROM penugasan pg
                WHERE pg.id_penerima = p.id_pengguna
                  AND pg.status = 'Selesai') AS tugas_selesai
        FROM pengguna p
        INNER JOIN jabatan j ON j.id_jabatan = p.id_jabatan
        INNER JOIN unit_kerja u ON u.id_unit = p.id_unit
        INNER JOIN \`role\` r ON r.id_role = p.id_role
        WHERE p.status_akun = 'aktif'
          AND p.id_pengguna <> ?
          AND r.nama_role IN (${rolePlaceholders})
          ${hasPositionWhitelist ? `AND j.nama_jabatan IN (${posPlaceholders})` : ""}
    `;
    const params = [
        giver.id_pengguna,
        ...giverDef.allowedTargetDbRoles,
        ...(hasPositionWhitelist ? giverDef.allowedTargetPositions : []),
    ];

    // Untuk Level 4 (Kasi) -> Level 5 (Staff/Tendik): dinamis berdasarkan id_atasan = kasi ATAU relasi jabatan_atasan
    if (giverDef.requireDirectSubordinate) {
        if (giver.id_jabatan) {
            query += `
              AND (
                  p.id_atasan = ?
                  OR (
                      p.id_atasan IS NULL
                      AND EXISTS (
                          SELECT 1 FROM jabatan_atasan ja
                          WHERE ja.id_jabatan = p.id_jabatan
                            AND ja.id_jabatan_atasan = ?
                      )
                  )
              )`;
            params.push(giver.id_pengguna, giver.id_jabatan);
        } else {
            query += ` AND p.id_atasan = ?`;
            params.push(giver.id_pengguna);
        }
    }

    query += ` ORDER BY tugas_aktif ASC, p.nama ASC`;
    const [rows] = await connection.execute(query, params);

    return rows.map((row) => {
        const aktif = Number(row.tugas_aktif || 0);
        const selesai = Number(row.tugas_selesai || 0);
        const subDef = getRoleDefinition(row);
        return {
            ...row,
            level_hierarki: subDef ? subDef.level : giverDef.allowedTargetLevel,
            role_key: subDef ? subDef.roleKey : null,
            tugas_aktif: aktif,
            tugas_aktif_kepanitiaan: Number(row.tugas_aktif_kepanitiaan),
            tugas_selesai: selesai,
            kategori_beban: aktif === 0 ? "Kosong / Siap" : aktif <= 2 ? "Ideal" : "Padat"
        };
    });
}

// Helper: telusuri seluruh rantai ID penugasan (dari root teratas hingga seluruh turunan di bawahnya) untuk FR-05 (#88)
async function getChainTaskIds(connection, idPenugasan) {
    const startId = Number(idPenugasan);
    if (!startId) return { rootId: null, chainIds: [] };

    // 1. Naik ke root paling atas
    let rootId = startId;
    const upVisited = new Set([startId]);
    while (true) {
        const [[row]] = await connection.execute(
            "SELECT id_penugasan, id_penugasan_asal FROM penugasan WHERE id_penugasan = ? LIMIT 1",
            [rootId]
        );
        if (!row || !row.id_penugasan_asal || upVisited.has(Number(row.id_penugasan_asal))) {
            break;
        }
        rootId = Number(row.id_penugasan_asal);
        upVisited.add(rootId);
    }

    // 2. Turun BFS untuk mengumpulkan seluruh descendant
    const chainIds = [rootId];
    const visited = new Set([rootId]);
    const queue = [rootId];
    while (queue.length > 0) {
        const current = queue.shift();
        const [children] = await connection.execute(
            "SELECT id_penugasan FROM penugasan WHERE id_penugasan_asal = ? ORDER BY id_penugasan ASC",
            [current]
        );
        for (const child of children) {
            const cid = Number(child.id_penugasan);
            if (!visited.has(cid)) {
                visited.add(cid);
                chainIds.push(cid);
                queue.push(cid);
            }
        }
    }

    return { rootId, chainIds };
}

// Helper: cari pelaksana aktif paling bawah pada rantai delegasi & hitung Global Delegation Lock (in-memory dari daftar rows)
function attachActiveExecutorInfo(rows, viewer = null) {
    const childrenByParent = new Map();
    for (const r of rows) {
        if (r.id_penugasan_asal) {
            const pid = Number(r.id_penugasan_asal);
            if (!childrenByParent.has(pid)) childrenByParent.set(pid, []);
            childrenByParent.get(pid).push(r);
        }
    }

    return rows.map((r) => {
        let deepest = r;
        const visited = new Set([Number(r.id_penugasan)]);
        while (true) {
            const kids = (childrenByParent.get(Number(deepest.id_penugasan)) || []).filter(
                (c) => !['Dibatalkan', 'Ditolak'].includes(c.status) && !visited.has(Number(c.id_penugasan))
            );
            if (kids.length === 0) break;
            // Pilih anak aktif terbaru
            kids.sort((a, b) => Number(b.id_penugasan) - Number(a.id_penugasan));
            deepest = kids[0];
            visited.add(Number(deepest.id_penugasan));
        }

        const directChildren = childrenByParent.get(Number(r.id_penugasan)) || [];
        const isAcceptedOrDelegated =
            (r.status !== "Ditugaskan" && r.status !== "Ditolak") ||
            Number(r.jumlah_delegasi || 0) > 0;

        const lockState = viewer
            ? evaluateDelegationState(r, viewer, directChildren)
            : {
                  can_delegate: false,
                  delegation_ui_state: "LOCKED_HIDE",
                  lock_reason: null,
              };

        return {
            ...r,
            is_accepted_or_delegated: isAcceptedOrDelegated,
            can_delegate: lockState.can_delegate,
            delegation_ui_state: lockState.delegation_ui_state,
            lock_reason: lockState.lock_reason,
            has_active_delegation: Boolean(lockState.has_active_delegation),
            can_update_progress: lockState.can_update_progress !== false,
            pelaksana_aktif_nama: deepest.nama_penerima,
            pelaksana_aktif_jabatan: deepest.jabatan_penerima,
            pelaksana_aktif_id: deepest.id_penerima,
        };
    });
}

// GET /api/penugasan/:id/calon-penerima (FR-04 #89 — memblokir penerima yang sebelumnya menolak tugas ini)
async function listCalonPenerima(req, res) {
    const id_penugasan = Number(req.params.id);
    const userId = Number(req.user?.id_pengguna || req.headers["x-user-id"] || req.query.userId);
    const connection = await db.getConnection();
    try {
        const giver = await getUserInfo(connection, userId);
        if (!giver) {
            return res.status(400).json({ message: "Pengguna tidak ditemukan." });
        }
        const [subordinates, rejectedIds] = await Promise.all([
            getSubordinatesForUser(connection, giver),
            getRejectedUserIdsForTask(connection, id_penugasan),
        ]);
        const rejectedSet = new Set(rejectedIds);
        const filtered = subordinates.filter((sub) => !rejectedSet.has(Number(sub.id_pengguna)));

        return res.json({
            data: filtered,
            rejected_user_ids: rejectedIds,
        });
    } catch (error) {
        console.error("Gagal memuat calon penerima delegasi:", error);
        return res.status(500).json({ message: "Gagal memuat calon penerima delegasi." });
    } finally {
        connection.release();
    }
}

// GET /api/penugasan/bawahan & GET /api/penugasan/penerima (FR-02 #44)
async function listBawahan(req, res) {
    const userId = Number(req.user?.id_pengguna || req.headers["x-user-id"] || req.query.userId);
    const connection = await db.getConnection();
    try {
        const giver = await getUserInfo(connection, userId);
        if (!giver) {
            return res.status(400).json({ message: "Pengguna tidak ditemukan." });
        }
        const subordinates = await getSubordinatesForUser(connection, giver);
        return res.json({ data: subordinates });
    } catch (error) {
        console.error("Gagal memuat daftar bawahan:", error);
        return res.status(500).json({ message: "Gagal memuat daftar bawahan." });
    } finally {
        connection.release();
    }
}

// GET /api/penugasan & GET /api/penugasan/keluar (FR-01 #68)
async function listPenugasan(req, res) {
    const userId = Number(req.user?.id_pengguna || req.headers["x-user-id"] || req.query.userId);
    const cacheKey = `${PENUGASAN_CACHE_PREFIX}${userId}|${req.user?.roleKey || ""}|${req.query.priority || ""}|${req.query.sort || ""}|${req.query.page || ""}|${req.query.limit || ""}`;
    const cached = appCache.get(cacheKey);
    if (cached) {
        return res.json(cached);
    }
    try {
        const userPromise = req.user
            ? Promise.resolve(req.user)
            : getUserInfo(db, userId);

        const [user, [rows], [delegasiRows]] = await Promise.all([
            userPromise,
            db.execute(
                `SELECT pg.id_penugasan, pg.id_pemberi, pg.id_penerima, pg.id_penugasan_asal,
                        pg.id_kepanitiaan, pg.deskripsi, pg.prioritas, pg.tenggat, pg.status,
                        pg.persen_progres, pg.catatan_progres, pg.alasan_delegasi,
                        pg.alasan_penolakan, pg.tgl_respons, pg.tgl_penugasan, pg.tgl_selesai,
                        pg.alasan_pembatalan, pg.tgl_pembatalan, pg.attachment_url, pg.attachment_name,
                        pg.is_bypass, pg.deadline_reminder_sent,
                        DATE_FORMAT(pg.tenggat, '%Y-%m-%d') AS tenggat_kalender,
                        pemberi.nama AS nama_pemberi,
                        jpemberi.nama_jabatan AS jabatan_pemberi,
                        upemberi.nama_unit AS unit_pemberi,
                        penerima.nama AS nama_penerima,
                        jpenerima.nama_jabatan AS jabatan_penerima,
                        upenerima.nama_unit AS unit_penerima,
                        penerima.id_atasan AS id_atasan_penerima,
                        asal.deskripsi AS deskripsi_asal
                 FROM penugasan pg
                 INNER JOIN pengguna pemberi ON pemberi.id_pengguna = pg.id_pemberi
                 INNER JOIN jabatan jpemberi ON jpemberi.id_jabatan = pemberi.id_jabatan
                 INNER JOIN unit_kerja upemberi ON upemberi.id_unit = pemberi.id_unit
                 INNER JOIN pengguna penerima ON penerima.id_pengguna = pg.id_penerima
                 INNER JOIN jabatan jpenerima ON jpenerima.id_jabatan = penerima.id_jabatan
                 INNER JOIN unit_kerja upenerima ON upenerima.id_unit = penerima.id_unit
                 LEFT JOIN penugasan asal ON asal.id_penugasan = pg.id_penugasan_asal
                 ORDER BY pg.id_penugasan DESC`
            ),
            db.execute(
                `SELECT dp.id_delegasi, dp.id_penugasan, dp.status_delegasi, pdel.nama AS nama_penerima_delegasi
                 FROM delegasi_penugasan dp
                 INNER JOIN pengguna pdel ON pdel.id_pengguna = dp.id_penerima_delegasi
                 ORDER BY dp.id_delegasi DESC`
            ),
        ]);

        if (!user) {
            return res.status(401).json({ message: "Sesi pengguna tidak valid." });
        }

        // Bangun peta agregasi delegasi & anak penugasan di memori (O(N), menghilangkan 6 correlated subquery)
        const delegasiMap = new Map();
        for (const d of delegasiRows) {
            const pid = Number(d.id_penugasan);
            const cur = delegasiMap.get(pid);
            if (!cur) {
                delegasiMap.set(pid, {
                    count: 1,
                    latestNama: d.nama_penerima_delegasi,
                    latestStatus: d.status_delegasi,
                });
            } else {
                cur.count += 1;
            }
        }

        const latestChildByParent = new Map();
        const latestRejectedChildByParent = new Map();
        for (const r of rows) {
            // rows sudah terurut DESC berdasarkan id_penugasan
            if (r.id_penugasan_asal) {
                const parentId = Number(r.id_penugasan_asal);
                if (!latestChildByParent.has(parentId)) {
                    latestChildByParent.set(parentId, r.id_penugasan);
                }
                if (r.status === "Ditolak" && !latestRejectedChildByParent.has(parentId)) {
                    latestRejectedChildByParent.set(parentId, {
                        alasan: r.alasan_penolakan,
                        nama: r.nama_penerima,
                    });
                }
            }
        }

        const hydratedRows = rows.map((r) => {
            const pid = Number(r.id_penugasan);
            const delInfo = delegasiMap.get(pid);
            const rejChild = latestRejectedChildByParent.get(pid);
            return {
                ...r,
                jumlah_delegasi: delInfo ? delInfo.count : 0,
                didelegasikan_ke_nama: delInfo ? delInfo.latestNama : null,
                status_delegasi_terakhir: delInfo ? delInfo.latestStatus : null,
                id_penugasan_anak_terakhir: latestChildByParent.get(pid) || null,
                alasan_penolakan_delegasi: rejChild ? rejChild.alasan : null,
                ditolak_oleh_delegasi_nama: rejChild ? rejChild.nama : null,
            };
        });

        const enrichedRows = attachActiveExecutorInfo(hydratedRows, user).map((r) => ({
            ...r,
            priority: normalizePriority(r.prioritas) || "normal",
            is_bypass: Boolean(r.is_bypass),
            deadline_reminder_sent: Boolean(r.deadline_reminder_sent),
        }));

        const priorityFilter = req.query.priority ? normalizePriority(req.query.priority) : null;
        const sortByPriority = String(req.query.sort || "").toLowerCase() === "priority";

        const applyFilterAndSort = (list) => {
            let out = priorityFilter ? list.filter((r) => r.priority === priorityFilter) : list;
            if (sortByPriority) {
                out = [...out].sort(
                    (a, b) =>
                        (PRIORITY_RANK[a.priority] || 9) - (PRIORITY_RANK[b.priority] || 9) ||
                        Number(b.id_penugasan) - Number(a.id_penugasan)
                );
            }
            return out;
        };

        // FR-01 (#68): Filter ketat berdasarkan creator_id = user.id_pengguna
        // Tugas buatan Wakil Dekan I/II untuk Kepala Kantor hanya tampil di akun Wakil Dekan pembuatnya dan tidak bocor ke Dekan.
        const dikelolaAll = applyFilterAndSort(
            enrichedRows.filter((r) => Number(r.id_pemberi) === Number(user.id_pengguna))
        );

        // Filter penugasan masuk (ditujukan kepada user ini)
        // FR-07 (#84): Pada sisi Staff/Tendik, tugas berstatus 'Dibatalkan' tidak boleh muncul
        const isStaffTendik = user.nama_role === "Tendik";
        const masukAll = applyFilterAndSort(
            enrichedRows.filter(
                (r) =>
                    Number(r.id_penerima) === Number(user.id_pengguna) &&
                    (!isStaffTendik || r.status !== "Dibatalkan")
            )
        );
        const semuaAll = applyFilterAndSort(
            isStaffTendik
                ? enrichedRows.filter((r) => r.status !== "Dibatalkan")
                : enrichedRows
        );

        // Paginasi opsional (?page=1&limit=20) agar payload dapat dibatasi tanpa mematahkan kompatibilitas frontend
        const parsedLimit = Number(req.query.limit);
        const parsedPage = Math.max(1, Number(req.query.page) || 1);
        if (Number.isInteger(parsedLimit) && parsedLimit > 0) {
            const safeLimit = Math.min(200, parsedLimit);
            const offset = (parsedPage - 1) * safeLimit;
            const pagedPayload = {
                dikelola: dikelolaAll.slice(offset, offset + safeLimit),
                masuk: masukAll.slice(offset, offset + safeLimit),
                semua: semuaAll.slice(offset, offset + safeLimit),
                pagination: {
                    page: parsedPage,
                    limit: safeLimit,
                    totalDikelola: dikelolaAll.length,
                    totalMasuk: masukAll.length,
                    totalSemua: semuaAll.length,
                },
            };
            appCache.set(cacheKey, pagedPayload, PENUGASAN_CACHE_TTL_MS);
            return res.json(pagedPayload);
        }

        const fullPayload = {
            dikelola: dikelolaAll,
            masuk: masukAll,
            semua: semuaAll,
        };
        appCache.set(cacheKey, fullPayload, PENUGASAN_CACHE_TTL_MS);
        return res.json(fullPayload);
    } catch (error) {
        console.error("Gagal mengambil daftar penugasan:", error);
        return res.status(500).json({ message: "Gagal mengambil daftar penugasan." });
    }
}

// UC-04: POST /api/penugasan (FR-01 #68, FR-02 #44, & Tahap 7B: Prioritas, Konsideran, Mode Bypass Wadek)
async function createPenugasan(req, res) {
    const id_pemberi = Number(req.user?.id_pengguna || req.headers["x-user-id"]);
    const id_penerima = Number(req.body.id_penerima ?? req.body.assignee_id);
    const deskripsi = (req.body.deskripsi || "").trim();
    const rawPriority = req.body.priority ?? req.body.prioritas ?? "normal";
    const prioritas = normalizePriority(rawPriority);
    const konsideran = req.body.konsideran ? String(req.body.konsideran).trim() : null;
    const is_bypass =
        req.body.is_bypass === true ||
        req.body.is_bypass === "true" ||
        req.body.is_bypass === 1 ||
        req.body.is_bypass === "1";
    const bypass_reason = req.body.bypass_reason ? String(req.body.bypass_reason).trim() : null;
    const tenggat = req.body.tenggat;
    const id_kepanitiaan = req.body.id_kepanitiaan ? Number(req.body.id_kepanitiaan) : null;
    const attachment_url = req.file ? `/uploads/penugasan/${req.file.filename}` : null;
    const attachment_name = req.file ? req.file.originalname : null;

    if (!id_pemberi || !id_penerima || !deskripsi || !tenggat) {
        return res.status(400).json({
            message: "Penerima penugasan, deskripsi, prioritas, dan tenggat waktu wajib diisi."
        });
    }
    if (!prioritas) {
        return res.status(400).json({
            message: "Prioritas harus bernilai mendesak, penting, atau normal."
        });
    }
    const tenggatDateStr = String(tenggat).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tenggatDateStr) || tenggatDateStr < getTodayWibDateStr()) {
        return res.status(400).json({
            message: "Tenggat waktu penugasan tidak boleh sebelum tanggal hari ini."
        });
    }

    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        const giver = await getUserInfo(connection, id_pemberi);
        const receiver = await getUserInfo(connection, id_penerima);
        const giverDef = getRoleDefinition(giver);
        const receiverDef = getRoleDefinition(receiver);

        if (is_bypass) {
            if (giverDef?.code !== "LEVEL_2_WAKIL_DEKAN") {
                await connection.rollback();
                return res.status(403).json({
                    message: "Mode bypass langsung ke Kasi hanya tersedia untuk Wakil Dekan I atau Wakil Dekan II."
                });
            }
            if (!bypass_reason) {
                await connection.rollback();
                return res.status(400).json({
                    message: "Alasan eskalasi / bypass wajib diisi saat mengirim penugasan langsung ke Kasi."
                });
            }
            if (!receiver || receiver.nama_role !== "Kasi") {
                await connection.rollback();
                return res.status(403).json({
                    message: "Pada mode bypass, Wakil Dekan hanya dapat mengirim penugasan langsung kepada Kasi aktif."
                });
            }
        } else {
            const hierarchyCheck = validateStrictOneLevelDown(giver, receiver, "penugasan");
            if (!hierarchyCheck.valid) {
                await connection.rollback();
                return res.status(hierarchyCheck.status).json({
                    message: hierarchyCheck.message
                });
            }
        }

        const attachment_data = req.file?.path ? await fsPromises.readFile(req.file.path).catch(() => null) : null;

        const [result] = await connection.execute(
            `INSERT INTO penugasan
                (id_pemberi, id_penerima, id_kepanitiaan, deskripsi, prioritas, tenggat, status, persen_progres, tgl_penugasan, attachment_url, attachment_name, attachment_data, konsideran, is_bypass, bypass_reason, deadline_reminder_sent)
             VALUES (?, ?, ?, ?, ?, ?, 'Ditugaskan', 0, CURRENT_DATE, ?, ?, ?, ?, ?, ?, FALSE)`,
            [
                id_pemberi,
                id_penerima,
                id_kepanitiaan,
                deskripsi,
                prioritas,
                tenggat,
                attachment_url,
                attachment_name,
                attachment_data,
                konsideran || null,
                is_bypass ? 1 : 0,
                is_bypass ? bypass_reason : null,
            ]
        );
        const newId = result.insertId;

        const historyNote = is_bypass
            ? `[BYPASS / ESKALASI] Penugasan dikirim langsung oleh ${giver.nama} (${giver.nama_jabatan}) kepada ${receiver.nama} (${receiver.nama_jabatan}) karena Kepala Kantor berhalangan. Alasan: "${bypass_reason}"`
            : `Penugasan dibuat oleh ${giver.nama} (${giver.nama_jabatan}) kepada ${receiver.nama} (${receiver.nama_jabatan}) [Level ${giverDef?.level ?? "-"} → Level ${receiverDef?.level ?? "-"}]`;

        await connection.execute(
            `INSERT INTO riwayat_penugasan (id_penugasan, id_pengguna, status_lama, status_baru, progres, catatan, waktu_perubahan)
             VALUES (?, ?, NULL, 'Ditugaskan', 0, ?, NOW())`,
            [newId, id_pemberi, historyNote]
        );

        await connection.execute(
            `INSERT INTO audit_trail (id_pengguna, jenis_aktivitas, objek_diubah, id_objek, data_sesudah, keterangan)
             VALUES (?, ?, 'PENUGASAN', ?, ?, ?)`,
            [
                id_pemberi,
                is_bypass ? "CREATE_PENUGASAN_BYPASS" : "CREATE_PENUGASAN",
                newId,
                JSON.stringify({ id_penerima, deskripsi, prioritas, konsideran, is_bypass, bypass_reason, tenggat, status: "Ditugaskan" }),
                is_bypass
                    ? `Membuat penugasan bypass #${newId} langsung ke Kasi ${receiver.nama}`
                    : `Membuat penugasan baru #${newId} untuk ${receiver.nama}`
            ]
        );

        // Kirim notifikasi penugasan baru ke penerima
        await createNotification(connection, {
            id_penerima,
            id_pengirim: id_pemberi,
            id_penugasan: newId,
            jenis: is_bypass ? "TUGAS_BYPASS" : "TUGAS_BARU",
            judul: is_bypass
                ? `Penugasan Bypass #PN-${String(newId).padStart(3, "0")} dari ${giver.nama}`
                : `Penugasan Baru #PN-${String(newId).padStart(3, "0")} dari ${giver.nama}`,
            pesan: is_bypass
                ? `${giver.nama} (${giver.nama_jabatan}) mengirim penugasan langsung (Bypass): "${deskripsi}". Alasan bypass: ${bypass_reason}`
                : `${giver.nama} (${giver.nama_jabatan}) memberikan penugasan baru: "${deskripsi}" (Prioritas: ${prioritas}, Tenggat: ${tenggat}).`,
        });

        // Catatan: Saat Mode Bypass digunakan, akun jabatan yang di-bypass / nonaktif sementara TIDAK menerima notifikasi tembusan.
        // Jejak bypass tetap tercatat pada riwayat_penugasan (Lini Masa) dan audit_trail.

        await connection.commit();
        invalidatePenugasanCache();

        // Notifikasi email (non-blocking, fail-safe)
        emailService.sendTaskAssignmentEmail({
            to: receiver.username,
            recipientName: receiver.nama,
            giverName: `${giver.nama} (${giver.nama_jabatan})`,
            deskripsi,
            prioritas,
            tenggat,
            idPenugasan: newId
        });

        return res.status(201).json({
            message: is_bypass
                ? "Penugasan bypass langsung ke Kasi berhasil dibuat dan tercatat di Lini Masa."
                : "Penugasan berhasil dibuat.",
            id_penugasan: newId,
            priority: prioritas,
            konsideran,
            is_bypass,
            bypass_reason: is_bypass ? bypass_reason : null,
            attachment_url,
            attachment_name,
        });
    } catch (error) {
        await connection.rollback();
        console.error("Gagal membuat penugasan:", error);
        return res.status(500).json({ message: "Gagal membuat penugasan." });
    } finally {
        connection.release();
    }
}

// UC-04: PUT /api/penugasan/:id (Ubah Penugasan / Tugaskan Ulang)
async function updatePenugasan(req, res) {
    const id_penugasan = Number(req.params.id);
    const id_pengguna = Number(req.user?.id_pengguna || req.headers["x-user-id"]);
    const id_penerima = Number(req.body.id_penerima ?? req.body.assignee_id);
    const deskripsi = (req.body.deskripsi || "").trim();
    const rawPriority = req.body.priority ?? req.body.prioritas;
    const prioritas = normalizePriority(rawPriority);
    const konsideran = req.body.konsideran !== undefined ? (String(req.body.konsideran || "").trim() || null) : undefined;
    const tenggat = req.body.tenggat;
    const alasan_pengalihan = String(req.body.alasan_pengalihan ?? req.body.reason ?? "").trim();

    if (!id_penugasan || !id_penerima || !deskripsi || !prioritas || !tenggat) {
        return res.status(400).json({ message: "Seluruh field perubahan penugasan wajib diisi." });
    }
    const tenggatUpdateStr = String(tenggat).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tenggatUpdateStr) || tenggatUpdateStr < getTodayWibDateStr()) {
        return res.status(400).json({ message: "Tenggat waktu penugasan tidak boleh sebelum tanggal hari ini." });
    }

    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        const [[existing]] = await connection.execute(
            "SELECT * FROM penugasan WHERE id_penugasan = ? LIMIT 1 FOR UPDATE",
            [id_penugasan]
        );
        if (!existing) {
            await connection.rollback();
            return res.status(404).json({ message: "Data penugasan tidak ditemukan." });
        }
        if (existing.status === "Dibatalkan" || existing.status === "Selesai") {
            await connection.rollback();
            return res.status(400).json({ message: "Penugasan yang sudah selesai atau dibatalkan tidak dapat diubah." });
        }

        const actorId = id_pengguna || existing.id_pemberi;
        const giver = await getUserInfo(connection, actorId);
        if (!giver || Number(existing.id_pemberi) !== Number(actorId)) {
            await connection.rollback();
            return res.status(403).json({ message: "Anda hanya dapat mengubah penugasan yang Anda buat sendiri." });
        }

        const receiver = await getUserInfo(connection, id_penerima);
        if (!receiver) {
            await connection.rollback();
            return res.status(400).json({ message: "Penerima penugasan tidak ditemukan." });
        }

        // Validasi ketat: hanya boleh ke bawahan langsung 1 level di bawah (atau sesama Kasi aktif khusus tugas bypass)
        if (existing.is_bypass) {
            if (receiver.nama_role !== "Kasi") {
                await connection.rollback();
                return res.status(403).json({
                    message: "Pada penugasan bypass, penerima harus ber-role Kasi aktif."
                });
            }
        } else {
            const hierarchyCheck = validateStrictOneLevelDown(giver, receiver, "penugasan");
            if (!hierarchyCheck.valid) {
                await connection.rollback();
                return res.status(hierarchyCheck.status).json({
                    message: hierarchyCheck.message
                });
            }
        }

        const isAssigneeChanged = Number(id_penerima) !== Number(existing.id_penerima);
        const wasRejected = existing.status === "Ditolak";
        if (isAssigneeChanged && !wasRejected && !alasan_pengalihan) {
            await connection.rollback();
            return res.status(400).json({
                message: "Alasan pengalihan pelaksana wajib diisi saat mengganti penerima penugasan."
            });
        }
        if (wasRejected || isAssigneeChanged) {
            const rejectedIds = await getRejectedUserIdsForTask(connection, id_penugasan);
            if (rejectedIds.includes(Number(id_penerima))) {
                await connection.rollback();
                return res.status(400).json({
                    message: "Penerima yang dipilih sebelumnya telah menolak penugasan ini. Silakan pilih bawahan lain."
                });
            }
        }

        const progressAtTransfer = Number(existing.persen_progres || 0);
        const newStatus = isAssigneeChanged
            ? progressAtTransfer > 0
                ? "Dikerjakan"
                : existing.status === "Diterima"
                  ? "Diterima"
                  : "Ditugaskan"
            : wasRejected
              ? "Ditugaskan"
              : existing.status;

        const oldAssignee = isAssigneeChanged ? await getUserInfo(connection, existing.id_penerima) : null;
        const removeAttachment =
            req.body.remove_attachment === true ||
            req.body.remove_attachment === "true" ||
            req.body.remove_attachment === 1 ||
            req.body.remove_attachment === "1";
        const newAttachmentUrl = req.file ? `/uploads/penugasan/${req.file.filename}` : null;
        const newAttachmentName = req.file ? req.file.originalname : null;
        const newAttachmentData = req.file?.path ? await fsPromises.readFile(req.file.path).catch(() => null) : null;

        let attachmentSql = "";
        const attachmentParams = [];
        if (req.file) {
            attachmentSql = ", attachment_url = ?, attachment_name = ?, attachment_data = ?";
            attachmentParams.push(newAttachmentUrl, newAttachmentName, newAttachmentData);
        } else if (removeAttachment) {
            attachmentSql = ", attachment_url = NULL, attachment_name = NULL, attachment_data = NULL";
        }

        await connection.execute(
            `UPDATE penugasan
             SET id_penerima = ?,
                 deskripsi = ?,
                 prioritas = ?,
                 konsideran = COALESCE(?, konsideran),
                 tenggat = ?,
                 status = ?,
                 alasan_penolakan = CASE WHEN ? THEN NULL ELSE alasan_penolakan END,
                 tgl_respons = CASE WHEN ? THEN NULL ELSE tgl_respons END,
                 deadline_reminder_sent = CASE WHEN ? THEN FALSE ELSE deadline_reminder_sent END${attachmentSql}
             WHERE id_penugasan = ?`,
            [
                id_penerima,
                deskripsi,
                prioritas,
                konsideran ?? null,
                tenggat,
                newStatus,
                wasRejected || isAssigneeChanged,
                wasRejected,
                isAssigneeChanged,
                ...attachmentParams,
                id_penugasan,
            ]
        );

        const riwayatNote = isAssigneeChanged
            ? `[REASSIGNED] Dialihkan dari ${oldAssignee?.nama || "Pelaksana Lama"} ke ${receiver.nama} (${receiver.nama_jabatan}) pada progress ${progressAtTransfer}%${alasan_pengalihan ? ` — Alasan: ${alasan_pengalihan}` : ""}`
            : wasRejected
              ? `Penugasan ditugaskan ulang kepada ${receiver.nama} (${receiver.nama_jabatan})`
              : `Rincian penugasan diperbarui oleh ${giver.nama}`;

        await connection.execute(
            `INSERT INTO riwayat_penugasan (id_penugasan, id_pengguna, status_lama, status_baru, progres, catatan, waktu_perubahan)
             VALUES (?, ?, ?, ?, ?, ?, NOW())`,
            [
                id_penugasan,
                actorId,
                existing.status,
                newStatus,
                progressAtTransfer,
                riwayatNote
            ]
        );

        await connection.execute(
            `INSERT INTO audit_trail (id_pengguna, jenis_aktivitas, objek_diubah, id_objek, data_sebelum, data_sesudah, keterangan)
             VALUES (?, ?, 'PENUGASAN', ?, ?, ?, ?)`,
            [
                actorId,
                isAssigneeChanged ? "REASSIGN_PENUGASAN" : "UPDATE_PENUGASAN",
                id_penugasan,
                JSON.stringify({
                    id_penerima: existing.id_penerima,
                    deskripsi: existing.deskripsi,
                    prioritas: existing.prioritas,
                    tenggat: existing.tenggat,
                    status: existing.status
                }),
                JSON.stringify({
                    id_penerima,
                    deskripsi,
                    prioritas,
                    tenggat,
                    status: newStatus,
                    ...(isAssigneeChanged ? { alasan_pengalihan } : {}),
                }),
                isAssigneeChanged
                    ? `Mengubah & mengalihkan penugasan #${id_penugasan} dari ${oldAssignee?.nama || "Pelaksana Lama"} ke ${receiver.nama}`
                    : "Mengubah data penugasan"
            ]
        );

        if (isAssigneeChanged) {
            await createNotification(connection, {
                id_penerima: existing.id_penerima,
                id_pengirim: actorId,
                id_penugasan,
                jenis: "TUGAS_DIALIHKAN",
                judul: `Penugasan #PN-${String(id_penugasan).padStart(3, "0")} Dialihkan`,
                pesan: `Penugasan "${deskripsi}" telah dialihkan oleh ${giver.nama} kepada ${receiver.nama}.${alasan_pengalihan ? ` Alasan: ${alasan_pengalihan}` : ""}`,
            });
            await createNotification(connection, {
                id_penerima: id_penerima,
                id_pengirim: actorId,
                id_penugasan,
                jenis: "TUGAS_BARU",
                judul: `Penugasan Alih Tugas #PN-${String(id_penugasan).padStart(3, "0")}`,
                pesan: `${giver.nama} (${giver.nama_jabatan}) mengalihkan penugasan "${deskripsi}" kepada Anda (progres warisan ${progressAtTransfer}%).${alasan_pengalihan ? ` Alasan: ${alasan_pengalihan}` : ""}`,
            });
        }

        await connection.commit();
        invalidatePenugasanCache();

        if (isAssigneeChanged) {
            if (oldAssignee?.username) {
                emailService.sendTaskReassignedEmail({
                    to: oldAssignee.username,
                    recipientName: oldAssignee.nama,
                    giverName: `${giver.nama} (${giver.nama_jabatan})`,
                    oldAssigneeName: oldAssignee.nama,
                    newAssigneeName: receiver.nama,
                    deskripsi,
                    progressAtTransfer,
                    reason: alasan_pengalihan,
                    idPenugasan: id_penugasan,
                    isNewAssignee: false,
                });
            }
            if (receiver?.username) {
                emailService.sendTaskReassignedEmail({
                    to: receiver.username,
                    recipientName: receiver.nama,
                    giverName: `${giver.nama} (${giver.nama_jabatan})`,
                    oldAssigneeName: oldAssignee?.nama,
                    newAssigneeName: receiver.nama,
                    deskripsi,
                    progressAtTransfer,
                    reason: alasan_pengalihan,
                    idPenugasan: id_penugasan,
                    isNewAssignee: true,
                });
            }
        }

        return res.json({
            message: isAssigneeChanged
                ? `Penugasan berhasil diperbarui dan dialihkan ke ${receiver.nama} (progres ${progressAtTransfer}% dipertahankan).`
                : "Penugasan berhasil diperbarui.",
            status: newStatus,
            reassigned: isAssigneeChanged,
        });
    } catch (error) {
        await connection.rollback();
        console.error("Gagal mengubah penugasan:", error);
        return res.status(500).json({ message: "Gagal mengubah penugasan." });
    } finally {
        connection.release();
    }
}

// FR-04 (Tahap 7B): PATCH /api/penugasan/:id/reassign — Ganti Delegasi Salah Pilih & Alih Tugas Tengah Jalan
async function reassignPenugasan(req, res) {
    const id_penugasan = Number(req.params.id);
    const actorId = Number(req.user?.id_pengguna || req.headers["x-user-id"]);
    const new_assignee_id = Number(req.body.new_assignee_id ?? req.body.id_penerima_baru);
    const reason = String(req.body.reason ?? req.body.alasan ?? "").trim();

    if (!id_penugasan || !new_assignee_id || !reason) {
        return res.status(400).json({
            message: "Pelaksana pengganti dan alasan pengalihan tugas wajib diisi."
        });
    }

    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        const [[existing]] = await connection.execute(
            "SELECT * FROM penugasan WHERE id_penugasan = ? LIMIT 1 FOR UPDATE",
            [id_penugasan]
        );
        if (!existing) {
            await connection.rollback();
            return res.status(404).json({ message: "Penugasan tidak ditemukan." });
        }
        if (["Selesai", "Dibatalkan"].includes(existing.status)) {
            await connection.rollback();
            return res.status(400).json({
                message: "Penugasan yang sudah selesai atau dibatalkan tidak dapat dialihkan."
            });
        }

        const actor = await getUserInfo(connection, actorId);
        const oldAssignee = await getUserInfo(connection, existing.id_penerima);
        const newAssignee = await getUserInfo(connection, new_assignee_id);
        const actorDef = getRoleDefinition(actor);

        if (!actor) {
            await connection.rollback();
            return res.status(401).json({ message: "Sesi pengguna tidak valid." });
        }

        // Otorisasi: hanya pemberi tugas langsung, Dekan (Level 1), atau Superadmin
        const isAllowedActor =
            Number(existing.id_pemberi) === Number(actorId) ||
            actorDef?.code === "LEVEL_1_DEKAN" ||
            actor.nama_role === "Superadmin";
        if (!isAllowedActor) {
            await connection.rollback();
            return res.status(403).json({
                message: "Anda tidak memiliki wewenang untuk mengalihkan pelaksana penugasan ini."
            });
        }

        if (Number(new_assignee_id) === Number(existing.id_penerima)) {
            await connection.rollback();
            return res.status(400).json({
                message: "Pelaksana pengganti tidak boleh sama dengan pelaksana saat ini."
            });
        }
        if (!newAssignee) {
            await connection.rollback();
            return res.status(400).json({ message: "Pelaksana pengganti tidak ditemukan." });
        }

        // Blokir penolak sebelumnya (#89)
        const rejectedIds = await getRejectedUserIdsForTask(connection, id_penugasan);
        if (rejectedIds.includes(Number(new_assignee_id))) {
            await connection.rollback();
            return res.status(400).json({
                message: "Pelaksana yang dipilih sebelumnya telah menolak penugasan ini. Silakan pilih pegawai lain."
            });
        }

        // Validasi hierarki: jika bypass Wadek -> Kasi, target harus Kasi aktif; selain itu validasi sesuai pemberi
        const giver = await getUserInfo(connection, existing.id_pemberi);
        if (existing.is_bypass) {
            if (newAssignee.nama_role !== "Kasi") {
                await connection.rollback();
                return res.status(403).json({
                    message: "Pada penugasan bypass, pelaksana pengganti harus ber-role Kasi aktif."
                });
            }
        } else {
            const hierarchyCheck = validateStrictOneLevelDown(giver, newAssignee, "penugasan");
            if (!hierarchyCheck.valid) {
                await connection.rollback();
                return res.status(hierarchyCheck.status).json({
                    message: hierarchyCheck.message
                });
            }
        }

        const progressAtTransfer = Number(existing.persen_progres || 0);
        // Jika sudah dikerjakan (progress > 0), pertahankan status Dikerjakan agar Pelaksana B langsung melanjutkan dari progress warisan.
        // Jika sebelumnya Diterima (progress 0), pertahankan Diterima. Jika Ditugaskan/Ditolak, set Ditugaskan.
        const nextStatus =
            progressAtTransfer > 0
                ? "Dikerjakan"
                : existing.status === "Diterima"
                  ? "Diterima"
                  : "Ditugaskan";

        await connection.execute(
            `UPDATE penugasan
             SET id_penerima = ?,
                 status = ?,
                 alasan_penolakan = NULL,
                 deadline_reminder_sent = FALSE
             WHERE id_penugasan = ?`,
            [new_assignee_id, nextStatus, id_penugasan]
        );

        const transferNote = `[REASSIGNED] Dialihkan dari ${oldAssignee?.nama || "Pelaksana Lama"} ke ${newAssignee.nama} (${newAssignee.nama_jabatan}) pada progress ${progressAtTransfer}% — Alasan: ${reason}`;

        await connection.execute(
            `INSERT INTO riwayat_penugasan (id_penugasan, id_pengguna, status_lama, status_baru, progres, catatan, waktu_perubahan)
             VALUES (?, ?, ?, ?, ?, ?, NOW())`,
            [id_penugasan, actorId, existing.status, nextStatus, progressAtTransfer, transferNote]
        );

        await connection.execute(
            `INSERT INTO audit_trail (id_pengguna, jenis_aktivitas, objek_diubah, id_objek, data_sebelum, data_sesudah, keterangan)
             VALUES (?, 'REASSIGN_PENUGASAN', 'PENUGASAN', ?, ?, ?, ?)`,
            [
                actorId,
                id_penugasan,
                JSON.stringify({ id_penerima: existing.id_penerima, status: existing.status, progres: progressAtTransfer }),
                JSON.stringify({ id_penerima: new_assignee_id, status: nextStatus, progres: progressAtTransfer, reason }),
                `Mengalihkan penugasan #${id_penugasan} dari ${oldAssignee?.nama || existing.id_penerima} ke ${newAssignee.nama}`
            ]
        );

        // Notifikasi ke Pelaksana Baru (B)
        await createNotification(connection, {
            id_penerima: new_assignee_id,
            id_pengirim: actorId,
            id_penugasan,
            jenis: "TUGAS_DIALIHKAN_MASUK",
            judul: `Penugasan Dialihkan #PN-${String(id_penugasan).padStart(3, "0")} kepada Anda`,
            pesan: `${actor.nama} mengalihkan tugas "${existing.deskripsi}" dari ${oldAssignee?.nama || "pelaksana sebelumnya"} kepada Anda (progres saat ini: ${progressAtTransfer}%). Alasan: ${reason}`,
        });

        // Notifikasi ke Pelaksana Lama (A)
        if (oldAssignee && Number(oldAssignee.id_pengguna) !== Number(actorId)) {
            await createNotification(connection, {
                id_penerima: oldAssignee.id_pengguna,
                id_pengirim: actorId,
                id_penugasan,
                jenis: "TUGAS_DIALIHKAN_KELUAR",
                judul: `Penugasan #PN-${String(id_penugasan).padStart(3, "0")} Telah Dialihkan`,
                pesan: `Tugas "${existing.deskripsi}" telah dialihkan oleh ${actor.nama} kepada ${newAssignee.nama} pada progres ${progressAtTransfer}%. Alasan: ${reason}`,
            });
        }

        await connection.commit();
        invalidatePenugasanCache();

        if (oldAssignee?.username) {
            emailService.sendTaskReassignedEmail({
                to: oldAssignee.username,
                recipientName: oldAssignee.nama,
                giverName: `${actor.nama} (${actor.nama_jabatan})`,
                oldAssigneeName: oldAssignee.nama,
                newAssigneeName: newAssignee.nama,
                deskripsi: existing.deskripsi,
                progressAtTransfer,
                reason,
                idPenugasan: id_penugasan,
                isNewAssignee: false,
            });
        }
        if (newAssignee?.username) {
            emailService.sendTaskReassignedEmail({
                to: newAssignee.username,
                recipientName: newAssignee.nama,
                giverName: `${actor.nama} (${actor.nama_jabatan})`,
                oldAssigneeName: oldAssignee?.nama,
                newAssigneeName: newAssignee.nama,
                deskripsi: existing.deskripsi,
                progressAtTransfer,
                reason,
                idPenugasan: id_penugasan,
                isNewAssignee: true,
            });
        }

        return res.json({
            message: `Penugasan berhasil dialihkan kepada ${newAssignee.nama} (progres ${progressAtTransfer}% tetap dipertahankan).`,
            id_penugasan,
            status: nextStatus,
            persen_progres: progressAtTransfer,
            from_user_id: existing.id_penerima,
            to_user_id: new_assignee_id,
        });
    } catch (error) {
        await connection.rollback();
        console.error("Gagal mengalihkan penugasan:", error);
        return res.status(500).json({ message: "Gagal mengalihkan pelaksana penugasan." });
    } finally {
        connection.release();
    }
}

// UC-04: PATCH /api/penugasan/:id/batal (Batalkan Penugasan - Tanpa DELETE)
async function cancelPenugasan(req, res) {
    const id_penugasan = Number(req.params.id);
    const id_pengguna = Number(req.user?.id_pengguna || req.headers["x-user-id"]);
    const alasan_pembatalan = (req.body.alasan_pembatalan || "").trim();

    if (!alasan_pembatalan) {
        return res.status(400).json({ message: "Alasan pembatalan wajib diisi." });
    }

    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        const [[existing]] = await connection.execute(
            "SELECT * FROM penugasan WHERE id_penugasan = ? LIMIT 1",
            [id_penugasan]
        );
        if (!existing) {
            await connection.rollback();
            return res.status(404).json({ message: "Penugasan tidak ditemukan." });
        }
        if (existing.status === "Dibatalkan") {
            await connection.rollback();
            return res.status(400).json({ message: "Penugasan ini sudah dibatalkan sebelumnya." });
        }

        const actorId = id_pengguna || existing.id_pemberi;

        await connection.execute(
            `UPDATE penugasan
             SET status = 'Dibatalkan',
                 alasan_pembatalan = ?,
                 tgl_pembatalan = CURRENT_DATE
             WHERE id_penugasan = ?`,
            [alasan_pembatalan, id_penugasan]
        );

        await connection.execute(
            `INSERT INTO riwayat_penugasan (id_penugasan, id_pengguna, status_lama, status_baru, progres, catatan, waktu_perubahan)
             VALUES (?, ?, ?, 'Dibatalkan', ?, ?, NOW())`,
            [id_penugasan, actorId, existing.status, existing.persen_progres, `Dibatalkan: ${alasan_pembatalan}`]
        );

        await connection.execute(
            `INSERT INTO audit_trail (id_pengguna, jenis_aktivitas, objek_diubah, id_objek, data_sebelum, data_sesudah, keterangan)
             VALUES (?, 'CANCEL_PENUGASAN', 'PENUGASAN', ?, ?, ?, ?)`,
            [
                actorId,
                id_penugasan,
                JSON.stringify({ status: existing.status }),
                JSON.stringify({ status: "Dibatalkan", alasan_pembatalan }),
                alasan_pembatalan
            ]
        );

        await connection.commit();
        invalidatePenugasanCache();

        // Notifikasi email pembatalan penugasan ke penerima (non-blocking, fail-safe)
        (async () => {
            const [[recipient]] = await db.execute("SELECT nama, username FROM pengguna WHERE id_pengguna = ? LIMIT 1", [existing.id_penerima]);
            const [[actor]] = await db.execute("SELECT nama FROM pengguna WHERE id_pengguna = ? LIMIT 1", [actorId]);
            if (recipient) {
                emailService.sendTaskCancelledEmail({
                    to: recipient.username,
                    recipientName: recipient.nama,
                    giverName: actor?.nama || "Pemberi Tugas",
                    deskripsi: existing.deskripsi,
                    alasanPembatalan: alasan_pembatalan,
                    idPenugasan: id_penugasan
                });
            }
        })().catch(() => {});

        return res.json({ message: "Penugasan berhasil dibatalkan." });
    } catch (error) {
        await connection.rollback();
        console.error("Gagal membatalkan penugasan:", error);
        return res.status(500).json({ message: "Gagal membatalkan penugasan." });
    } finally {
        connection.release();
    }
}

/**
 * UC-05: POST /api/penugasan/:id/delegasi (Mendelegasikan & Mendelegasikan Ulang Penugasan)
 * Mendukung:
 * 1. Pendelegasian berjenjang tugas masuk (Dekan/Wadek -> Kepala Kantor -> Kasi -> Staff)
 * 2. Delegasi ulang (Re-delegation) tugas yang sebelumnya ditolak oleh bawahan ke bawahan lain
 */
async function delegatePenugasan(req, res) {
    const id_penugasan = Number(req.params.id);
    const id_pemberi_delegasi = Number(req.user?.id_pengguna || req.headers["x-user-id"]);
    const id_penerima_delegasi = Number(
        req.body.id_penerima_delegasi ?? req.body.new_assignee_id ?? req.body.id_penerima
    );
    const alasan_delegasi = (req.body.alasan_delegasi || req.body.notes || "").trim();
    const tenggatInput = req.body.tenggat;

    if (!id_penugasan || !id_penerima_delegasi || !alasan_delegasi) {
        return res.status(400).json({
            message: "Penerima delegasi dan alasan/instruksi delegasi wajib diisi."
        });
    }

    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        const [[targetTask]] = await connection.execute(
            "SELECT * FROM penugasan WHERE id_penugasan = ? LIMIT 1 FOR UPDATE",
            [id_penugasan]
        );
        if (!targetTask) {
            await connection.rollback();
            return res.status(404).json({ message: "Penugasan tidak ditemukan." });
        }
        if (targetTask.status === "Dibatalkan" || targetTask.status === "Selesai") {
            await connection.rollback();
            return res.status(400).json({
                message: "Penugasan yang sudah selesai atau dibatalkan tidak dapat didelegasikan."
            });
        }

        const tenggat = tenggatInput || (targetTask.tenggat ? String(targetTask.tenggat).slice(0, 10) : null);
        if (!tenggat) {
            await connection.rollback();
            return res.status(400).json({ message: "Tenggat waktu wajib diisi." });
        }
        const tenggatDelegasiStr = String(tenggat).slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(tenggatDelegasiStr) || tenggatDelegasiStr < getTodayWibDateStr()) {
            await connection.rollback();
            return res.status(400).json({
                message: "Tenggat waktu pendelegasian tidak boleh sebelum tanggal hari ini."
            });
        }

        const actorId = id_pemberi_delegasi || targetTask.id_penerima;
        const delegator = await getUserInfo(connection, actorId);
        const targetSub = await getUserInfo(connection, id_penerima_delegasi);
        const hierarchyCheck = validateStrictOneLevelDown(delegator, targetSub, "delegasi");
        if (!hierarchyCheck.valid) {
            await connection.rollback();
            return res.status(hierarchyCheck.status).json({
                message: hierarchyCheck.message
            });
        }

        // Ambil seluruh sub-tugas anak langsung untuk evaluasi Global Delegation Lock (#86 perluasan)
        const [directChildren] = await connection.execute(
            `SELECT c.*, p.nama AS nama_penerima
             FROM penugasan c
             LEFT JOIN pengguna p ON p.id_pengguna = c.id_penerima
             WHERE c.id_penugasan_asal = ?
             FOR UPDATE`,
            [id_penugasan]
        );

        // Ambil nama penerima tugas saat ini untuk pesan lock_reason yang jelas
        const [[currentReceiverRow]] = await connection.execute(
            "SELECT nama FROM pengguna WHERE id_pengguna = ? LIMIT 1",
            [targetTask.id_penerima]
        );
        const targetTaskWithNames = {
            ...targetTask,
            nama_penerima: currentReceiverRow ? currentReceiverRow.nama : null,
        };

        const delegationState = evaluateDelegationState(targetTaskWithNames, delegator, directChildren);
        if (!delegationState.can_delegate) {
            await connection.rollback();
            const isUnauthorizedActor =
                Number(targetTask.id_pemberi) !== Number(actorId) &&
                Number(targetTask.id_penerima) !== Number(actorId);
            if (isUnauthorizedActor) {
                return res.status(403).json({
                    message: "Anda hanya dapat mendelegasikan penugasan yang menjadi kewenangan Anda."
                });
            }
            if (delegationState.delegation_ui_state === "WAITING_RESPONSE") {
                return res.status(400).json({
                    message: "Tugas sudah didelegasikan dan masih menunggu respon bawahan. Delegasi ulang hanya dapat dilakukan jika bawahan menolak."
                });
            }
            if (Number(targetTask.id_penerima) === Number(actorId) && targetTask.status === "Ditugaskan") {
                return res.status(400).json({
                    message: "Anda harus menerima (Terima) penugasan terlebih dahulu sebelum dapat mendelegasikannya."
                });
            }
            return res.status(400).json({
                message: "Tugas sudah diterima atau sedang diproses oleh bawahan sehingga tidak dapat didelegasikan kembali."
            });
        }

        // FR-04 (#89): Blokir delegasi/re-delegasi ke pengguna yang sebelumnya pernah menolak tugas ini
        const rejectedIds = await getRejectedUserIdsForTask(connection, id_penugasan);
        if (rejectedIds.includes(Number(id_penerima_delegasi))) {
            await connection.rollback();
            return res.status(400).json({
                message: `${targetSub.nama} sebelumnya telah menolak penugasan ini dan tidak dapat dipilih kembali.`
            });
        }

        // Kasus A: Delegasi Ulang langsung pada baris tugas yang sebelumnya diberikan oleh actorId (FR-03 #90 — UPDATE ID penugasan lama, TIDAK INSERT baru)
        const isGiverRedelegatingOwnTask =
            Number(targetTask.id_pemberi) === Number(actorId) &&
            Number(targetTask.id_penerima) !== Number(actorId);

        if (isGiverRedelegatingOwnTask) {
            // Global Delegation Lock (#86): Hanya boleh delegasi ulang bila status saat ini adalah Ditolak
            if (targetTask.status !== "Ditolak") {
                await connection.rollback();
                return res.status(400).json({
                    message:
                        targetTask.status === "Ditugaskan"
                            ? "Tugas sudah didelegasikan dan masih menunggu respon bawahan. Delegasi ulang hanya dapat dilakukan jika bawahan menolak."
                            : "Tugas sudah diterima atau sedang diproses oleh bawahan sehingga tidak dapat didelegasikan kembali."
                });
            }

            const parentRecordId = targetTask.id_penugasan_asal
                ? Number(targetTask.id_penugasan_asal)
                : Number(targetTask.id_penugasan);

            await connection.execute(
                `INSERT INTO delegasi_penugasan
                    (id_penugasan, id_pemberi_delegasi, id_penerima_delegasi, alasan_delegasi, status_delegasi, waktu)
                 VALUES (?, ?, ?, ?, 'Ditugaskan', NOW())`,
                [parentRecordId, actorId, id_penerima_delegasi, alasan_delegasi]
            );

            // UPDATE record penugasan dengan id_penugasan yang SAMA (#90)
            await connection.execute(
                `UPDATE penugasan
                 SET id_penerima = ?,
                     tenggat = ?,
                     alasan_delegasi = ?,
                     status = 'Ditugaskan',
                     persen_progres = 0,
                     alasan_penolakan = NULL,
                     tgl_respons = NULL
                 WHERE id_penugasan = ?`,
                [id_penerima_delegasi, tenggat, alasan_delegasi, id_penugasan]
            );

            await connection.execute(
                `INSERT INTO riwayat_penugasan (id_penugasan, id_pengguna, status_lama, status_baru, progres, catatan, waktu_perubahan)
                 VALUES (?, ?, ?, 'Ditugaskan', 0, ?, NOW())`,
                [
                    id_penugasan,
                    actorId,
                    targetTask.status,
                    `Didelegasikan ulang oleh ${delegator.nama} (${delegator.nama_jabatan}) kepada ${targetSub.nama} (${targetSub.nama_jabatan}). Instruksi: ${alasan_delegasi}`
                ]
            );

            await connection.execute(
                `INSERT INTO audit_trail (id_pengguna, jenis_aktivitas, objek_diubah, id_objek, data_sebelum, data_sesudah, keterangan)
                 VALUES (?, 'REDELEGATE_PENUGASAN', 'PENUGASAN', ?, ?, ?, ?)`,
                [
                    actorId,
                    id_penugasan,
                    JSON.stringify({
                        id_penerima_lama: targetTask.id_penerima,
                        status_lama: targetTask.status,
                    }),
                    JSON.stringify({
                        id_penerima_delegasi,
                        alasan_delegasi,
                        tenggat,
                        status: "Ditugaskan",
                    }),
                    `Mendelegasikan ulang penugasan #${id_penugasan} ke ${targetSub.nama}`
                ]
            );

            await createNotification(connection, {
                id_penerima: id_penerima_delegasi,
                id_pengirim: actorId,
                id_penugasan: id_penugasan,
                jenis: "DELEGASI_BARU",
                judul: `Delegasi Ulang Tugas #PN-${String(id_penugasan).padStart(3, "0")} dari ${delegator.nama}`,
                pesan: `${delegator.nama} (${delegator.nama_jabatan}) mendelegasikan ulang tugas "${targetTask.deskripsi}" kepada Anda. Instruksi: ${alasan_delegasi}`,
            });

            await connection.commit();
        invalidatePenugasanCache();

            // Notifikasi email delegasi ulang (non-blocking, fail-safe)
            emailService.sendTaskAssignmentEmail({
                to: targetSub.username,
                recipientName: targetSub.nama,
                giverName: `${delegator.nama} (${delegator.nama_jabatan})`,
                deskripsi: `${targetTask.deskripsi}${alasan_delegasi ? ` — Instruksi: ${alasan_delegasi}` : ""}`,
                prioritas: targetTask.prioritas,
                tenggat,
                idPenugasan: id_penugasan,
                isDelegation: true,
            });

            return res.status(200).json({
                message: `Penugasan #PN-${String(id_penugasan).padStart(3, "0")} berhasil didelegasikan ulang kepada ${targetSub.nama} (ID tetap sama).`,
                id_penugasan: id_penugasan,
                id_penugasan_baru: id_penugasan,
                is_redelegation: true
            });
        }

        // Kasus B: Pendelegasian Berjenjang dari Tugas Masuk (actorId adalah penerima tugas induk)
        // FR-01 (#85): Wajib status 'Diterima' (atau 'Dikerjakan') — TIDAK BOLEH mendelegasikan tugas yang masih 'Ditugaskan'
        if (Number(targetTask.id_penerima) !== Number(actorId)) {
            await connection.rollback();
            return res.status(403).json({
                message: "Anda hanya dapat mendelegasikan penugasan yang ditujukan kepada Anda."
            });
        }
        if (targetTask.status !== "Diterima" && targetTask.status !== "Dikerjakan") {
            await connection.rollback();
            return res.status(400).json({
                message: "Anda harus menerima (Terima) penugasan terlebih dahulu sebelum dapat mendelegasikannya."
            });
        }

        // Cek apakah tugas induk ini memiliki sub-tugas anak yang sebelumnya DITOLAK (FR-03 #90)
        // Jika ada, UPDATE record anak yang ditolak tersebut (pertahankan ID lama, jangan INSERT baru!)
        const [[rejectedChild]] = await connection.execute(
            `SELECT * FROM penugasan
             WHERE id_penugasan_asal = ? AND status = 'Ditolak'
             ORDER BY id_penugasan DESC LIMIT 1`,
            [id_penugasan]
        );

        await connection.execute(
            `INSERT INTO delegasi_penugasan
                (id_penugasan, id_pemberi_delegasi, id_penerima_delegasi, alasan_delegasi, status_delegasi, waktu)
             VALUES (?, ?, ?, ?, 'Ditugaskan', NOW())`,
            [id_penugasan, actorId, id_penerima_delegasi, alasan_delegasi]
        );

        let childId;
        let isRedelegation = false;
        const inheritedProgress = Math.max(0, Math.min(100, Number(targetTask.persen_progres || 0)));

        if (rejectedChild) {
            childId = Number(rejectedChild.id_penugasan);
            isRedelegation = true;

            await connection.execute(
                `UPDATE penugasan
                 SET id_penerima = ?,
                     tenggat = ?,
                     alasan_delegasi = ?,
                     status = 'Ditugaskan',
                     persen_progres = ?,
                     alasan_penolakan = NULL,
                     tgl_respons = NULL
                 WHERE id_penugasan = ?`,
                [id_penerima_delegasi, tenggat, alasan_delegasi, inheritedProgress, childId]
            );

            await connection.execute(
                `INSERT INTO riwayat_penugasan (id_penugasan, id_pengguna, status_lama, status_baru, progres, catatan, waktu_perubahan)
                 VALUES (?, ?, 'Ditolak', 'Ditugaskan', ?, ?, NOW())`,
                [
                    childId,
                    actorId,
                    inheritedProgress,
                    `Didelegasikan ulang oleh ${delegator.nama} (${delegator.nama_jabatan}) kepada ${targetSub.nama} (${targetSub.nama_jabatan}). Instruksi: ${alasan_delegasi}`
                ]
            );
        } else {
            const [childRes] = await connection.execute(
                `INSERT INTO penugasan
                    (id_pemberi, id_penerima, id_penugasan_asal, id_kepanitiaan, deskripsi, prioritas, tenggat, status, persen_progres, alasan_delegasi, tgl_penugasan)
                 VALUES (?, ?, ?, ?, ?, ?, ?, 'Ditugaskan', ?, ?, CURRENT_DATE)`,
                [
                    actorId,
                    id_penerima_delegasi,
                    id_penugasan,
                    targetTask.id_kepanitiaan,
                    targetTask.deskripsi,
                    targetTask.prioritas,
                    tenggat,
                    inheritedProgress,
                    alasan_delegasi
                ]
            );
            childId = childRes.insertId;

            await connection.execute(
                `INSERT INTO riwayat_penugasan (id_penugasan, id_pengguna, status_lama, status_baru, progres, catatan, waktu_perubahan)
                 VALUES (?, ?, NULL, 'Ditugaskan', ?, ?, NOW())`,
                [
                    childId,
                    actorId,
                    inheritedProgress,
                    `Didelegasikan oleh ${delegator.nama} (${delegator.nama_jabatan}) kepada ${targetSub.nama} (${targetSub.nama_jabatan}) [Level ${hierarchyCheck.giverDef.level} → Level ${hierarchyCheck.receiverDef.level}]. Instruksi: ${alasan_delegasi}`
                ]
            );
        }

        await connection.execute(
            `INSERT INTO audit_trail (id_pengguna, jenis_aktivitas, objek_diubah, id_objek, data_sesudah, keterangan)
             VALUES (?, ?, 'PENUGASAN', ?, ?, ?)`,
            [
                actorId,
                isRedelegation ? "REDELEGATE_PENUGASAN" : "DELEGATE_PENUGASAN",
                childId,
                JSON.stringify({ id_penugasan_induk: id_penugasan, id_penugasan_baru: childId, id_penerima_delegasi, alasan_delegasi, tenggat }),
                `${isRedelegation ? "Mendelegasikan ulang" : "Mendelegasikan"} penugasan #${id_penugasan} ke ${targetSub.nama}`
            ]
        );

        await createNotification(connection, {
            id_penerima: id_penerima_delegasi,
            id_pengirim: actorId,
            id_penugasan: childId,
            jenis: "DELEGASI_BARU",
            judul: `Delegasi Tugas #PN-${String(childId).padStart(3, "0")} dari ${delegator.nama}`,
            pesan: `${delegator.nama} (${delegator.nama_jabatan}) mendelegasikan tugas "${targetTask.deskripsi}" kepada Anda. Instruksi: ${alasan_delegasi}`,
        });

        await connection.commit();
        invalidatePenugasanCache();
        // Notifikasi email delegasi masuk (non-blocking, fail-safe)
        emailService.sendTaskAssignmentEmail({
            to: targetSub.username,
            recipientName: targetSub.nama,
            giverName: `${delegator.nama} (${delegator.nama_jabatan})`,
            deskripsi: `${targetTask.deskripsi}${alasan_delegasi ? ` — Instruksi: ${alasan_delegasi}` : ""}`,
            prioritas: targetTask.prioritas,
            tenggat,
            idPenugasan: childId,
            isDelegation: true
        });

        return res.status(isRedelegation ? 200 : 201).json({
            message: isRedelegation
                ? `Penugasan #PN-${String(childId).padStart(3, "0")} berhasil didelegasikan ulang kepada ${targetSub.nama} (ID tetap sama).`
                : `Penugasan berhasil didelegasikan kepada ${targetSub.nama}.`,
            id_penugasan: childId,
            id_penugasan_baru: childId,
            is_redelegation: isRedelegation
        });
    } catch (error) {
        await connection.rollback();
        console.error("Gagal mendelegasikan penugasan:", error);
        return res.status(500).json({ message: "Gagal mendelegasikan penugasan." });
    } finally {
        connection.release();
    }
}

/**
 * UC-06: POST /api/penugasan/:id/respons (Terima / Tolak Penugasan)
 * Ketika tugas ditolak:
 * - Wajib menyertakan alasan_penolakan
 * - Mengirim notifikasi beserta alasan_penolakan ke pemberi tugas/delegasi langsung (1 level di atasnya):
 *   Staff -> Kasi, Kasi -> Kepala Kantor, Kepala Kantor -> Dekan/Wadek
 * - Memperbarui status_delegasi dan riwayat pada tugas induk agar dapat didelegasikan ulang
 */
async function respondPenugasan(req, res) {
    const id_penugasan = Number(req.params.id);
    const id_penerima = Number(req.user?.id_pengguna || req.headers["x-user-id"]);
    const keputusan = req.body.keputusan; // 'Terima' atau 'Tolak'
    const alasan_penolakan = (req.body.alasan_penolakan || "").trim();

    if (!["Terima", "Tolak"].includes(keputusan)) {
        return res.status(400).json({ message: "Keputusan harus berupa 'Terima' atau 'Tolak'." });
    }
    if (keputusan === "Tolak" && !alasan_penolakan) {
        return res.status(400).json({ message: "Alasan penolakan wajib diisi jika menolak penugasan." });
    }

    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        const [[task]] = await connection.execute(
            "SELECT * FROM penugasan WHERE id_penugasan = ? LIMIT 1",
            [id_penugasan]
        );
        if (!task) {
            await connection.rollback();
            return res.status(404).json({ message: "Penugasan tidak ditemukan." });
        }
        if (task.status !== "Ditugaskan") {
            await connection.rollback();
            return res.status(400).json({ message: "Hanya penugasan berstatus 'Ditugaskan' yang dapat direspons." });
        }

        const actorId = id_penerima || task.id_penerima;
        const responder = await getUserInfo(connection, actorId);
        const responderLabel = responder
            ? `${responder.nama} (${responder.nama_jabatan})`
            : "Penerima Tugas";
        const statusBaru = keputusan === "Terima" ? "Diterima" : "Ditolak";

        // Tentukan pemberi tugas/delegasi langsung (tepat 1 level di atas responder)
        let directSupervisorId = Number(task.id_pemberi);
        if (task.id_penugasan_asal) {
            const [[delRow]] = await connection.execute(
                `SELECT id_delegasi, id_pemberi_delegasi
                 FROM delegasi_penugasan
                 WHERE id_penugasan = ? AND id_penerima_delegasi = ?
                 ORDER BY id_delegasi DESC LIMIT 1`,
                [task.id_penugasan_asal, actorId]
            );
            if (delRow && delRow.id_pemberi_delegasi) {
                directSupervisorId = Number(delRow.id_pemberi_delegasi);
            }
        }
        const directSupervisor = await getUserInfo(connection, directSupervisorId);

        await connection.execute(
            `UPDATE penugasan
             SET status = ?,
                 alasan_penolakan = ?,
                 tgl_respons = NOW()
             WHERE id_penugasan = ?`,
            [statusBaru, keputusan === "Tolak" ? alasan_penolakan : null, id_penugasan]
        );

        await connection.execute(
            `INSERT INTO respons_penugasan (id_penugasan, id_penerima, keputusan, alasan_penolakan, tgl_respons)
             VALUES (?, ?, ?, ?, NOW())`,
            [id_penugasan, actorId, keputusan, keputusan === "Tolak" ? alasan_penolakan : null]
        );

        await connection.execute(
            `INSERT INTO riwayat_penugasan (id_penugasan, id_pengguna, status_lama, status_baru, progres, catatan, waktu_perubahan)
             VALUES (?, ?, ?, ?, ?, ?, NOW())`,
            [
                id_penugasan,
                actorId,
                task.status,
                statusBaru,
                task.persen_progres,
                keputusan === "Terima"
                    ? `Penugasan diterima oleh ${responderLabel}.`
                    : `Penugasan ditolak oleh ${responderLabel}. Alasan Penolakan: ${alasan_penolakan}`
            ]
        );

        // Jika tugas ini merupakan hasil delegasi dari tugas induk (id_penugasan_asal),
        // perbarui delegasi_penugasan & riwayat pada tugas induk agar atasan langsung (misal Kasi/Kepala Kantor) melihat status & alasan penolakannya di Penugasan Masuk
        if (task.id_penugasan_asal) {
            await connection.execute(
                `UPDATE delegasi_penugasan
                 SET status_delegasi = ?
                 WHERE id_penugasan = ? AND id_penerima_delegasi = ?`,
                [statusBaru, task.id_penugasan_asal, actorId]
            );

            const [[parentTask]] = await connection.execute(
                "SELECT * FROM penugasan WHERE id_penugasan = ? LIMIT 1",
                [task.id_penugasan_asal]
            );

            if (parentTask) {
                if (keputusan === "Tolak") {
                    await connection.execute(
                        `INSERT INTO respons_penugasan (id_penugasan, id_penerima, keputusan, alasan_penolakan, tgl_respons)
                         VALUES (?, ?, 'Tolak', ?, NOW())`,
                        [task.id_penugasan_asal, actorId, alasan_penolakan]
                    );
                }

                await connection.execute(
                    `INSERT INTO riwayat_penugasan (id_penugasan, id_pengguna, status_lama, status_baru, progres, catatan, waktu_perubahan)
                     VALUES (?, ?, ?, ?, ?, ?, NOW())`,
                    [
                        task.id_penugasan_asal,
                        actorId,
                        parentTask.status,
                        parentTask.status,
                        parentTask.persen_progres,
                        keputusan === "Terima"
                            ? `Delegasi diterima oleh ${responderLabel}.`
                            : `Delegasi DITOLAK oleh ${responderLabel}. Alasan Penolakan: ${alasan_penolakan}. Tugas siap didelegasikan ulang.`
                    ]
                );
            }
        }

        await connection.execute(
            `INSERT INTO audit_trail (id_pengguna, jenis_aktivitas, objek_diubah, id_objek, data_sebelum, data_sesudah, keterangan)
             VALUES (?, 'RESPOND_PENUGASAN', 'PENUGASAN', ?, ?, ?, ?)`,
            [
                actorId,
                id_penugasan,
                JSON.stringify({ status: task.status }),
                JSON.stringify({
                    status: statusBaru,
                    keputusan,
                    alasan_penolakan: keputusan === "Tolak" ? alasan_penolakan : null,
                    id_pemberi_langsung: directSupervisorId,
                }),
                keputusan === "Tolak"
                    ? `Menolak penugasan #${id_penugasan}. Alasan: ${alasan_penolakan}`
                    : `Menerima penugasan #${id_penugasan}`
            ]
        );

        // Kirim Notifikasi 1-Level Up ke Pemberi Tugas / Pendelegasi Langsung
        let notificationId = null;
        if (keputusan === "Tolak") {
            notificationId = await createNotification(connection, {
                id_penerima: directSupervisorId,
                id_pengirim: actorId,
                id_penugasan: task.id_penugasan_asal || id_penugasan,
                jenis: "PENOLAKAN_TUGAS",
                judul: `Penugasan #PN-${String(id_penugasan).padStart(3, "0")} Ditolak oleh ${responder ? responder.nama : "Bawahan"}`,
                pesan: `${responderLabel} menolak tugas "${task.deskripsi}". Alasan Penolakan: "${alasan_penolakan}". Silakan lakukan delegasi ulang ke bawahan lain.`,
                alasan_penolakan,
            });
        } else {
            notificationId = await createNotification(connection, {
                id_penerima: directSupervisorId,
                id_pengirim: actorId,
                id_penugasan: task.id_penugasan_asal || id_penugasan,
                jenis: "PENERIMAAN_TUGAS",
                judul: `Penugasan #PN-${String(id_penugasan).padStart(3, "0")} Diterima oleh ${responder ? responder.nama : "Bawahan"}`,
                pesan: `${responderLabel} telah menerima penugasan "${task.deskripsi}" dan siap melaksanakan pekerjaan.`,
            });
        }

        await connection.commit();
        invalidatePenugasanCache();

        // Notifikasi email respons (Terima/Tolak) ke pemberi tugas (non-blocking, fail-safe)
        (async () => {
            const [[giver]] = await db.execute("SELECT nama, username FROM pengguna WHERE id_pengguna = ? LIMIT 1", [task.id_pemberi]);
            const [[recipient]] = await db.execute("SELECT nama FROM pengguna WHERE id_pengguna = ? LIMIT 1", [actorId]);
            if (giver) {
                emailService.sendTaskResponseEmail({
                    to: giver.username,
                    giverName: giver.nama,
                    recipientName: recipient?.nama || "Penerima Tugas",
                    deskripsi: task.deskripsi,
                    keputusan,
                    alasanPenolakan: alasan_penolakan,
                    idPenugasan: id_penugasan
                });
            }
        })().catch(() => {});

        return res.json({
            message:
                keputusan === "Terima"
                    ? "Penugasan berhasil diterima."
                    : `Penugasan telah ditolak dan notifikasi beserta alasan penolakan telah dikirim kepada ${
                          directSupervisor ? `${directSupervisor.nama} (${directSupervisor.nama_jabatan})` : "atasan langsung"
                      }.`,
            status: statusBaru,
            alasan_penolakan: keputusan === "Tolak" ? alasan_penolakan : null,
            notifikasi: {
                id_notifikasi: notificationId,
                id_penerima: directSupervisorId,
                nama_penerima: directSupervisor ? directSupervisor.nama : null,
                jabatan_penerima: directSupervisor ? directSupervisor.nama_jabatan : null,
                alasan_penolakan: keputusan === "Tolak" ? alasan_penolakan : null,
            },
        });
    } catch (error) {
        await connection.rollback();
        console.error("Gagal menyimpan respons penugasan:", error);
        return res.status(500).json({ message: "Gagal menyimpan respons penugasan." });
    } finally {
        connection.release();
    }
}

const PROGRESS_PROOF_ALLOWED_MIME = new Map([
    ["application/pdf", ".pdf"],
    ["image/jpeg", ".jpg"],
    ["image/jpg", ".jpg"],
    ["image/png", ".png"],
    ["image/webp", ".webp"],
    ["application/msword", ".doc"],
    ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".docx"],
]);

async function saveProgressProofFile(buktiPayload, idPenugasan) {
    if (!buktiPayload?.berkasDataBase64 || !buktiPayload?.jenisBerkas) return null;
    const mime = String(buktiPayload.jenisBerkas).toLowerCase().trim();
    const ext = PROGRESS_PROOF_ALLOWED_MIME.get(mime);
    if (!ext) {
        const err = new Error("Format bukti progres harus berupa PDF, DOC, DOCX, JPG, PNG, atau WEBP.");
        err.statusCode = 400;
        throw err;
    }
    const rawBase64 = String(buktiPayload.berkasDataBase64).replace(/^data:[^;]+;base64,/i, "").replace(/\s+/g, "");
    const buffer = Buffer.from(rawBase64, "base64");
    if (!buffer.length || buffer.length > 5 * 1024 * 1024) {
        const err = new Error("Ukuran bukti progres maksimal 5 MB.");
        err.statusCode = 400;
        throw err;
    }
    const originalName = String(buktiPayload.berkasNama || `bukti-progres-${idPenugasan}${ext}`)
        .replace(/[\r\n"]/g, "_")
        .slice(0, 200);
    const safeBase = path
        .basename(originalName, path.extname(originalName))
        .replace(/[^a-zA-Z0-9_-]/g, "_")
        .slice(0, 40) || `progres-${idPenugasan}`;
    const filename = `${Date.now()}-${idPenugasan}-${safeBase}${ext}`;
    const dir = path.join(__dirname, "..", "uploads", "progres");
    await fsPromises.mkdir(dir, { recursive: true });
    const diskPath = path.join(dir, filename);
    await fsPromises.writeFile(diskPath, buffer);
    return {
        buktiUrl: `/uploads/progres/${filename}`,
        buktiNama: originalName,
        diskPath,
        buffer,
    };
}

/**
 * UC-08: PUT /api/penugasan/:id/progres (Memperbarui Status & Progres Pekerjaan + Auto Progress Roll-up ke Atasan)
 */
async function updateProgresPenugasan(req, res) {
    const id_penugasan = Number(req.params.id);
    const id_pengguna = Number(req.user?.id_pengguna || req.headers["x-user-id"]);
    let persen_progres = Number(req.body.persen_progres ?? req.body.progress_percentage);
    const catatan_progres = (req.body.catatan_progres ?? req.body.notes ?? "").trim();
    let status = req.body.status || (persen_progres === 100 ? "Selesai" : "Dikerjakan");

    if (Number.isNaN(persen_progres) || persen_progres < 0 || persen_progres > 100) {
        return res.status(400).json({ message: "Persentase progres harus berupa angka antara 0 hingga 100." });
    }
    if (!["Dikerjakan", "Selesai"].includes(status)) {
        return res.status(400).json({ message: "Status progres harus bernilai 'Dikerjakan' atau 'Selesai'." });
    }
    if (status === "Selesai" || persen_progres === 100) {
        persen_progres = 100;
        status = "Selesai";
    }

    const buktiPayload = req.body.berkasDataBase64 && req.body.jenisBerkas
        ? {
            berkasDataBase64: req.body.berkasDataBase64,
            jenisBerkas: req.body.jenisBerkas,
            berkasNama: req.body.berkasNama || `bukti-penugasan-${id_penugasan}`,
            keteranganEviden: req.body.keteranganEviden || catatan_progres,
        }
        : null;

    const connection = await db.getConnection();
    let syncedEvidencePath = null;
    let savedProofFile = null;
    try {
        await connection.beginTransaction();

        const [[task]] = await connection.execute(
            "SELECT * FROM penugasan WHERE id_penugasan = ? LIMIT 1 FOR UPDATE",
            [id_penugasan]
        );
        if (!task) {
            await connection.rollback();
            return res.status(404).json({ message: "Penugasan tidak ditemukan." });
        }
        if (id_pengguna && Number(task.id_penerima) !== Number(id_pengguna)) {
            await connection.rollback();
            return res.status(403).json({
                message: "Anda bukan pelaksana aktif penugasan ini (tugas mungkin telah dialihkan ke pelaksana lain)."
            });
        }
        if (!["Ditugaskan", "Diterima", "Dikerjakan"].includes(task.status)) {
            await connection.rollback();
            return res.status(400).json({
                message: "Hanya penugasan aktif yang dapat diperbarui progresnya."
            });
        }

        // Guard #15: Progres tidak boleh mundur dari persentase yang sudah tersimpan
        const currentProgres = Number(task.persen_progres || 0);
        if (persen_progres < currentProgres) {
            await connection.rollback();
            return res.status(400).json({
                message: `Progres tidak dapat diturunkan dari ${currentProgres}% menjadi ${persen_progres}%.`
            });
        }

        // Guard #16: Jika tugas sudah didelegasikan ke bawahan dan delegasi masih aktif (menunggu/diterima/dikerjakan/selesai),
        // atasan tidak perlu & tidak boleh mengisi progres manual karena progres otomatis tersinkronisasi dari bawahan.
        const [[activeChildDelegation]] = await connection.execute(
            `SELECT id_penugasan, status
             FROM penugasan
             WHERE id_penugasan_asal = ?
               AND status NOT IN ('Ditolak', 'Dibatalkan')
             LIMIT 1`,
            [id_penugasan]
        );
        if (activeChildDelegation) {
            await connection.rollback();
            return res.status(400).json({
                message: "Tugas ini sudah didelegasikan ke bawahan. Progres akan tersinkronisasi otomatis saat bawahan memperbarui progresnya."
            });
        }

        const actorId = id_pengguna || task.id_penerima;
        const actor = await getUserInfo(connection, actorId);
        const actorLabel = actor ? `${actor.nama} (${actor.nama_jabatan})` : "Pelaksana";

        if (buktiPayload) {
            savedProofFile = await saveProgressProofFile(buktiPayload, id_penugasan);
        }

        if (status === "Selesai") {
            await connection.execute(
                `UPDATE penugasan
                 SET persen_progres = 100,
                     catatan_progres = ?,
                     status = 'Selesai',
                     tgl_selesai = CURRENT_DATE
                 WHERE id_penugasan = ?`,
                [catatan_progres, id_penugasan]
            );
        } else {
            await connection.execute(
                `UPDATE penugasan
                 SET persen_progres = ?,
                     catatan_progres = ?,
                     status = 'Dikerjakan'
                 WHERE id_penugasan = ?`,
                [persen_progres, catatan_progres, id_penugasan]
            );
        }

        await connection.execute(
            `INSERT INTO riwayat_penugasan (id_penugasan, id_pengguna, status_lama, status_baru, progres, catatan, bukti_url, bukti_nama, bukti_data, waktu_perubahan)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
            [
                id_penugasan,
                actorId,
                task.status,
                status,
                persen_progres,
                catatan_progres || `Pembaruan progres oleh ${actorLabel} ke ${persen_progres}% (${status})`,
                savedProofFile?.buktiUrl || null,
                savedProofFile?.buktiNama || null,
                savedProofFile?.buffer || null,
            ]
        );

        await connection.execute(
            `INSERT INTO audit_trail (id_pengguna, jenis_aktivitas, objek_diubah, id_objek, data_sebelum, data_sesudah, keterangan)
             VALUES (?, 'UPDATE_PROGRES_PENUGASAN', 'PENUGASAN', ?, ?, ?, ?)`,
            [
                actorId,
                id_penugasan,
                JSON.stringify({ status: task.status, persen_progres: task.persen_progres }),
                JSON.stringify({
                    status,
                    persen_progres,
                    catatan_progres,
                    bukti_nama: savedProofFile?.buktiNama || null,
                }),
                `Memperbarui progres penugasan #${id_penugasan} menjadi ${persen_progres}% (${status})`
            ]
        );

        let logbookSync = null;
        if (persen_progres > 0) {
            const rawMime = String(buktiPayload?.jenisBerkas || "").toLowerCase().trim();
            const normalizedLogbookMime = rawMime === "image/jpg" ? "image/jpeg" : rawMime;
            const logbookBukti =
                buktiPayload &&
                ["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(normalizedLogbookMime)
                    ? { ...buktiPayload, jenisBerkas: normalizedLogbookMime }
                    : null;
            logbookSync = await logbookModel.syncCompletedAssignmentToLogbook(connection, {
                idPenugasan: id_penugasan,
                idPengguna: actorId,
                catatanProgres: catatan_progres,
                bukti: logbookBukti,
                persenProgres: persen_progres,
            });
            syncedEvidencePath = logbookSync?.savedImagePath || null;
        }

        // Kirim notifikasi update progres ke atasan langsung (id_pemberi)
        await createNotification(connection, {
            id_penerima: task.id_pemberi,
            id_pengirim: actorId,
            id_penugasan: task.id_penugasan_asal || id_penugasan,
            jenis: status === "Selesai" ? "TUGAS_SELESAI" : "PROGRES_DIPERBARUI",
            judul: `Progres Tugas #PN-${String(id_penugasan).padStart(3, "0")} Diperbarui ke ${persen_progres}% (${status})`,
            pesan: `${actorLabel} memperbarui progres tugas "${task.deskripsi}" menjadi ${persen_progres}% (${status}).${
                catatan_progres ? ` Catatan: ${catatan_progres}` : ""
            }`,
        });

        // Sinkronisasi Progres Otomatis Berjenjang ke Tugas Induk Atasan (Kasi -> Kepala Kantor -> Dekan/Wadek)
        const updatedChildTask = {
            ...task,
            status,
            persen_progres,
            catatan_progres,
        };
        const rolledUpParents = await rollUpParentProgress(
            connection,
            updatedChildTask,
            actor,
            catatan_progres
        );

        await connection.commit();
        invalidatePenugasanCache();

        // Notifikasi email update progres / selesai ke pemberi tugas (non-blocking, fail-safe)
        (async () => {
            const [[giver]] = await db.execute("SELECT nama, username FROM pengguna WHERE id_pengguna = ? LIMIT 1", [task.id_pemberi]);
            const [[recipient]] = await db.execute("SELECT nama FROM pengguna WHERE id_pengguna = ? LIMIT 1", [actorId]);
            if (!giver) return;
            if (status === "Selesai") {
                await emailService.sendTaskCompletedEmail({
                    to: giver.username,
                    giverName: giver.nama,
                    recipientName: recipient?.nama || "Penerima Tugas",
                    deskripsi: task.deskripsi,
                    idPenugasan: id_penugasan
                });
            } else {
                await emailService.sendTaskProgressEmail({
                    to: giver.username,
                    giverName: giver.nama,
                    recipientName: recipient?.nama || "Penerima Tugas",
                    deskripsi: task.deskripsi,
                    persenProgres: persen_progres,
                    catatan: catatan_progres,
                    idPenugasan: id_penugasan,
                });
            }
        })().catch(() => {});

        return res.json({
            message: status === "Selesai" && logbookSync?.synced
                ? "Penugasan selesai (100%), disinkronkan ke atasan, dan otomatis tercatat ke Logbook Kegiatan hari ini."
                : "Status dan progres pekerjaan berhasil diperbarui serta disinkronkan ke atasan.",
            status,
            persen_progres,
            syncedLogbookId: logbookSync?.idLogbook || null,
            rolled_up_parents: rolledUpParents,
        });
    } catch (error) {
        await connection.rollback();
        if (syncedEvidencePath) await fsPromises.unlink(syncedEvidencePath).catch(() => {});
        if (savedProofFile?.diskPath) await fsPromises.unlink(savedProofFile.diskPath).catch(() => {});
        console.error("Gagal memperbarui progres penugasan:", error);
        return res.status(error.statusCode || 500).json({ message: error.message || "Gagal memperbarui progres penugasan." });
    } finally {
        connection.release();
    }
}

// UC-09: GET /api/riwayat-penugasan (Daftar Riwayat Penugasan sesuai RBAC)
async function listRiwayatPenugasan(req, res) {
    const userId = Number(req.user?.id_pengguna || req.headers["x-user-id"] || req.query.userId);
    const connection = await db.getConnection();
    try {
        const user = await getUserInfo(connection, userId);

        const [rows] = await connection.execute(
            `SELECT pg.*,
                    pemberi.nama AS nama_pemberi,
                    jpemberi.nama_jabatan AS jabatan_pemberi,
                    penerima.nama AS nama_penerima,
                    jpenerima.nama_jabatan AS jabatan_penerima,
                    penerima.id_atasan AS id_atasan_penerima,
                    (SELECT COUNT(*) FROM delegasi_penugasan dp WHERE dp.id_penugasan = pg.id_penugasan) AS jumlah_delegasi,
                    (SELECT MAX(rp.waktu_perubahan) FROM riwayat_penugasan rp WHERE rp.id_penugasan = pg.id_penugasan) AS waktu_perubahan_terakhir
             FROM penugasan pg
             INNER JOIN pengguna pemberi ON pemberi.id_pengguna = pg.id_pemberi
             INNER JOIN jabatan jpemberi ON jpemberi.id_jabatan = pemberi.id_jabatan
             INNER JOIN pengguna penerima ON penerima.id_pengguna = pg.id_penerima
             INNER JOIN jabatan jpenerima ON jpenerima.id_jabatan = penerima.id_jabatan
             ORDER BY COALESCE(waktu_perubahan_terakhir, pg.tgl_penugasan) DESC, pg.id_penugasan DESC`
        );

        let filtered = attachActiveExecutorInfo(rows);
        if (user) {
            const userLevel = getHierarchyLevel(user);
            if (userLevel === 1 || user.nama_role === "Superadmin") {
                filtered = filtered; // Level 1 (Dekan) dan Superadmin: seluruh riwayat fakultas
            } else if ([2, 3, 4].includes(userLevel)) {
                // Level 2 (Wakil Dekan I/II), Level 3 (Kepala Kantor), Level 4 (Kasi): tugas yang dibuat, diterima, atau milik bawahannya
                filtered = filtered.filter(
                    (r) =>
                        Number(r.id_pemberi) === Number(user.id_pengguna) ||
                        Number(r.id_penerima) === Number(user.id_pengguna) ||
                        Number(r.id_atasan_penerima) === Number(user.id_pengguna)
                );
            } else {
                // Level 5 (Staff / Tendik): riwayat penugasan yang ditujukan kepadanya, TANPA status 'Dibatalkan' (FR-07 #84)
                filtered = filtered.filter(
                    (r) =>
                        Number(r.id_penerima) === Number(user.id_pengguna) &&
                        r.status !== "Dibatalkan"
                );
            }
        }

        // FR-05 (#48): Dukung filter query parameter opsional ?status=
        const statusFilter = (req.query.status || "").trim();
        if (statusFilter && statusFilter.toLowerCase() !== "semua") {
            const targetLower = statusFilter.toLowerCase();
            filtered = filtered.filter((r) => (r.status || "").toLowerCase() === targetLower);
        }

        return res.json({ data: filtered });
    } catch (error) {
        console.error("Gagal mengambil daftar riwayat penugasan:", error);
        return res.status(500).json({ message: "Gagal mengambil daftar riwayat penugasan." });
    } finally {
        connection.release();
    }
}

// UC-09 & FR-05 (#88): GET /api/riwayat-penugasan/:id & GET /api/penugasan/:id/timeline
// Mengembalikan seluruh lini masa kronologis dari root pemberi tugas hingga pelaksana terakhir
async function getDetailRiwayatPenugasan(req, res) {
    const id_penugasan = Number(req.params.id);
    const connection = await db.getConnection();
    try {
        const [[task]] = await connection.execute(
            `SELECT pg.*,
                    pemberi.nama AS nama_pemberi,
                    jpemberi.nama_jabatan AS jabatan_pemberi,
                    penerima.nama AS nama_penerima,
                    jpenerima.nama_jabatan AS jabatan_penerima
             FROM penugasan pg
             INNER JOIN pengguna pemberi ON pemberi.id_pengguna = pg.id_pemberi
             INNER JOIN jabatan jpemberi ON jpemberi.id_jabatan = pemberi.id_jabatan
             INNER JOIN pengguna penerima ON penerima.id_pengguna = pg.id_penerima
             INNER JOIN jabatan jpenerima ON jpenerima.id_jabatan = penerima.id_jabatan
             WHERE pg.id_penugasan = ? LIMIT 1`,
            [id_penugasan]
        );
        if (!task) {
            return res.status(404).json({ message: "Penugasan tidak ditemukan." });
        }

        // Kumpulkan seluruh ID dalam rantai delegasi (dari root Dekan/Wadek hingga pelaksana terakhir Staff/Tendik)
        const { chainIds } = await getChainTaskIds(connection, id_penugasan);
        const placeholders = chainIds.map(() => "?").join(", ");

        // Proteksi IDOR: hanya Superadmin, Dekan (Level 1), atau pihak yang terlibat dalam rantai delegasi yang berhak melihat detail/timeline
        const requesterId = Number(req.user?.id_pengguna || req.headers["x-user-id"] || req.query.userId);
        const requester = requesterId ? await getUserInfo(connection, requesterId) : null;
        if (!requester) {
            return res.status(401).json({ message: "Sesi pengguna tidak valid." });
        }
        const requesterLevel = getHierarchyLevel(requester);
        let canViewChain = requesterLevel === 1 || requester.nama_role === "Superadmin";
        if (!canViewChain) {
            const [chainAuthRows] = await connection.execute(
                `SELECT id_pemberi, id_penerima FROM penugasan WHERE id_penugasan IN (${placeholders})`,
                chainIds
            );
            canViewChain = chainAuthRows.some(
                (r) =>
                    Number(r.id_pemberi) === Number(requester.id_pengguna) ||
                    Number(r.id_penerima) === Number(requester.id_pengguna)
            );
        }
        if (!canViewChain) {
            return res.status(403).json({
                message: "Anda tidak memiliki izin untuk melihat detail atau lini masa penugasan ini."
            });
        }

        // Ambil seluruh riwayat kronologis lintas level delegasi (FR-05 #88)
        const [riwayat] = await connection.execute(
            `SELECT rp.*, u.nama AS nama_pengguna, j.nama_jabatan,
                    pg.id_penerima AS id_target_penugasan,
                    ptarget.nama AS nama_target,
                    jtarget.nama_jabatan AS jabatan_target
             FROM riwayat_penugasan rp
             INNER JOIN pengguna u ON u.id_pengguna = rp.id_pengguna
             INNER JOIN jabatan j ON j.id_jabatan = u.id_jabatan
             INNER JOIN penugasan pg ON pg.id_penugasan = rp.id_penugasan
             INNER JOIN pengguna ptarget ON ptarget.id_pengguna = pg.id_penerima
             INNER JOIN jabatan jtarget ON jtarget.id_jabatan = ptarget.id_jabatan
             WHERE rp.id_penugasan IN (${placeholders})
             ORDER BY rp.waktu_perubahan ASC, rp.id_riwayat ASC`,
            chainIds
        );

        // Ambil seluruh rantai delegasi lintas level (DELEGASI_PENUGASAN)
        const [delegasi] = await connection.execute(
            `SELECT dp.*,
                    pemberi.nama AS nama_pemberi_delegasi,
                    jpemberi.nama_jabatan AS jabatan_pemberi_delegasi,
                    penerima.nama AS nama_penerima_delegasi,
                    jpenerima.nama_jabatan AS jabatan_penerima_delegasi
             FROM delegasi_penugasan dp
             INNER JOIN pengguna pemberi ON pemberi.id_pengguna = dp.id_pemberi_delegasi
             INNER JOIN jabatan jpemberi ON jpemberi.id_jabatan = pemberi.id_jabatan
             INNER JOIN pengguna penerima ON penerima.id_pengguna = dp.id_penerima_delegasi
             INNER JOIN jabatan jpenerima ON jpenerima.id_jabatan = penerima.id_jabatan
             WHERE dp.id_penugasan IN (${placeholders})
             ORDER BY dp.waktu ASC, dp.id_delegasi ASC`,
            chainIds
        );

        // Ambil seluruh respons penerimaan/penolakan lintas level (RESPONS_PENUGASAN)
        const [respons] = await connection.execute(
            `SELECT rsp.*, u.nama AS nama_penerima, j.nama_jabatan
             FROM respons_penugasan rsp
             INNER JOIN pengguna u ON u.id_pengguna = rsp.id_penerima
             INNER JOIN jabatan j ON j.id_jabatan = u.id_jabatan
             WHERE rsp.id_penugasan IN (${placeholders})
             ORDER BY rsp.tgl_respons ASC, rsp.id_respons ASC`,
            chainIds
        );

        // Tentukan pelaksana aktif paling bawah di rantai ini
        const [chainTasks] = await connection.execute(
            `SELECT pg.id_penugasan, pg.id_penerima, pg.status, pg.persen_progres, pg.catatan_progres,
                    penerima.nama AS nama_penerima, jpenerima.nama_jabatan AS jabatan_penerima
             FROM penugasan pg
             INNER JOIN pengguna penerima ON penerima.id_pengguna = pg.id_penerima
             INNER JOIN jabatan jpenerima ON jpenerima.id_jabatan = penerima.id_jabatan
             WHERE pg.id_penugasan IN (${placeholders})
               AND pg.status NOT IN ('Dibatalkan', 'Ditolak')
             ORDER BY pg.id_penugasan DESC LIMIT 1`,
            chainIds
        );
        const pelaksanaAktif = chainTasks[0] || {
            id_penugasan: task.id_penugasan,
            id_penerima: task.id_penerima,
            nama_penerima: task.nama_penerima,
            jabatan_penerima: task.jabatan_penerima,
            status: task.status,
            persen_progres: task.persen_progres,
            catatan_progres: task.catatan_progres,
        };

        // FR-04 (#42): Ekstrak daftar kronologis rincian aktivitas progress pelaksana (tanpa duplikasi auto-rollup)
        const progressUpdates = riwayat
            .filter(
                (r) =>
                    (["Dikerjakan", "Selesai"].includes(r.status_baru) || Number(r.progres || 0) > 0) &&
                    !(r.catatan || "").startsWith("Sinkronisasi progres otomatis dari")
            )
            .map((r) => ({
                id_riwayat: r.id_riwayat,
                id_penugasan: r.id_penugasan,
                progress_value: Number(r.progres || 0),
                status: r.status_baru,
                notes: r.catatan || "",
                bukti_url: r.bukti_url || null,
                bukti_nama: r.bukti_nama || null,
                actor_name: r.nama_pengguna,
                actor_jabatan: r.nama_jabatan,
                created_at: r.waktu_perubahan,
            }));

        return res.json({
            penugasan: {
                ...task,
                pelaksana_aktif_nama: pelaksanaAktif.nama_penerima,
                pelaksana_aktif_jabatan: pelaksanaAktif.jabatan_penerima,
            },
            pelaksana_aktif: pelaksanaAktif,
            chain_task_ids: chainIds,
            progress_updates: progressUpdates,
            riwayat,
            delegasi,
            respons
        });
    } catch (error) {
        console.error("Gagal mengambil detail riwayat penugasan:", error);
        return res.status(500).json({ message: "Gagal mengambil detail riwayat penugasan." });
    } finally {
        connection.release();
    }
}

// GET /api/notifikasi
async function listNotifikasi(req, res) {
    const userId = Number(req.user?.id_pengguna || req.headers["x-user-id"]);
    if (!userId) {
        return res.status(401).json({ message: "Autentikasi diperlukan." });
    }
    const connection = await db.getConnection();
    try {
        // FR-05 (Tahap 7B): Cek & buat pengingat tenggat H-1 (<= 24 jam WIB) secara deduplikasi
        await checkAndCreateDeadlineReminders(connection, userId);

        const [rows] = await connection.execute(
            `SELECT n.*,
                    pengirim.nama AS nama_pengirim,
                    pengirim.username AS username_pengirim,
                    jpengirim.nama_jabatan AS jabatan_pengirim,
                    pg.deskripsi AS deskripsi_penugasan,
                    pg.status AS status_penugasan
             FROM notifikasi n
             LEFT JOIN pengguna pengirim ON pengirim.id_pengguna = n.id_pengirim
             LEFT JOIN jabatan jpengirim ON jpengirim.id_jabatan = pengirim.id_jabatan
             LEFT JOIN penugasan pg ON pg.id_penugasan = n.id_penugasan
             WHERE n.id_penerima = ?
             ORDER BY n.waktu DESC, n.id_notifikasi DESC
             LIMIT 50`,
            [userId]
        );
        const unreadCount = rows.filter((r) => !r.sudah_dibaca).length;
        return res.json({ data: rows, unreadCount });
    } catch (error) {
        console.error("Gagal mengambil notifikasi:", error);
        return res.status(500).json({ message: "Gagal mengambil notifikasi." });
    } finally {
        connection.release();
    }
}

// PATCH /api/notifikasi/:id/baca
async function markNotifikasiRead(req, res) {
    const id_notifikasi = Number(req.params.id);
    const userId = Number(req.user?.id_pengguna || req.headers["x-user-id"]);
    if (!userId) {
        return res.status(401).json({ message: "Autentikasi diperlukan." });
    }
    const connection = await db.getConnection();
    try {
        await connection.execute(
            "UPDATE notifikasi SET sudah_dibaca = TRUE WHERE id_notifikasi = ? AND id_penerima = ?",
            [id_notifikasi, userId]
        );
        return res.json({ message: "Notifikasi ditandai sudah dibaca." });
    } catch (error) {
        console.error("Gagal memperbarui status notifikasi:", error);
        return res.status(500).json({ message: "Gagal memperbarui status notifikasi." });
    } finally {
        connection.release();
    }
}

// PATCH /api/notifikasi/baca-semua
async function markAllNotifikasiRead(req, res) {
    const userId = Number(req.user?.id_pengguna || req.headers["x-user-id"]);
    if (!userId) {
        return res.status(401).json({ message: "Autentikasi diperlukan." });
    }
    const connection = await db.getConnection();
    try {
        await connection.execute(
            "UPDATE notifikasi SET sudah_dibaca = TRUE WHERE id_penerima = ?",
            [userId]
        );
        return res.json({ message: "Seluruh notifikasi ditandai sudah dibaca." });
    } catch (error) {
        console.error("Gagal menandai semua notifikasi:", error);
        return res.status(500).json({ message: "Gagal menandai semua notifikasi." });
    } finally {
        connection.release();
    }
}

// FR-02 (#82): GET /api/penugasan/:id/attachment (Ambil / preview lampiran terautentikasi)
const MIME_BY_EXT = {
    ".pdf": "application/pdf",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".doc": "application/msword",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xls": "application/vnd.ms-excel",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

async function getPenugasanAttachment(req, res) {
    const id_penugasan = Number(req.params.id);
    const userId = Number(req.user?.id_pengguna || req.headers["x-user-id"] || req.query.userId);
    if (!id_penugasan) {
        return res.status(400).json({ message: "ID penugasan tidak valid." });
    }

    const connection = await db.getConnection();
    try {
        const user = await getUserInfo(connection, userId);
        if (!user) {
            return res.status(401).json({ message: "Sesi pengguna tidak valid." });
        }

        const [[task]] = await connection.execute(
            "SELECT * FROM penugasan WHERE id_penugasan = ? LIMIT 1",
            [id_penugasan]
        );
        if (!task) {
            return res.status(404).json({ message: "Penugasan tidak ditemukan." });
        }

        // Cek otorisasi: Superadmin, Dekan (Level 1), atau siapa pun yang terlibat dalam rantai delegasi (pemberi/penerima, termasuk Staff/Tendik & Kasi)
        const userLevel = getHierarchyLevel(user);
        let isAuthorized = userLevel === 1 || user.nama_role === "Superadmin";

        if (!isAuthorized) {
            const { chainIds } = await getChainTaskIds(connection, id_penugasan);
            const placeholders = chainIds.map(() => "?").join(", ");
            const [chainRows] = await connection.execute(
                `SELECT id_pemberi, id_penerima FROM penugasan WHERE id_penugasan IN (${placeholders})`,
                chainIds
            );
            isAuthorized = chainRows.some(
                (r) =>
                    Number(r.id_pemberi) === Number(user.id_pengguna) ||
                    Number(r.id_penerima) === Number(user.id_pengguna)
            );
        }

        if (!isAuthorized) {
            return res.status(403).json({
                message: "Anda tidak memiliki izin untuk mengakses dokumen lampiran penugasan ini."
            });
        }

        if (!task.attachment_url && !task.attachment_data) {
            return res.status(404).json({
                message: "Penugasan ini tidak memiliki dokumen lampiran."
            });
        }

        const uploadsRoot = path.resolve(__dirname, "..", "uploads");
        const relativePath = String(task.attachment_url || "").replace(/^\/+/, "");
        const resolvedPath = relativePath ? path.resolve(__dirname, "..", relativePath) : "";

        // Cegah path traversal di luar folder uploads
        if (resolvedPath && !resolvedPath.startsWith(uploadsRoot)) {
            return res.status(400).json({ message: "Path dokumen lampiran tidak valid." });
        }

        const ext = path.extname(task.attachment_name || resolvedPath || "").toLowerCase();
        const contentType = MIME_BY_EXT[ext] || "application/octet-stream";
        const safeFilename = (task.attachment_name || path.basename(resolvedPath || "lampiran"))
            .replace(/[\r\n"]/g, "_");

        if (resolvedPath && fs.existsSync(resolvedPath)) {
            res.setHeader("Content-Type", contentType);
            res.setHeader("Content-Disposition", `inline; filename="${safeFilename}"`);
            return res.sendFile(resolvedPath);
        }

        if (task.attachment_data) {
            const buf = Buffer.isBuffer(task.attachment_data) ? task.attachment_data : Buffer.from(task.attachment_data);
            if (resolvedPath) {
                fsPromises.mkdir(path.dirname(resolvedPath), { recursive: true })
                    .then(() => fsPromises.writeFile(resolvedPath, buf))
                    .catch(() => {});
            }
            res.setHeader("Content-Type", contentType);
            res.setHeader("Content-Disposition", `inline; filename="${safeFilename}"`);
            return res.send(buf);
        }

        return res.status(404).json({
            message: "File dokumen lampiran tidak ditemukan di server. Silakan unggah ulang melalui tombol Ubah."
        });
    } catch (error) {
        console.error("Gagal mengambil lampiran penugasan:", error);
        return res.status(500).json({ message: "Gagal mengambil dokumen lampiran penugasan." });
    } finally {
        connection.release();
    }
}

// GET /api/penugasan/riwayat/:idRiwayat/bukti (Preview / unduh bukti progres terautentikasi untuk semua lapisan)
async function getRiwayatBukti(req, res) {
    const id_riwayat = Number(req.params.idRiwayat);
    const userId = Number(req.user?.id_pengguna || req.headers["x-user-id"] || req.query.userId);
    if (!id_riwayat) {
        return res.status(400).json({ message: "ID riwayat tidak valid." });
    }

    const connection = await db.getConnection();
    try {
        const user = await getUserInfo(connection, userId);
        if (!user) {
            return res.status(401).json({ message: "Sesi pengguna tidak valid." });
        }

        const [[row]] = await connection.execute(
            `SELECT rp.id_riwayat, rp.id_penugasan, rp.bukti_url, rp.bukti_nama, rp.bukti_data, pg.id_kepanitiaan
             FROM riwayat_penugasan rp
             INNER JOIN penugasan pg ON pg.id_penugasan = rp.id_penugasan
             WHERE rp.id_riwayat = ?
             LIMIT 1`,
            [id_riwayat]
        );
        if (!row) {
            return res.status(404).json({ message: "Riwayat progres tidak ditemukan." });
        }

        const userLevel = getHierarchyLevel(user);
        let isAuthorized = userLevel === 1 || user.nama_role === "Superadmin";

        if (!isAuthorized) {
            const { chainIds } = await getChainTaskIds(connection, row.id_penugasan);
            const placeholders = chainIds.map(() => "?").join(", ");
            const [chainRows] = await connection.execute(
                `SELECT id_pemberi, id_penerima FROM penugasan WHERE id_penugasan IN (${placeholders})`,
                chainIds
            );
            isAuthorized = chainRows.some(
                (r) =>
                    Number(r.id_pemberi) === Number(user.id_pengguna) ||
                    Number(r.id_penerima) === Number(user.id_pengguna)
            );
        }

        if (!isAuthorized && row.id_kepanitiaan) {
            const [[member]] = await connection.execute(
                `SELECT id_anggota FROM anggota_kepanitiaan
                 WHERE id_kepanitiaan = ? AND id_pengguna = ? AND status_respons <> 'ditolak'
                 LIMIT 1`,
                [row.id_kepanitiaan, user.id_pengguna]
            );
            if (member) isAuthorized = true;
        }

        if (!isAuthorized) {
            return res.status(403).json({
                message: "Anda tidak memiliki izin untuk mengakses bukti progres ini."
            });
        }

        if (!row.bukti_url && !row.bukti_data) {
            return res.status(404).json({ message: "Entri progres ini tidak memiliki lampiran bukti." });
        }

        const uploadsRoot = path.resolve(__dirname, "..", "uploads");
        const relativePath = String(row.bukti_url || "").replace(/^\/+/, "");
        const resolvedPath = relativePath ? path.resolve(__dirname, "..", relativePath) : "";
        if (resolvedPath && !resolvedPath.startsWith(uploadsRoot)) {
            return res.status(400).json({ message: "Path bukti progres tidak valid." });
        }

        const ext = path.extname(row.bukti_nama || resolvedPath || "").toLowerCase();
        const contentType = MIME_BY_EXT[ext] || "application/octet-stream";
        const safeFilename = (row.bukti_nama || path.basename(resolvedPath || "bukti-progres")).replace(/[\r\n"]/g, "_");

        if (resolvedPath && fs.existsSync(resolvedPath)) {
            res.setHeader("Content-Type", contentType);
            res.setHeader("Content-Disposition", `inline; filename="${safeFilename}"`);
            return res.sendFile(resolvedPath);
        }

        if (row.bukti_data) {
            const buf = Buffer.isBuffer(row.bukti_data) ? row.bukti_data : Buffer.from(row.bukti_data);
            if (resolvedPath) {
                fsPromises.mkdir(path.dirname(resolvedPath), { recursive: true })
                    .then(() => fsPromises.writeFile(resolvedPath, buf))
                    .catch(() => {});
            }
            res.setHeader("Content-Type", contentType);
            res.setHeader("Content-Disposition", `inline; filename="${safeFilename}"`);
            return res.send(buf);
        }

        return res.status(404).json({ message: "File bukti progres tidak ditemukan di server." });
    } catch (error) {
        console.error("Gagal mengambil bukti progres:", error);
        return res.status(500).json({ message: "Gagal mengambil bukti progres." });
    } finally {
        connection.release();
    }
}

module.exports = {
    listBawahan,
    listCalonPenerima,
    listPenugasan,
    createPenugasan,
    updatePenugasan,
    reassignPenugasan,
    cancelPenugasan,
    delegatePenugasan,
    respondPenugasan,
    updateProgresPenugasan,
    listRiwayatPenugasan,
    getDetailRiwayatPenugasan,
    getPenugasanAttachment,
    getRiwayatBukti,
    listNotifikasi,
    markNotifikasiRead,
    markAllNotifikasiRead,
    invalidatePenugasanCache,
};
