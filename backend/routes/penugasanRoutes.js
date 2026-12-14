const express = require("express");
const path = require("path");
const fs = require("fs");
const multer = require("multer");
const router = express.Router();
const penugasanController = require("../controllers/penugasanController");
const { authenticate } = require("../middleware/authMiddleware");

const UPLOAD_DIR = path.join(__dirname, "..", "uploads", "penugasan");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const ALLOWED_EXTENSIONS = new Set([
    ".pdf", ".doc", ".docx", ".xls", ".xlsx", ".jpg", ".jpeg", ".png", ".webp"
]);
const ALLOWED_MIME_TYPES = new Set([
    "application/pdf",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "image/jpeg",
    "image/jpg",
    "image/png",
    "image/webp",
]);

const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
    filename: (_req, file, cb) => {
        const ext = path.extname(file.originalname || "").toLowerCase();
        const safeBase = path
            .basename(file.originalname || "lampiran", ext)
            .replace(/[^a-zA-Z0-9_-]/g, "_")
            .slice(0, 40);
        cb(null, `${Date.now()}-${safeBase}${ext}`);
    },
});

const uploadAttachment = multer({
    storage,
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
        const ext = path.extname(file.originalname || "").toLowerCase();
        if (!ALLOWED_EXTENSIONS.has(ext) || !ALLOWED_MIME_TYPES.has(file.mimetype)) {
            return cb(
                new Error("Format file tidak didukung. Gunakan PDF, DOC, DOCX, XLS, XLSX, JPG, atau PNG (maks. 5 MB).")
            );
        }
        return cb(null, true);
    },
});

function optionalAttachmentUpload(req, res, next) {
    const contentType = req.headers["content-type"] || "";
    if (!contentType.includes("multipart/form-data")) {
        return next();
    }
    uploadAttachment.single("attachment")(req, res, (err) => {
        if (err) {
            if (err.code === "LIMIT_FILE_SIZE") {
                return res.status(400).json({ message: "Ukuran file lampiran maksimal 5 MB." });
            }
            return res.status(400).json({ message: err.message || "File lampiran tidak valid." });
        }
        return next();
    });
}

router.get("/penugasan/bawahan", authenticate, penugasanController.listBawahan);
router.get("/penugasan/penerima", authenticate, penugasanController.listBawahan);

router.get("/penugasan/riwayat", authenticate, penugasanController.listRiwayatPenugasan);
router.get("/penugasan/riwayat/:idRiwayat/bukti", authenticate, penugasanController.getRiwayatBukti);

router.get("/penugasan", authenticate, penugasanController.listPenugasan);
router.get("/penugasan/keluar", authenticate, penugasanController.listPenugasan);
router.get("/penugasan/masuk", authenticate, penugasanController.listPenugasan);
router.post("/penugasan", authenticate, optionalAttachmentUpload, penugasanController.createPenugasan);
router.put("/penugasan/:id", authenticate, optionalAttachmentUpload, penugasanController.updatePenugasan);
router.patch("/penugasan/:id/reassign", authenticate, penugasanController.reassignPenugasan);
router.patch("/penugasan/:id/transfer", authenticate, penugasanController.reassignPenugasan);
router.patch("/penugasan/:id/batal", authenticate, penugasanController.cancelPenugasan);

router.get("/penugasan/:id/attachment", authenticate, penugasanController.getPenugasanAttachment);

router.get("/penugasan/:id/calon-penerima", authenticate, penugasanController.listCalonPenerima);

router.post("/penugasan/:id/delegasi", authenticate, penugasanController.delegatePenugasan);
router.patch("/penugasan/:id/delegasi", authenticate, penugasanController.delegatePenugasan);
router.patch("/penugasan/:id/redelegasi", authenticate, penugasanController.delegatePenugasan);

router.post("/penugasan/:id/respons", authenticate, penugasanController.respondPenugasan);
router.patch("/penugasan/:id/terima", authenticate, (req, res) => {
    req.body = { ...(req.body || {}), keputusan: "Terima" };
    return penugasanController.respondPenugasan(req, res);
});
router.patch("/penugasan/:id/tolak", authenticate, (req, res) => {
    req.body = { ...(req.body || {}), keputusan: "Tolak" };
    return penugasanController.respondPenugasan(req, res);
});

router.put("/penugasan/:id/progres", authenticate, penugasanController.updateProgresPenugasan);
router.patch("/penugasan/:id/progress", authenticate, penugasanController.updateProgresPenugasan);

router.get("/riwayat-penugasan", authenticate, penugasanController.listRiwayatPenugasan);
router.get("/riwayat-penugasan/:id", authenticate, penugasanController.getDetailRiwayatPenugasan);
router.get("/penugasan/:id/timeline", authenticate, penugasanController.getDetailRiwayatPenugasan);
router.get("/penugasan/:id/detail", authenticate, penugasanController.getDetailRiwayatPenugasan);

router.get("/notifikasi", authenticate, penugasanController.listNotifikasi);
router.get("/notifications", authenticate, penugasanController.listNotifikasi);
router.patch("/notifikasi/baca-semua", authenticate, penugasanController.markAllNotifikasiRead);
router.patch("/notifications/read-all", authenticate, penugasanController.markAllNotifikasiRead);
router.patch("/notifikasi/:id/baca", authenticate, penugasanController.markNotifikasiRead);
router.patch("/notifications/:id/read", authenticate, penugasanController.markNotifikasiRead);

module.exports = router;
