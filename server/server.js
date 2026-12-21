
require("dotenv").config();

const app = require("./app");
const connectDB = require("./config/db");

const PORT = process.env.PORT || 5000;

const validateEnvironment = () => {
  const missing = ["MONGO_URI", "JWT_SECRET"].filter(
    (name) => !process.env[name]
  );

  if (missing.length > 0) {
    throw new Error("Required environment configuration is missing.");
  }
};

const startServer = async () => {
  try {
    validateEnvironment();
    await connectDB();

    app.listen(PORT, () => {
      console.log(`FoodLoop server running on port ${PORT}`);
    });
  } catch (error) {
    console.error("Server startup failed:", error.message);
    process.exit(1);
  }
};

startServer();
