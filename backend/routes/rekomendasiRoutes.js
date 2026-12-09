const express = require("express");
const router = express.Router();
const { authenticate, authorizeRoles } = require("../middleware/authMiddleware");
const rekomendasiController = require("../controllers/rekomendasiController");

router.get(
    "/rekomendasi/calon",
    authenticate,
    authorizeRoles("kasi"),
    rekomendasiController.getCalonPenerima,
);

router.post(
    "/rekomendasi",
    authenticate,
    authorizeRoles("kasi"),
    rekomendasiController.hitungRekomendasi,
);

module.exports = router;
