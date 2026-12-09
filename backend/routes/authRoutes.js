const express = require("express");
const { login, changePassword, requestPasswordReset } = require("../controllers/authController");

const router = express.Router();

router.post("/login", login);
router.post("/change-password", changePassword);
router.post("/forgot-password", requestPasswordReset);

module.exports = router;
