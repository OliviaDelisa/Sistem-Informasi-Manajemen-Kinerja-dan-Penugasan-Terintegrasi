/**
 * Layanan Email Reusable SIM-KP FTI UNAND (#63, #71)
 *
 * Seluruh fungsi dapat dipanggil secara non-blocking dan mengembalikan status pengiriman:
 * - Tidak pernah melempar error ke pemanggil (selalu resolve).
 * - Jika SMTP belum dikonfigurasi atau alamat tujuan bukan email valid,
 *   hanya mencatat console.warn dan mengembalikan { sent: false, reason }.
 *
 * Cara pakai (fire-and-forget, tidak menahan respons API):
 *   const emailService = require("../services/emailService");
 *   emailService.sendTaskAssignmentEmail({ ... }); // tanpa await
 */
const path = require("node:path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
const nodemailer = require("nodemailer");

const APP_NAME = "SIM-KP FTI UNAND";
const BRAND_COLOR = "#0F5132";
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

let cachedTransporter = null;

function isSmtpConfigured() {
    return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

function getTransporter() {
    if (cachedTransporter) return cachedTransporter;
    const port = Number(process.env.SMTP_PORT || 587);
    const secure = String(process.env.SMTP_SECURE || "").toLowerCase() === "true" || port === 465;
    cachedTransporter = nodemailer.createTransport({
        pool: true,
        maxConnections: 3,
        maxMessages: 50,
        host: process.env.SMTP_HOST,
        port,
        secure,
        dnsTimeout: 10000,
        connectionTimeout: 15000,
        greetingTimeout: 15000,
        socketTimeout: 20000,
        auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
    return cachedTransporter;
}

function isValidEmail(value) {
    return typeof value === "string" && EMAIL_REGEX.test(value.trim());
}

function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function formatDate(value) {
    if (!value) return "-";
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return date.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
}

function getAppUrl() {
    const raw = (process.env.APP_URL || "http://localhost:5173").trim();
    return raw.replace(/\/+$/, "");
}

function renderTemplate({ title, greeting, intro, rows = [], note, ctaLabel = `Buka ${APP_NAME}`, ctaUrl = getAppUrl(), footerNote }) {
    const rowsHtml = rows
        .map(([label, value]) => `
            <tr>
                <td style="padding:8px 0;color:#64748B;font-size:13px;width:140px;vertical-align:top;">${escapeHtml(label)}</td>
                <td style="padding:8px 0;color:#0F172A;font-size:13px;font-weight:600;">${value}</td>
            </tr>`)
        .join("");

    const safeUrl = escapeHtml(ctaUrl || getAppUrl());
    const ctaHtml = ctaLabel
        ? `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:20px 0 18px;">
            <tr>
              <td style="border-radius:10px;background:${BRAND_COLOR};">
                <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 22px;color:#ffffff;font-size:14px;font-weight:700;text-decoration:none;border-radius:10px;">${escapeHtml(ctaLabel)} &rarr;</a>
              </td>
            </tr>
          </table>
          <p style="margin:0 0 16px;color:#64748B;font-size:12px;word-break:break-all;">Atau salin tautan ini ke browser Anda: <a href="${safeUrl}" style="color:${BRAND_COLOR};text-decoration:underline;">${safeUrl}</a></p>`
        : "";

    return `<!DOCTYPE html>
<html lang="id">
<body style="margin:0;padding:24px;background:#F1F5F9;font-family:'Segoe UI',Arial,sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #E2E8F0;">
    <tr><td style="background:${BRAND_COLOR};padding:18px 24px;color:#ffffff;font-size:15px;font-weight:700;">${APP_NAME}</td></tr>
    <tr><td style="padding:24px;">
      <h2 style="margin:0 0 12px;color:#0F172A;font-size:18px;">${escapeHtml(title)}</h2>
      <p style="margin:0 0 8px;color:#334155;font-size:14px;">${escapeHtml(greeting)}</p>
      <p style="margin:0 0 16px;color:#334155;font-size:14px;line-height:1.6;">${intro}</p>
      ${rowsHtml ? `<table role="presentation" width="100%" style="border-top:1px solid #E2E8F0;border-bottom:1px solid #E2E8F0;margin-bottom:16px;">${rowsHtml}</table>` : ""}
      ${note ? `<p style="margin:0 0 16px;padding:12px 14px;background:#ECFDF5;border-left:3px solid ${BRAND_COLOR};color:#065F46;font-size:13px;border-radius:6px;">${note}</p>` : ""}
      ${ctaHtml}
      <p style="margin:0;color:#94A3B8;font-size:12px;">${escapeHtml(footerNote || "Email ini dikirim otomatis oleh sistem. Mohon tidak membalas email ini.")}</p>
    </td></tr>
  </table>
</body>
</html>`;
}

/**
 * Pengirim inti (fail-safe). Selalu resolve dengan { sent, reason?, messageId? }.
 */
async function sendMail({ to, subject, html, text, context = "email" }) {
    if (!isSmtpConfigured()) {
        console.warn(`[emailService] SMTP belum dikonfigurasi di .env, ${context} ke "${to}" dilewati.`);
        return { sent: false, reason: "SMTP_NOT_CONFIGURED" };
    }
    if (!isValidEmail(to)) {
        console.warn(`[emailService] Alamat tujuan "${to}" bukan email valid, ${context} dilewati.`);
        return { sent: false, reason: "INVALID_RECIPIENT" };
    }

    const transientCodes = new Set(["EDNS", "ETIMEDOUT", "ECONNECTION", "ESOCKET", "ETLS", "ECONNRESET"]);
    let lastError = null;

    for (let attempt = 1; attempt <= 2; attempt += 1) {
        try {
            const info = await getTransporter().sendMail({
                from: process.env.SMTP_FROM || `"${APP_NAME}" <${process.env.SMTP_USER}>`,
                to: to.trim(),
                subject,
                html,
                text,
            });
            if (Array.isArray(info.accepted) && info.accepted.length === 0) {
                return { sent: false, reason: "SEND_FAILED" };
            }
            console.info(`[emailService] Terkirim ${context} ke "${to.trim()}" (id: ${info.messageId})`);
            return { sent: true, messageId: info.messageId };
        } catch (error) {
            lastError = error;
            if (attempt < 2 && transientCodes.has(error.code)) {
                cachedTransporter = null;
                await new Promise((resolve) => setTimeout(resolve, 1000));
                continue;
            }
            break;
        }
    }

    const error = lastError || new Error("Gagal mengirim email");
    console.warn(`[emailService] Gagal mengirim ${context} ke "${to}": ${error.message}`);
    let reason = "SEND_FAILED";
    if (error.code === "EAUTH") {
        reason = "SMTP_AUTH_FAILED";
    } else if (transientCodes.has(error.code)) {
        reason = "SMTP_UNREACHABLE";
    }
    return { sent: false, reason, error: error.message };
}

/**
 * Notifikasi penugasan baru / delegasi masuk.
 */
async function sendTaskAssignmentEmail({ to, recipientName, giverName, deskripsi, prioritas, tenggat, idPenugasan, isDelegation = false }) {
    const jenis = isDelegation ? "Delegasi Penugasan" : "Penugasan Baru";
    const subject = `[${APP_NAME}] ${jenis} #${idPenugasan ?? "-"}`;
    const appUrl = getAppUrl();
    const html = renderTemplate({
        title: `${jenis} Masuk`,
        greeting: `Yth. ${recipientName || "Bapak/Ibu"},`,
        intro: `Anda menerima ${jenis.toLowerCase()} dari <strong>${escapeHtml(giverName || "-")}</strong>. Silakan masuk ke ${APP_NAME} untuk menerima atau menindaklanjuti tugas ini.`,
        rows: [
            ["ID Penugasan", `#${escapeHtml(idPenugasan ?? "-")}`],
            ["Deskripsi", escapeHtml(deskripsi || "-")],
            ["Prioritas", escapeHtml(prioritas || "-")],
            ["Tenggat", escapeHtml(formatDate(tenggat))],
        ],
        ctaLabel: "Buka Halaman Penugasan",
        ctaUrl: appUrl,
    });
    const text = `${jenis} #${idPenugasan ?? "-"} dari ${giverName || "-"}\nDeskripsi: ${deskripsi || "-"}\nPrioritas: ${prioritas || "-"}\nTenggat: ${formatDate(tenggat)}\n\nBuka website: ${appUrl}`;
    return sendMail({ to, subject, html, text, context: "email penugasan" });
}

/**
 * Notifikasi tugas selesai ke pemberi tugas (dipakai Modul 5 #64).
 */
async function sendTaskCompletedEmail({ to, giverName, recipientName, deskripsi, idPenugasan }) {
    const subject = `[${APP_NAME}] Penugasan #${idPenugasan ?? "-"} Telah Selesai`;
    const appUrl = getAppUrl();
    const html = renderTemplate({
        title: "Penugasan Telah Diselesaikan",
        greeting: `Yth. ${giverName || "Bapak/Ibu"},`,
        intro: `Penugasan yang Anda berikan telah diselesaikan oleh <strong>${escapeHtml(recipientName || "-")}</strong>.`,
        rows: [
            ["ID Penugasan", `#${escapeHtml(idPenugasan ?? "-")}`],
            ["Deskripsi", escapeHtml(deskripsi || "-")],
            ["Status", "Selesai (100%)"],
        ],
        ctaLabel: "Lihat Detail di Website",
        ctaUrl: appUrl,
    });
    const text = `Penugasan #${idPenugasan ?? "-"} telah diselesaikan oleh ${recipientName || "-"}.\nDeskripsi: ${deskripsi || "-"}\n\nBuka website: ${appUrl}`;
    return sendMail({ to, subject, html, text, context: "email penugasan selesai" });
}

/**
 * Notifikasi reset password oleh Superadmin.
 */
async function sendResetPasswordEmail({ to, nama, username, temporaryPassword }) {
    const subject = `[${APP_NAME}] Password Akun Anda Telah Direset`;
    const appUrl = getAppUrl();
    const html = renderTemplate({
        title: "Reset Password Akun",
        greeting: `Yth. ${nama || "Bapak/Ibu"},`,
        intro: "Password akun Anda telah direset oleh Superadmin. Gunakan password sementara berikut untuk masuk.",
        rows: [
            ["Username", escapeHtml(username || to)],
            ["Password Sementara", `<code style="font-size:14px;background:#F1F5F9;padding:3px 8px;border-radius:6px;">${escapeHtml(temporaryPassword)}</code>`],
        ],
        note: "Demi keamanan, Anda <strong>wajib mengganti password</strong> saat pertama kali masuk.",
        ctaLabel: `Masuk ke ${APP_NAME}`,
        ctaUrl: appUrl,
        footerNote: "Jika Anda tidak merasa meminta reset password, segera hubungi Superadmin.",
    });
    const text = `Password akun ${username || to} telah direset.\nPassword sementara: ${temporaryPassword}\nAnda wajib menggantinya saat masuk.\n\nMasuk ke website: ${appUrl}`;
    return sendMail({ to, subject, html, text, context: "email reset password" });
}

/**
 * Notifikasi respons penugasan (Diterima / Ditolak) ke pemberi tugas.
 */
async function sendTaskResponseEmail({ to, giverName, recipientName, deskripsi, keputusan, alasanPenolakan, idPenugasan }) {
    const diterima = keputusan === "Terima";
    const subject = `[${APP_NAME}] Penugasan #${idPenugasan ?? "-"} ${diterima ? "Diterima" : "Ditolak"}`;
    const appUrl = getAppUrl();
    const rows = [
        ["ID Penugasan", `#${escapeHtml(idPenugasan ?? "-")}`],
        ["Penerima", escapeHtml(recipientName || "-")],
        ["Deskripsi", escapeHtml(deskripsi || "-")],
        ["Keputusan", diterima ? "Diterima" : "Ditolak"],
    ];
    if (!diterima && alasanPenolakan) rows.push(["Alasan Penolakan", escapeHtml(alasanPenolakan)]);
    const html = renderTemplate({
        title: `Penugasan ${diterima ? "Diterima" : "Ditolak"}`,
        greeting: `Yth. ${giverName || "Bapak/Ibu"},`,
        intro: `Penugasan yang Anda berikan telah <strong>${diterima ? "diterima" : "ditolak"}</strong> oleh <strong>${escapeHtml(recipientName || "-")}</strong>.`,
        rows,
        ctaLabel: "Lihat Penugasan di Website",
        ctaUrl: appUrl,
    });
    const text = `Penugasan #${idPenugasan ?? "-"} ${diterima ? "diterima" : "ditolak"} oleh ${recipientName || "-"}.\nDeskripsi: ${deskripsi || "-"}${!diterima && alasanPenolakan ? `\nAlasan: ${alasanPenolakan}` : ""}\n\nBuka website: ${appUrl}`;
    return sendMail({ to, subject, html, text, context: "email respons penugasan" });
}

/**
 * Notifikasi penugasan dibatalkan ke penerima tugas.
 */
async function sendTaskCancelledEmail({ to, recipientName, giverName, deskripsi, alasanPembatalan, idPenugasan }) {
    const subject = `[${APP_NAME}] Penugasan #${idPenugasan ?? "-"} Dibatalkan`;
    const appUrl = getAppUrl();
    const html = renderTemplate({
        title: "Penugasan Dibatalkan",
        greeting: `Yth. ${recipientName || "Bapak/Ibu"},`,
        intro: `Penugasan berikut telah dibatalkan oleh <strong>${escapeHtml(giverName || "-")}</strong>.`,
        rows: [
            ["ID Penugasan", `#${escapeHtml(idPenugasan ?? "-")}`],
            ["Deskripsi", escapeHtml(deskripsi || "-")],
            ["Alasan Pembatalan", escapeHtml(alasanPembatalan || "-")],
        ],
        ctaLabel: "Buka Halaman Penugasan",
        ctaUrl: appUrl,
    });
    const text = `Penugasan #${idPenugasan ?? "-"} dibatalkan oleh ${giverName || "-"}.\nDeskripsi: ${deskripsi || "-"}\nAlasan: ${alasanPembatalan || "-"}\n\nBuka website: ${appUrl}`;
    return sendMail({ to, subject, html, text, context: "email pembatalan penugasan" });
}

/**
 * Notifikasi undangan / penunjukan anggota kepanitiaan baru.
 */
async function sendCommitteeInvitationEmail({ to, recipientName, committeeName, peran, periodeMulai, periodeSelesai, inviterName }) {
    const subject = `[${APP_NAME}] Penunjukan Kepanitiaan: ${committeeName || "Baru"}`;
    const appUrl = getAppUrl();
    const html = renderTemplate({
        title: "Undangan Penugasan Kepanitiaan",
        greeting: `Yth. ${recipientName || "Bapak/Ibu"},`,
        intro: `Anda ditunjuk dalam kepanitiaan baru oleh <strong>${escapeHtml(inviterName || "Superadmin")}</strong>. Silakan masuk ke ${APP_NAME} untuk menerima atau merespons penugasan kepanitiaan ini.`,
        rows: [
            ["Nama Kepanitiaan", escapeHtml(committeeName || "-")],
            ["Peran Anda", escapeHtml(peran || "-")],
            ["Periode", `${escapeHtml(formatDate(periodeMulai))} – ${escapeHtml(formatDate(periodeSelesai))}`],
        ],
        ctaLabel: "Lihat Kepanitiaan Saya",
        ctaUrl: appUrl,
    });
    const text = `Anda ditunjuk sebagai ${peran || "-"} pada kepanitiaan "${committeeName || "-"}" (${formatDate(periodeMulai)} - ${formatDate(periodeSelesai)}).\n\nBuka website: ${appUrl}`;
    return sendMail({ to, subject, html, text, context: "email undangan kepanitiaan" });
}

/**
 * Notifikasi respons anggota terhadap undangan kepanitiaan (ke pembuat/Superadmin).
 */
async function sendCommitteeResponseEmail({ to, creatorName, memberName, committeeName, peran, status, alasan }) {
    const diterima = status === "diterima";
    const subject = `[${APP_NAME}] Respons Kepanitiaan (${diterima ? "Diterima" : "Ditolak"}): ${committeeName || "-"}`;
    const appUrl = getAppUrl();
    const rows = [
        ["Kepanitiaan", escapeHtml(committeeName || "-")],
        ["Anggota", escapeHtml(memberName || "-")],
        ["Peran", escapeHtml(peran || "-")],
        ["Status", diterima ? "Diterima" : "Ditolak"],
    ];
    if (!diterima && alasan) rows.push(["Alasan Penolakan", escapeHtml(alasan)]);
    const html = renderTemplate({
        title: `Undangan Kepanitiaan ${diterima ? "Diterima" : "Ditolak"}`,
        greeting: `Yth. ${creatorName || "Superadmin"},`,
        intro: `<strong>${escapeHtml(memberName || "-")}</strong> telah <strong>${diterima ? "menerima" : "menolak"}</strong> penugasan pada kepanitiaan <strong>${escapeHtml(committeeName || "-")}</strong>.`,
        rows,
        ctaLabel: "Kelola Kepanitiaan",
        ctaUrl: appUrl,
    });
    const text = `${memberName || "-"} (${peran || "-"}) telah ${diterima ? "menerima" : "menolak"} kepanitiaan "${committeeName || "-"}".${!diterima && alasan ? `\nAlasan: ${alasan}` : ""}\n\nBuka website: ${appUrl}`;
    return sendMail({ to, subject, html, text, context: "email respons kepanitiaan" });
}

/**
 * Notifikasi tugas kepanitiaan baru dari Ketua Panitia.
 */
async function sendCommitteeTaskEmail({ to, recipientName, giverName, committeeName, deskripsi, prioritas, tenggat, idTugas }) {
    const subject = `[${APP_NAME}] Tugas Kepanitiaan Baru: ${committeeName || "-"}`;
    const appUrl = getAppUrl();
    const html = renderTemplate({
        title: "Tugas Kepanitiaan Baru",
        greeting: `Yth. ${recipientName || "Bapak/Ibu"},`,
        intro: `Anda menerima tugas kepanitiaan baru dari <strong>${escapeHtml(giverName || "Ketua Panitia")}</strong>.`,
        rows: [
            ["Kepanitiaan", escapeHtml(committeeName || "-")],
            ["ID Tugas", `#${escapeHtml(idTugas ?? "-")}`],
            ["Deskripsi", escapeHtml(deskripsi || "-")],
            ["Prioritas", escapeHtml(prioritas || "-")],
            ["Tenggat", escapeHtml(formatDate(tenggat))],
        ],
        ctaLabel: "Buka Tugas Kepanitiaan",
        ctaUrl: appUrl,
    });
    const text = `Tugas kepanitiaan baru pada "${committeeName || "-"}" dari ${giverName || "-"}.\nDeskripsi: ${deskripsi || "-"}\nPrioritas: ${prioritas || "-"}\nTenggat: ${formatDate(tenggat)}\n\nBuka website: ${appUrl}`;
    return sendMail({ to, subject, html, text, context: "email tugas kepanitiaan" });
}

/**
 * Notifikasi hasil review / validasi / revisi logbook ke pemilik logbook.
 */
async function sendLogbookReviewEmail({ to, ownerName, reviewerName, action, judul, catatan, tenggatRevisi, isFatalError = false }) {
    const isValid = action === "validasi" || action === "sah" || action === "approve";
    const isNote = action === "simpan_catatan" || action === "catatan";
    const isRejected = action === "reject" || action === "dikembalikan";
    const statusLabel = isValid
        ? "Disetujui / Tervalidasi"
        : isNote
          ? "Diberi Catatan Evaluasi"
          : isRejected
            ? isFatalError
                ? "Ditolak (Kesalahan Fatal)"
                : "Ditolak"
            : "Perlu Revisi";
    const subject = `[${APP_NAME}] Logbook Anda ${statusLabel}`;
    const appUrl = `${getAppUrl()}/logbook`;
    const rows = [
        ["Kegiatan", escapeHtml(judul || "-")],
        ["Peninjau", escapeHtml(reviewerName || "-")],
        ["Status", statusLabel],
    ];
    if (catatan) rows.push(["Catatan / Alasan", escapeHtml(catatan)]);
    if (!isValid && !isNote && !isRejected && tenggatRevisi) rows.push(["Batas Revisi", escapeHtml(formatDate(tenggatRevisi))]);
    const html = renderTemplate({
        title: `Pembaruan Status Logbook`,
        greeting: `Yth. ${ownerName || "Bapak/Ibu"},`,
        intro: `Logbook kegiatan Anda telah ditinjau oleh <strong>${escapeHtml(reviewerName || "Atasan")}</strong> dengan status <strong>${statusLabel}</strong>.`,
        rows,
        ctaLabel: "Buka Halaman Logbook",
        ctaUrl: appUrl,
    });
    const text = `Logbook "${judul || "-"}" telah ditinjau oleh ${reviewerName || "-"} (${statusLabel}).${catatan ? `\nCatatan: ${catatan}` : ""}\n\nBuka website: ${appUrl}`;
    return sendMail({ to, subject, html, text, context: "email review logbook" });
}

/**
 * Notifikasi pembaruan progres parsial (< 100%) ke pemberi tugas.
 */
async function sendTaskProgressEmail({ to, giverName, recipientName, deskripsi, persenProgres, catatan, idPenugasan }) {
    const subject = `[${APP_NAME}] Progres Penugasan #${idPenugasan ?? "-"} (${persenProgres}%)`;
    const appUrl = `${getAppUrl()}/manajemen-penugasan`;
    const rows = [
        ["ID Penugasan", `#${escapeHtml(idPenugasan ?? "-")}`],
        ["Pelaksana", escapeHtml(recipientName || "-")],
        ["Deskripsi", escapeHtml(deskripsi || "-")],
        ["Progres Terkini", `${escapeHtml(persenProgres ?? 0)}%`],
    ];
    if (catatan) rows.push(["Catatan Progres", escapeHtml(catatan)]);
    const html = renderTemplate({
        title: "Pembaruan Progres Penugasan",
        greeting: `Yth. ${giverName || "Bapak/Ibu"},`,
        intro: `<strong>${escapeHtml(recipientName || "Pelaksana")}</strong> telah memperbarui progres penugasan menjadi <strong>${escapeHtml(persenProgres ?? 0)}%</strong>.`,
        rows,
        ctaLabel: "Lihat Detail Penugasan",
        ctaUrl: appUrl,
    });
    const text = `Progres penugasan #${idPenugasan ?? "-"} diperbarui oleh ${recipientName || "-"} menjadi ${persenProgres ?? 0}%.\nDeskripsi: ${deskripsi || "-"}${catatan ? `\nCatatan: ${catatan}` : ""}\n\nBuka website: ${appUrl}`;
    return sendMail({ to, subject, html, text, context: "email progres penugasan" });
}

/**
 * Notifikasi pengalihan tugas (ke pelaksana lama atau pelaksana pengganti).
 */
async function sendTaskReassignedEmail({
    to,
    recipientName,
    giverName,
    oldAssigneeName,
    newAssigneeName,
    deskripsi,
    progressAtTransfer = 0,
    reason = "",
    idPenugasan,
    isNewAssignee = false,
}) {
    const subject = isNewAssignee
        ? `[${APP_NAME}] Alih Tugas Masuk #${idPenugasan ?? "-"}`
        : `[${APP_NAME}] Penugasan #${idPenugasan ?? "-"} Dialihkan`;
    const appUrl = `${getAppUrl()}/penugasan-masuk`;
    const rows = [
        ["ID Penugasan", `#${escapeHtml(idPenugasan ?? "-")}`],
        ["Deskripsi", escapeHtml(deskripsi || "-")],
        ["Progres Terakhir", `${escapeHtml(progressAtTransfer)}%`],
    ];
    if (isNewAssignee && oldAssigneeName) rows.push(["Pelaksana Sebelumnya", escapeHtml(oldAssigneeName)]);
    if (!isNewAssignee && newAssigneeName) rows.push(["Dialihkan Kepada", escapeHtml(newAssigneeName)]);
    if (reason) rows.push(["Alasan Pengalihan", escapeHtml(reason)]);
    const html = renderTemplate({
        title: isNewAssignee ? "Penugasan Dialihkan Kepada Anda" : "Penugasan Anda Dialihkan",
        greeting: `Yth. ${recipientName || "Bapak/Ibu"},`,
        intro: isNewAssignee
            ? `<strong>${escapeHtml(giverName || "Atasan")}</strong> mengalihkan penugasan berikut kepada Anda untuk dilanjutkan dari progres <strong>${escapeHtml(progressAtTransfer)}%</strong>.`
            : `Penugasan berikut telah dialihkan oleh <strong>${escapeHtml(giverName || "Atasan")}</strong> kepada <strong>${escapeHtml(newAssigneeName || "pelaksana lain")}</strong>.`,
        rows,
        ctaLabel: "Buka Penugasan Masuk",
        ctaUrl: appUrl,
    });
    const text = `${subject}\nDeskripsi: ${deskripsi || "-"}\nProgres: ${progressAtTransfer}%${reason ? `\nAlasan: ${reason}` : ""}\n\nBuka website: ${appUrl}`;
    return sendMail({ to, subject, html, text, context: "email pengalihan penugasan" });
}

/**
 * Notifikasi pengingat tenggat H-1 ke pelaksana tugas.
 */
async function sendDeadlineReminderEmail({ to, recipientName, deskripsi, tenggat, persenProgres = 0, idPenugasan }) {
    const subject = `[${APP_NAME}] Pengingat Tenggat Penugasan #${idPenugasan ?? "-"}`;
    const appUrl = `${getAppUrl()}/penugasan-masuk`;
    const html = renderTemplate({
        title: "Pengingat Tenggat Penugasan (H-1)",
        greeting: `Yth. ${recipientName || "Bapak/Ibu"},`,
        intro: `Penugasan berikut akan segera mencapai batas waktu penyelesaian. Mohon segera perbarui progres atau selesaikan pekerjaan Anda.`,
        rows: [
            ["ID Penugasan", `#${escapeHtml(idPenugasan ?? "-")}`],
            ["Deskripsi", escapeHtml(deskripsi || "-")],
            ["Tenggat Waktu", escapeHtml(formatDate(tenggat))],
            ["Progres Saat Ini", `${escapeHtml(persenProgres)}%`],
        ],
        ctaLabel: "Buka Penugasan Masuk",
        ctaUrl: appUrl,
    });
    const text = `Pengingat Tenggat Penugasan #${idPenugasan ?? "-"}: "${deskripsi || "-"}" jatuh tempo pada ${formatDate(tenggat)} (progres ${persenProgres}%).\n\nBuka website: ${appUrl}`;
    return sendMail({ to, subject, html, text, context: "email pengingat tenggat" });
}

/**
 * Notifikasi ke atasan saat pegawai mengirim ulang revisi logbook.
 */
async function sendLogbookResubmittedEmail({ to, reviewerName, ownerName, judul }) {
    const subject = `[${APP_NAME}] Revisi Logbook Dikirim Ulang oleh ${ownerName || "Pegawai"}`;
    const appUrl = `${getAppUrl()}/logbook`;
    const html = renderTemplate({
        title: "Revisi Logbook Menunggu Validasi",
        greeting: `Yth. ${reviewerName || "Bapak/Ibu"},`,
        intro: `<strong>${escapeHtml(ownerName || "Pegawai")}</strong> telah memperbarui dan mengirim ulang revisi logbook untuk Anda validasi kembali.`,
        rows: [
            ["Pegawai", escapeHtml(ownerName || "-")],
            ["Kegiatan", escapeHtml(judul || "-")],
            ["Status", "Menunggu Validasi"],
        ],
        ctaLabel: "Periksa Logbook Bawahan",
        ctaUrl: appUrl,
    });
    const text = `${ownerName || "Pegawai"} mengirim ulang revisi logbook "${judul || "-"}" untuk divalidasi.\n\nBuka website: ${appUrl}`;
    return sendMail({ to, subject, html, text, context: "email revisi logbook dikirim ulang" });
}

/**
 * Notifikasi ke Kepala Kantor saat Dekan mengajukan SK Kepanitiaan baru.
 */
async function sendCommitteeSubmissionEmail({ to, recipientName, submitterName, namaKepanitiaan, jenisDokumen = "SK", catatan = "" }) {
    const subject = `[${APP_NAME}] Pengajuan Kepanitiaan Baru: ${namaKepanitiaan || jenisDokumen}`;
    const appUrl = `${getAppUrl()}/kepanitiaan`;
    const rows = [
        ["Pengaju", escapeHtml(submitterName || "Dekan")],
        ["Nama Kepanitiaan", escapeHtml(namaKepanitiaan || "-")],
        ["Jenis Dokumen", escapeHtml(jenisDokumen || "SK")],
    ];
    if (catatan) rows.push(["Catatan", escapeHtml(catatan)]);
    const html = renderTemplate({
        title: "Pengajuan Kepanitiaan Masuk",
        greeting: `Yth. ${recipientName || "Kepala Kantor"},`,
        intro: `Terdapat pengajuan kepanitiaan baru dari <strong>${escapeHtml(submitterName || "Dekan")}</strong> yang menunggu penyusunan anggota.`,
        rows,
        ctaLabel: "Buka Halaman Kepanitiaan",
        ctaUrl: appUrl,
    });
    const text = `Pengajuan kepanitiaan baru "${namaKepanitiaan || "-"}" dari ${submitterName || "Dekan"}.\n\nBuka website: ${appUrl}`;
    return sendMail({ to, subject, html, text, context: "email pengajuan kepanitiaan" });
}

/**
 * Notifikasi pembuatan akun baru + password sementara ke pengguna baru.
 */
async function sendNewAccountEmail({ to, nama, username, temporaryPassword, namaJabatan, namaUnit }) {
    const subject = `[${APP_NAME}] Akun Anda Telah Dibuat`;
    const appUrl = getAppUrl();
    const html = renderTemplate({
        title: `Selamat Datang di ${APP_NAME}`,
        greeting: `Yth. ${nama || "Bapak/Ibu"},`,
        intro: `Akun ${APP_NAME} Anda telah dibuat oleh Superadmin. Gunakan kredensial berikut untuk masuk ke sistem.`,
        rows: [
            ["Email / Username", escapeHtml(username || to)],
            ["Jabatan", escapeHtml(namaJabatan || "-")],
            ["Unit Kerja", escapeHtml(namaUnit || "-")],
            ["Password Sementara", `<code style="font-size:14px;background:#F1F5F9;padding:3px 8px;border-radius:6px;">${escapeHtml(temporaryPassword)}</code>`],
        ],
        note: "Demi keamanan, Anda <strong>wajib mengganti password</strong> saat pertama kali masuk.",
        ctaLabel: `Masuk ke ${APP_NAME}`,
        ctaUrl: appUrl,
    });
    const text = `Akun ${APP_NAME} Anda telah dibuat.\nUsername: ${username || to}\nPassword sementara: ${temporaryPassword}\nAnda wajib mengganti password saat pertama kali masuk.\n\nMasuk ke website: ${appUrl}`;
    return sendMail({ to, subject, html, text, context: "email akun baru" });
}

/**
 * Notifikasi permintaan lupa password dari pengguna ke Superadmin.
 */
async function sendForgotPasswordRequestToAdminEmail({ to, adminName, requesterName, requesterUsername, requesterUnit, requesterPosition, note }) {
    const subject = `[${APP_NAME}] Permintaan Reset Password: ${requesterName || requesterUsername}`;
    const appUrl = getAppUrl();
    const rows = [
        ["Nama Pengguna", escapeHtml(requesterName || "-")],
        ["Email / Username", escapeHtml(requesterUsername || "-")],
        ["Jabatan", escapeHtml(requesterPosition || "-")],
        ["Unit Kerja", escapeHtml(requesterUnit || "-")],
    ];
    if (note) rows.push(["Catatan Pengguna", escapeHtml(note)]);
    const html = renderTemplate({
        title: "Permintaan Reset Password Pengguna",
        greeting: `Yth. ${adminName || "Superadmin"},`,
        intro: `Pengguna berikut melaporkan <strong>lupa password</strong> dan meminta dikirimkan password sementara melalui menu <strong>Manajemen Akun &amp; Hak Akses</strong>.`,
        rows,
        note: "Silakan buka menu <strong>Manajemen Akun</strong>, cari pengguna di atas, lalu klik <strong>Reset Password</strong>. Sistem akan otomatis mengirimkan password sementara baru ke email pengguna tersebut.",
        ctaLabel: "Buka Manajemen Akun",
        ctaUrl: appUrl,
    });
    const text = `Permintaan Reset Password dari ${requesterName || "-"} (${requesterUsername || "-"}).\nUnit: ${requesterUnit || "-"} | Jabatan: ${requesterPosition || "-"}${note ? `\nCatatan: ${note}` : ""}\nSilakan klik Reset Password pada Manajemen Akun di: ${appUrl}`;
    return sendMail({ to, subject, html, text, context: "email permintaan lupa password ke admin" });
}

module.exports = {
    getAppUrl,
    isSmtpConfigured,
    isValidEmail,
    sendMail,
    sendTaskAssignmentEmail,
    sendTaskProgressEmail,
    sendTaskCompletedEmail,
    sendTaskResponseEmail,
    sendTaskReassignedEmail,
    sendTaskCancelledEmail,
    sendDeadlineReminderEmail,
    sendCommitteeInvitationEmail,
    sendCommitteeResponseEmail,
    sendCommitteeTaskEmail,
    sendCommitteeSubmissionEmail,
    sendLogbookReviewEmail,
    sendLogbookResubmittedEmail,
    sendNewAccountEmail,
    sendForgotPasswordRequestToAdminEmail,
    sendResetPasswordEmail,
};
