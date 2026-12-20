const express = require("express");
const {
  acceptRequest,
  cancelRequest,
  collectRequest,
  createRequest,
  getDonationRequests,
  getMyRequests,
  rejectRequest,
} = require("../controllers/requestController");
const authenticate = require("../middleware/authMiddleware");
const authorizeRoles = require("../middleware/roleMiddleware");
const {
  createRequestValidator,
  donationIdValidator,
  requestIdValidator,
} = require("../validators/requestValidators");

const router = express.Router();
const recipientOnly = [authenticate, authorizeRoles("RECIPIENT")];
const donorOnly = [authenticate, authorizeRoles("DONOR")];

router.post("/", recipientOnly, createRequestValidator, createRequest);
router.get("/my", recipientOnly, getMyRequests);
router.get(
  "/donation/:donationId",
  donorOnly,
  donationIdValidator,
  getDonationRequests
);
router.patch("/:id/accept", donorOnly, requestIdValidator, acceptRequest);
router.patch("/:id/reject", donorOnly, requestIdValidator, rejectRequest);
router.patch("/:id/cancel", recipientOnly, requestIdValidator, cancelRequest);
router.patch("/:id/collect", donorOnly, requestIdValidator, collectRequest);

module.exports = router;
