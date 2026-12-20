const express = require("express");
const {
  browseDonations,
  cancelDonation,
  createDonation,
  listMyDonations,
  updateDonation,
} = require("../controllers/donationController");
const authenticate = require("../middleware/authMiddleware");
const authorizeRoles = require("../middleware/roleMiddleware");
const {
  browseDonationValidator,
  createDonationValidator,
  donationIdValidator,
  updateDonationValidator,
} = require("../validators/donationValidators");

const router = express.Router();
const donorOnly = [authenticate, authorizeRoles("DONOR")];

router.get("/", browseDonationValidator, browseDonations);
router.get("/mine", donorOnly, browseDonationValidator, listMyDonations);
router.post("/", donorOnly, createDonationValidator, createDonation);
router.patch("/:id", donorOnly, donationIdValidator, updateDonationValidator, updateDonation);
router.delete("/:id", donorOnly, donationIdValidator, cancelDonation);

module.exports = router;
