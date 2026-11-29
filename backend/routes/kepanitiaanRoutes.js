const express = require("express");
const controller = require("../controllers/kepanitiaanController");

const router = express.Router();

// Jalur anggota (harus sebelum /kepanitiaan/:id)
router.get("/kepanitiaan/saya", controller.daftarSaya);
router.get("/kepanitiaan/saya/jumlah-menunggu", controller.jumlahMenunggu);
router.get("/kepanitiaan/saya/:id/berkas", controller.berkasSaya);
router.get("/kepanitiaan/saya/:id/tugas", controller.tugasSaya);
router.post("/kepanitiaan/saya/:id/tugas", controller.buatTugas);
router.patch("/kepanitiaan/saya/:id/tugas/:idTugas/progres", controller.updateProgresTugas);
router.get("/kepanitiaan/saya/:id", controller.detailSaya);
router.patch("/kepanitiaan/saya/:id/respons", controller.responSaya);

// Jalur Superadmin dan Dekan
router.get("/kepanitiaan", controller.list);
router.get("/kepanitiaan/calon-anggota", controller.calonAnggota); // harus sebelum /:id
router.get("/kepanitiaan/:id/berkas", controller.berkas);
router.get("/kepanitiaan/:id/tugas", controller.tugasPantau);
router.get("/kepanitiaan/:id", controller.detail);
router.post("/kepanitiaan", controller.create);

module.exports = router;