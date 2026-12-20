
const mongoose = require("mongoose");

const connectDB = async () => {
  try {
    const connection = await mongoose.connect(process.env.MONGO_URI);

    console.log(`MongoDB connected: ${connection.connection.host}`);

    // Check whether MongoDB supports transactions
    const admin = connection.connection.db.admin();
    const hello = await admin.command({ hello: 1 });

    const supportsTransactions = Boolean(
      hello.setName || hello.msg === "isdbgrid"
    );

    console.log(
      `MongoDB transactions: ${
        supportsTransactions ? "SUPPORTED" : "NOT SUPPORTED"
      }`
    );

    return supportsTransactions;
  } catch (error) {
    console.error("MongoDB connection failed:", error.message);
    process.exit(1);
  }
};

module.exports = connectDB;
