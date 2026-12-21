require("dotenv").config();

const readline = require("node:readline/promises");
const { stdin, stdout } = require("node:process");
const mongoose = require("mongoose");
const User = require("../models/User");

const normalizeEmail = (email) => email.trim().toLowerCase();

const isValidEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

const promptPasswordHidden = (label) =>
  new Promise((resolve, reject) => {
    stdout.write(`${label}: `);

    if (!stdin.isTTY) {
      reject(new Error("Password input requires an interactive terminal."));
      return;
    }

    stdin.setEncoding("utf8");
    stdin.setRawMode(true);
    stdin.resume();

    let password = "";

    const cleanup = () => {
      stdin.removeListener("data", onData);
      if (stdin.isTTY) stdin.setRawMode(false);
      stdin.pause();
    };

    const onData = (character) => {
      if (character === "\u0003") {
        cleanup();
        reject(new Error("Cancelled by user."));
        return;
      }

      if (character === "\r" || character === "\n") {
        cleanup();
        stdout.write("\n");
        resolve(password);
        return;
      }

      if (character === "\u0008" || character === "\u007f") {
        password = password.slice(0, -1);
        return;
      }

      if (character.charCodeAt(0) >= 32) {
        password += character;
      }
    };

    stdin.on("data", onData);
  });

const main = async () => {
  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is not configured.");
  }

  const rl = readline.createInterface({ input: stdin, output: stdout });

  try {
    const emailAnswer = await rl.question("Admin email: ");
    const email = normalizeEmail(emailAnswer);
    rl.close();

    if (!isValidEmail(email) || email.length > 254) {
      throw new Error("A valid admin email is required.");
    }

    const password = await promptPasswordHidden("New admin password");
    if (password.length < 8 || password.length > 72) {
      throw new Error("Password must be between 8 and 72 characters.");
    }

    await mongoose.connect(process.env.MONGO_URI);

    const admin = await User.findOne({ email }).select("+password");
    if (!admin) {
      throw new Error("No account exists for that email.");
    }
    if (admin.role !== "ADMIN") {
      throw new Error("The account for that email is not an admin account.");
    }

    admin.password = password;
    await admin.save();

    console.log("Admin password reset successfully.");
  } catch (error) {
    if (error instanceof mongoose.Error.MongooseServerSelectionError) {
      console.error("Could not connect to MongoDB.");
    } else if (error && error.code === 11000) {
      console.error("The account could not be updated because of a duplicate key.");
    } else {
      console.error(error.message || "Unable to reset admin password.");
    }
    process.exitCode = 1;
  } finally {
    rl.close();
    await mongoose.disconnect();
  }
};

main();
