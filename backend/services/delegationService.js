const { getRoleDefinition } = require("../config/rbacConfig");

async function getRejectedUserIdsForTask(connection, idPenugasan) {
    const targetId = Number(idPenugasan);
    if (!targetId) return [];

    const [children] = await connection.execute(
        "SELECT id_penugasan FROM penugasan WHERE id_penugasan_asal = ?",
        [targetId]
    );
    const ids = [targetId, ...children.map((c) => Number(c.id_penugasan))];
    const placeholders = ids.map(() => "?").join(", ");

    const [rows] = await connection.execute(
        `SELECT DISTINCT id_penerima
         FROM respons_penugasan
         WHERE id_penugasan IN (${placeholders}) AND keputusan = 'Tolak'`,
        ids
    );
    return rows.map((r) => Number(r.id_penerima));
}

function evaluateDelegationState(task, actor, directChildren = []) {
    if (!task || !actor) {
        return {
            can_delegate: false,
            delegation_ui_state: "LOCKED_HIDE",
            lock_reason: "Data penugasan atau pengguna tidak valid.",
        };
    }

    const actorDef = getRoleDefinition(actor);
    if (!actorDef || !actorDef.canDelegate) {
        return {
            can_delegate: false,
            delegation_ui_state: "LOCKED_HIDE",
            lock_reason: "Role Anda tidak memiliki kewenangan delegasi.",
            has_active_delegation: false,
            can_update_progress: ["Diterima", "Dikerjakan"].includes(task.status),
        };
    }

    if (task.status === "Dibatalkan" || task.status === "Selesai") {
        return {
            can_delegate: false,
            delegation_ui_state: "LOCKED_HIDE",
            lock_reason: "Tugas sudah selesai atau dibatalkan.",
        };
    }

    const actorId = Number(actor.id_pengguna);
    const isGiver = Number(task.id_pemberi) === actorId && Number(task.id_penerima) !== actorId;
    const isReceiver = Number(task.id_penerima) === actorId;

    if (isGiver) {
        if (task.status === "Ditugaskan") {
            return {
                can_delegate: false,
                delegation_ui_state: "WAITING_RESPONSE",
                lock_reason: `Menunggu respon dari ${task.nama_penerima || "bawahan"}`,
            };
        }
        if (task.status === "Ditolak") {
            return {
                can_delegate: true,
                delegation_ui_state: "CAN_REDELEGATE",
                lock_reason: null,
            };
        }
        return {
            can_delegate: false,
            delegation_ui_state: "LOCKED_HIDE",
            lock_reason: "Tugas sudah diterima atau sedang diproses oleh bawahan sehingga tidak dapat didelegasikan kembali.",
        };
    }

    if (isReceiver) {
        if (task.status === "Ditugaskan") {
            return {
                can_delegate: false,
                delegation_ui_state: "LOCKED_HIDE",
                lock_reason: "Anda harus menerima (Terima) penugasan terlebih dahulu sebelum dapat mendelegasikannya.",
            };
        }
        if (task.status === "Ditolak") {
            return {
                can_delegate: false,
                delegation_ui_state: "LOCKED_HIDE",
                lock_reason: "Penugasan ini telah Anda tolak.",
            };
        }

        const nonCancelledChildren = (directChildren || []).filter(
            (c) => c.status !== "Dibatalkan"
        );

        if (nonCancelledChildren.length === 0) {
            return {
                can_delegate: true,
                delegation_ui_state: "CAN_DELEGATE",
                lock_reason: null,
                has_active_delegation: false,
                can_update_progress: true,
            };
        }

        const activeAcceptedChild = nonCancelledChildren.find((c) =>
            ["Diterima", "Dikerjakan", "Selesai"].includes(c.status)
        );
        if (activeAcceptedChild) {
            return {
                can_delegate: false,
                delegation_ui_state: "LOCKED_HIDE",
                lock_reason: "Tugas sudah diterima atau sedang diproses oleh bawahan sehingga tidak dapat didelegasikan kembali.",
                has_active_delegation: true,
                can_update_progress: false,
            };
        }

        const waitingChild = nonCancelledChildren.find((c) => c.status === "Ditugaskan");
        if (waitingChild) {
            return {
                can_delegate: false,
                delegation_ui_state: "WAITING_RESPONSE",
                lock_reason: `Menunggu respon dari ${waitingChild.nama_penerima || task.didelegasikan_ke_nama || "bawahan"}`,
                has_active_delegation: true,
                can_update_progress: false,
            };
        }

        const hasRejectedChild = nonCancelledChildren.some((c) => c.status === "Ditolak");
        if (hasRejectedChild) {
            return {
                can_delegate: true,
                delegation_ui_state: "CAN_REDELEGATE",
                lock_reason: null,
                has_active_delegation: false,
                can_update_progress: true,
            };
        }

        return {
            can_delegate: true,
            delegation_ui_state: "CAN_DELEGATE",
            lock_reason: null,
            has_active_delegation: false,
            can_update_progress: true,
        };
    }

    return {
        can_delegate: false,
        delegation_ui_state: "LOCKED_HIDE",
        lock_reason: "Anda tidak memiliki akses delegasi pada penugasan ini.",
    };
}

module.exports = { getRejectedUserIdsForTask, evaluateDelegationState };
