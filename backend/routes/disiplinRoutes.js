const express = require("express");
const path = require("path");
const multer = require("multer");
const router = express.Router();
const { authenticate, authorizeRoles } = require("../middleware/authMiddleware");
const disiplinController = require("../controllers/disiplinController");

const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, disiplinController.UPLOAD_DIR),
    filename: (req, file, cb) => {
        const ext = path.extname(file.originalname || "").toLowerCase();
        const safeBase = path
            .basename(file.originalname || "bukti", ext)
            .replace(/[^a-zA-Z0-9_-]/g, "_")
            .slice(0, 40);
        cb(null, `${Date.now()}_${safeBase}${ext}`);
    },
});

const upload = multer({
    storage,
    limits: { fileSize: 5 * 1024 * 1024 }, // maks 5MB
    fileFilter: (req, file, cb) => {
        const allowed = [
            "application/pdf",
            "image/jpeg",
            "image/jpg",
            "image/png",
            "application/msword",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        ];
        if (!allowed.includes(file.mimetype)) {
            return cb(new Error("Format bukti harus berupa PDF, JPG, PNG, atau DOC/DOCX."));
        }
        return cb(null, true);
    },
});

function handleUpload(req, res, next) {
    upload.single("bukti")(req, res, (err) => {
        if (err) {
            return res.status(400).json({ message: err.message || "Gagal mengunggah berkas bukti." });
        }
        return next();
    });
}

// UC-21: Khusus Kepala Kantor
router.get("/disiplin", authenticate, authorizeRoles("kepalaKantor"), disiplinController.listDisiplin);
router.post("/disiplin", authenticate, authorizeRoles("kepalaKantor"), handleUpload, disiplinController.createDisiplin);
router.put("/disiplin/:id", authenticate, authorizeRoles("kepalaKantor"), handleUpload, disiplinController.updateDisiplin);
router.get(
    "/disiplin/:id/bukti",
    authenticate,
    authorizeRoles("kepalaKantor"),
    disiplinController.downloadBuktiDisiplin,
);

module.exports = router;
