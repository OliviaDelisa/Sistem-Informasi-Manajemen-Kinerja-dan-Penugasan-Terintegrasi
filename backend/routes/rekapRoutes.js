const express = require("express");
const router = express.Router();
const { authenticate, authorizeRoles } = require("../middleware/authMiddleware");
const rekapController = require("../controllers/rekapController");
const rankingTendikController = require("../controllers/rankingTendikController");

// Tahap 7E: Pemeringkatan Tendik Terbaik & Filter Terbanyak-Tersedikit (khusus atasan & superadmin)
router.get(
    "/rekap-kinerja/ranking-tendik",
    authenticate,
    authorizeRoles("dekan", "kepalaKantor", "kasi", "superadmin"),
    rankingTendikController.getRankingTendik,
);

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
