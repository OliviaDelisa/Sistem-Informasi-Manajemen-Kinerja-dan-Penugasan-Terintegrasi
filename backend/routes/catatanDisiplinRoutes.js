const express = require("express");
const router = express.Router();
const { authenticate } = require("../middleware/authMiddleware");
const {
    authorizeDekanWadek,
    listCatatanDisiplin,
    getCatatanDisiplinSummary,
} = require("../controllers/catatanDisiplinController");

function blockManualMutation(_req, res) {
    return res.status(405).json({
        message: "Catatan Disiplin bersifat otomatis dan baca-saja (read-only). Pencatatan, perubahan, atau penghapusan manual tidak diperbolehkan.",
    });
}

// Tahap 4 (#74): Catatan Disiplin Pegawai — Pure Read-Only (GET only) khusus Dekan & Wakil Dekan
router.get("/catatan-disiplin/summary", authenticate, authorizeDekanWadek, getCatatanDisiplinSummary);
router.get("/catatan-disiplin", authenticate, authorizeDekanWadek, listCatatanDisiplin);

// Blokir seluruh request mutasi manual (POST/PUT/PATCH/DELETE)
router.post("/catatan-disiplin", authenticate, blockManualMutation);
router.put("/catatan-disiplin", authenticate, blockManualMutation);
router.put("/catatan-disiplin/:id", authenticate, blockManualMutation);
router.patch("/catatan-disiplin/:id", authenticate, blockManualMutation);
router.delete("/catatan-disiplin/:id", authenticate, blockManualMutation);

module.exports = router;
