const express = require("express");
const router = express.Router();
const { authenticate, authorizeRoles } = require("../middleware/authMiddleware");
const auditController = require("../controllers/auditController");

// UC-25: Khusus Superadmin + Proteksi Immutable
router.get("/audit", authenticate, authorizeRoles("superadmin"), auditController.listAuditTrail);
router.get("/audit/:idAktivitas", authenticate, authorizeRoles("superadmin"), auditController.getAuditDetail);

// Tolak eksplisit seluruh upaya ubah / hapus catatan audit (HTTP 405 Method Not Allowed)
router.put("/audit", authenticate, auditController.rejectImmutableMutation);
router.patch("/audit", authenticate, auditController.rejectImmutableMutation);
router.delete("/audit", authenticate, auditController.rejectImmutableMutation);
router.put("/audit/:idAktivitas", authenticate, auditController.rejectImmutableMutation);
router.patch("/audit/:idAktivitas", authenticate, auditController.rejectImmutableMutation);
router.delete("/audit/:idAktivitas", authenticate, auditController.rejectImmutableMutation);

module.exports = router;
