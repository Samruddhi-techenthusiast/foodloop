
require("dotenv").config();

const mongoose = require("mongoose");
const User = require("../models/User");

async function findAdmin() {
  try {
    await mongoose.connect(process.env.MONGO_URI);

    const admins = await User.find(
      { role: "ADMIN" },
      { name: 1, email: 1, role: 1, isActive: 1 }
    ).lean();

    if (admins.length === 0) {
      console.log("No admin accounts found.");
    } else {
      console.log("Existing admin accounts:");

      admins.forEach((admin) => {
        console.log({
          name: admin.name,
          email: admin.email,
          role: admin.role,
          isActive: admin.isActive
        });
      });
    }
  } catch (error) {
    console.error(error.message);
  } finally {
    await mongoose.disconnect();
  }
}

findAdmin();
