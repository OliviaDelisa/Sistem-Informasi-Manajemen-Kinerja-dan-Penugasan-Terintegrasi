const express = require("express");
const path = require("path");
const multer = require("multer");
const controller = require("../controllers/managementController");
const { authenticate, authorizeRoles } = require("../middleware/authMiddleware");

const router = express.Router();
const superadminOnly = authorizeRoles("superadmin");

const tupoksiUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
        const ext = path.extname(file.originalname || "").toLowerCase();
        if (![".xlsx", ".csv", ".pdf", ".jpg", ".jpeg", ".png", ".webp"].includes(ext)) {
            return cb(new Error("Format file import Tupoksi harus berupa PDF, JPG, PNG, WEBP, XLSX, atau CSV (maksimal 10 MB)."));
        }
        return cb(null, true);
    },
});

function handleTupoksiImportUpload(req, res, next) {
    tupoksiUpload.single("file")(req, res, (err) => {
        if (err) {
            if (err.code === "LIMIT_FILE_SIZE") {
                return res.status(400).json({ message: "Ukuran file import maksimal 10 MB." });
            }
            return res.status(400).json({ message: err.message || "File import tidak valid." });
        }
        return next();
    });
}

router.use((req, res, next) => {
    if (!["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) return next();
    return authenticate(req, res, () => superadminOnly(req, res, next));
});

router.get("/users", controller.listUsers);
router.post("/users", controller.createUser);
router.put("/users/:id", controller.updateUser);
router.post("/users/:id/reset-password", controller.resetUserPassword);
router.get("/usernames/available", controller.checkUsername);
router.get("/units", controller.listUnits);
router.post("/units", controller.createUnit);
router.put("/units/:id", controller.updateUnit);
router.patch("/units/:id/status", controller.setUnitActive);
router.get("/positions", controller.listPositions);
router.post("/positions", controller.createPosition);
router.put("/positions/:id", controller.updatePosition);
router.patch("/positions/:id/status", controller.setPositionActive);
router.get("/eligible-supervisors", controller.eligibleSupervisors);
router.post("/positions/:id/tupoksi", controller.createTupoksi);
router.get("/tupoksi/import-template", controller.downloadTupoksiImportTemplate);
router.post("/tupoksi/import", handleTupoksiImportUpload, controller.importTupoksi);
router.post("/tupoksi/ocr-extract", handleTupoksiImportUpload, controller.extractTupoksiFromFile);
router.post("/tupoksi/bulk", controller.bulkCreateTupoksi);
router.put("/tupoksi/:id", controller.updateTupoksi);
router.patch("/tupoksi/:id/status", controller.setTupoksiActive);
router.get("/dashboard-summary", controller.getDashboardSummary);
router.get("/presensi", controller.listPresensi);
router.get("/presensi/pegawai/:nomorPegawai", controller.getPresensiByEmployee);
router.post("/presensi/impor", controller.importPresensi);

module.exports = router;
