const express = require("express");
const router = express.Router();
const { authenticate, authorizeRoles } = require("../middleware/authMiddleware");
const laporanController = require("../controllers/laporanController");

const LAPORAN_ROLES = ["dekan", "kepalaKantor", "kasi", "tendik", "dosen"];

router.get("/laporan/opsi", authenticate, authorizeRoles(...LAPORAN_ROLES), laporanController.getOpsiLaporan);
router.post("/laporan/unduh", authenticate, authorizeRoles(...LAPORAN_ROLES), laporanController.unduhLaporan);

module.exports = router;
