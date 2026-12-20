const express = require("express");
const {
  cancelDonation,
  getDashboardStats,
  getPendingRecipients,
  listDonations,
  listUsers,
  setRecipientVerification,
  updateUserStatus,
} = require("../controllers/adminController");
const authenticate = require("../middleware/authMiddleware");
const authorizeRoles = require("../middleware/roleMiddleware");
const {
  adminIdValidator,
  donationListValidator,
  recipientVerificationValidator,
  userListValidator,
  userStatusValidator,
} = require("../validators/adminValidators");

const router = express.Router();
const adminOnly = [authenticate, authorizeRoles("ADMIN")];

router.get("/dashboard", adminOnly, getDashboardStats);
router.get("/recipients/pending", adminOnly, getPendingRecipients);
router.patch(
  "/recipients/:id/verification",
  adminOnly,
  adminIdValidator,
  recipientVerificationValidator,
  setRecipientVerification
);
router.get("/users", adminOnly, userListValidator, listUsers);
router.patch(
  "/users/:id/status",
  adminOnly,
  adminIdValidator,
  userStatusValidator,
  updateUserStatus
);
router.get("/donations", adminOnly, donationListValidator, listDonations);
router.patch(
  "/donations/:id/cancel",
  adminOnly,
  adminIdValidator,
  cancelDonation
);

module.exports = router;
