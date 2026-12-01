const express = require("express");
const router = express.Router();
const { authenticate, authorizeRoles } = require("../middleware/authMiddleware");
const rekomendasiController = require("../controllers/rekomendasiController");

router.get(
    "/rekomendasi/calon",
    authenticate,
    authorizeRoles("dekan", "kepalaKantor", "kasi"),
    rekomendasiController.getCalonPenerima,
);

router.post(
    "/rekomendasi",
    authenticate,
    authorizeRoles("dekan", "kepalaKantor", "kasi"),
    rekomendasiController.hitungRekomendasi,
);

module.exports = router;
