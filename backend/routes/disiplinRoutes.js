const express = require("express");
const router = express.Router();
const { authenticate } = require("../middleware/authMiddleware");
const { authorizeDekanWadek } = require("../controllers/catatanDisiplinController");
const disiplinController = require("../controllers/disiplinController");

function blockManualDisiplinMutation(_req, res) {
    return res.status(405).json({
        message: "Pencatatan pelanggaran disiplin secara manual telah dinonaktifkan. Catatan Disiplin bersifat otomatis dan baca-saja (read-only) khusus Dekan & Wakil Dekan.",
    });
}

// Revisi #74: Nonaktifkan akses Kepala Kantor & seluruh endpoint input/edit/hapus manual pelanggaran disiplin.
// Hanya Dekan & Wakil Dekan yang diizinkan membaca (GET); role lain ditolak 403 Forbidden.
router.get("/disiplin", authenticate, authorizeDekanWadek, disiplinController.listDisiplin);
router.get("/disiplin/:id/bukti", authenticate, authorizeDekanWadek, disiplinController.downloadBuktiDisiplin);
router.post("/disiplin", authenticate, blockManualDisiplinMutation);
router.put("/disiplin/:id", authenticate, blockManualDisiplinMutation);
router.patch("/disiplin/:id", authenticate, blockManualDisiplinMutation);
router.delete("/disiplin/:id", authenticate, blockManualDisiplinMutation);

module.exports = router;
