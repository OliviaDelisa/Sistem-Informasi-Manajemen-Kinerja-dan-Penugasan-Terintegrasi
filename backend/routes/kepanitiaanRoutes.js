const express = require("express");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const multer = require("multer");
const controller = require("../controllers/kepanitiaanController");

const router = express.Router();

// Multer khusus Upload SK Kepanitiaan (#51 & #24): PDF/JPG/PNG maksimal 10 MB
const SK_UPLOAD_DIR = path.join(__dirname, "..", "uploads", "pengajuan-sk");
fs.mkdirSync(SK_UPLOAD_DIR, { recursive: true });

const ALLOWED_SK_MIMES = new Set([
    "application/pdf",
    "image/jpeg",
    "image/jpg",
    "image/png",
    "image/webp",
]);
const ALLOWED_SK_EXTS = new Set([".pdf", ".jpg", ".jpeg", ".png", ".webp"]);

const skStorage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, SK_UPLOAD_DIR),
    filename: (_req, file, cb) => {
        const ext = path.extname(file.originalname || "").toLowerCase() || ".pdf";
        cb(null, `${Date.now()}-${crypto.randomUUID().slice(0, 8)}${ext}`);
    },
});

const skMulter = multer({
    storage: skStorage,
    limits: { fileSize: 10 * 1024 * 1024 }, // maks 10 MB
    fileFilter: (_req, file, cb) => {
        const ext = path.extname(file.originalname || "").toLowerCase();
        if (!ALLOWED_SK_MIMES.has(file.mimetype) || !ALLOWED_SK_EXTS.has(ext)) {
            return cb(new Error("Format file SK harus berupa PDF, JPG, atau PNG (maksimal 10 MB)."));
        }
        return cb(null, true);
    },
});

function handleSkUpload(req, res, next) {
    const contentType = req.headers["content-type"] || "";
    if (!contentType.includes("multipart/form-data")) {
        return next();
    }
    skMulter.single("file")(req, res, (err) => {
        if (err) {
            if (err.code === "LIMIT_FILE_SIZE") {
                return res.status(400).json({ success: false, message: "Ukuran file SK maksimal 10 MB." });
            }
            return res.status(400).json({ success: false, message: err.message || "File SK tidak valid." });
        }
        return next();
    });
}

// Jalur anggota (harus sebelum /kepanitiaan/:id)
router.get("/kepanitiaan/saya", controller.daftarSaya);
router.get("/kepanitiaan/saya/jumlah-menunggu", controller.jumlahMenunggu);
router.get("/kepanitiaan/saya/:id/berkas", controller.berkasSaya);
router.get("/kepanitiaan/saya/:id/tugas", controller.tugasSaya);
router.post("/kepanitiaan/saya/:id/tugas", controller.buatTugas);
router.patch("/kepanitiaan/saya/:id/tugas/:idTugas/progres", controller.updateProgresTugas);
router.get("/kepanitiaan/saya/:id", controller.detailSaya);
router.patch("/kepanitiaan/saya/:id/respons", controller.responSaya);
router.patch("/kepanitiaan/saya/:id/tolak", controller.tolakDiblokir);
router.post("/kepanitiaan/saya/:id/tolak", controller.tolakDiblokir);

// Tahap 6 (#51, #24, #25): Pengajuan SK oleh Dekan & OCR SK Gemini API oleh Superadmin (harus sebelum /:id)
router.post("/kepanitiaan/pengajuan-sk", handleSkUpload, controller.buatPengajuanSk);
router.get("/kepanitiaan/pengajuan-sk", controller.listPengajuanSk);
router.get("/kepanitiaan/pengajuan-sk/:id/file", controller.filePengajuanSk);
router.put("/kepanitiaan/pengajuan-sk/:id", handleSkUpload, controller.ubahPengajuanSk);
router.delete("/kepanitiaan/pengajuan-sk/:id", controller.hapusPengajuanSk);
router.post("/kepanitiaan/ocr-sk", handleSkUpload, controller.ocrSk);

// Jalur Superadmin dan Dekan
router.get("/kepanitiaan", controller.list);
router.get("/kepanitiaan/calon-anggota", controller.calonAnggota); // harus sebelum /:id
router.post("/kepanitiaan/:id/anggota", controller.tambahAnggota);
router.get("/kepanitiaan/:id/berkas", controller.berkas);
router.get("/kepanitiaan/:id/tugas", controller.tugasPantau);
router.post("/kepanitiaan/:id/tugas", controller.buatTugas);
router.patch("/kepanitiaan/:id/tolak", controller.tolakDiblokir);
router.post("/kepanitiaan/:id/tolak", controller.tolakDiblokir);
router.get("/kepanitiaan/:id", controller.detail);
router.post("/kepanitiaan", controller.create);
router.patch("/kepanitiaan/:id/selesai", controller.selesaikan);

module.exports = router;