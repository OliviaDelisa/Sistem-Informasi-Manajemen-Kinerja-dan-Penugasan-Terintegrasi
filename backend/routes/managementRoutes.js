const express = require("express");
const controller = require("../controllers/managementController");
const { authenticate, authorizeRoles } = require("../middleware/authMiddleware");

const router = express.Router();
const superadminOnly = authorizeRoles("superadmin");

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
router.put("/tupoksi/:id", controller.updateTupoksi);
router.patch("/tupoksi/:id/status", controller.setTupoksiActive);
router.get("/dashboard-summary", controller.getDashboardSummary);
router.get("/presensi", controller.listPresensi);
router.get("/presensi/pegawai/:nomorPegawai", controller.getPresensiByEmployee);
router.post("/presensi/impor", controller.importPresensi);

module.exports = router;
