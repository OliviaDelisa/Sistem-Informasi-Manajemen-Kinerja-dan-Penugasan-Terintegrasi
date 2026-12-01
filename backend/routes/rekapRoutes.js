const express = require("express");
const router = express.Router();
const { authenticate, authorizeRoles } = require("../middleware/authMiddleware");
const rekapController = require("../controllers/rekapController");

router.get(
    "/rekap",
    authenticate,
    authorizeRoles("dekan", "kepalaKantor", "kasi", "tendik", "dosen"),
    rekapController.getRekapKinerja,
);

router.get(
    "/rekap/:idPegawai",
    authenticate,
    authorizeRoles("dekan", "kepalaKantor", "kasi", "tendik", "dosen"),
    rekapController.getDetailRekapPegawai,
);

module.exports = router;
