const express = require("express");
const {
  getCurrentUser,
  login,
  logout,
  register,
} = require("../controllers/authController");
const authenticate = require("../middleware/authMiddleware");
const { loginValidator, registerValidator } = require("../validators/authValidators");

const router = express.Router();

router.post("/register", registerValidator, register);
router.post("/login", loginValidator, login);
router.post("/logout", logout);
router.get("/me", authenticate, getCurrentUser);

module.exports = router;
