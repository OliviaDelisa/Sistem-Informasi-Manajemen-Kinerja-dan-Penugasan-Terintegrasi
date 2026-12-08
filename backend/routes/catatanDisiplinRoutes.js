const express = require("express");
const router = express.Router();
const { authenticate } = require("../middleware/authMiddleware");
const {
    authorizeDekanWadek,
    listCatatanDisiplin,
    getCatatanDisiplinSummary,
} = require("../controllers/catatanDisiplinController");

// Tahap 4 (#74): Catatan Disiplin Pegawai — Pure Read-Only (GET only) khusus Dekan & Wakil Dekan
router.get("/catatan-disiplin/summary", authenticate, authorizeDekanWadek, getCatatanDisiplinSummary);
router.get("/catatan-disiplin", authenticate, authorizeDekanWadek, listCatatanDisiplin);

module.exports = router;
