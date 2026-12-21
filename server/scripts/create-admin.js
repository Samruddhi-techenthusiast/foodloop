require("dotenv").config();

const readline = require("node:readline/promises");
const { stdin, stdout } = require("node:process");
const mongoose = require("mongoose");
const User = require("../models/User");

const normalizeEmail = (email) => email.trim().toLowerCase();

const isValidEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

const prompt = async (rl, label) => {
  const answer = await rl.question(`${label}: `);
  return answer.trim();
};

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

    const cleanup = () => {
      stdin.removeListener("data", onData);
      if (stdin.isTTY) stdin.setRawMode(false);
      stdin.pause();
    };

    stdin.on("data", onData);
  });

const main = async () => {
  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is not configured.");
  }

  const rl = readline.createInterface({ input: stdin, output: stdout });

  try {
    const name = await prompt(rl, "Admin name");
    const email = normalizeEmail(await prompt(rl, "Admin email"));
    const phone = await prompt(rl, "Admin phone");

    rl.close();

    if (name.length < 2 || name.length > 100) {
      throw new Error("Admin name must be between 2 and 100 characters.");
    }
    if (!isValidEmail(email) || email.length > 254) {
      throw new Error("A valid admin email is required.");
    }
    if (phone.length < 7 || phone.length > 32) {
      throw new Error("Admin phone must be between 7 and 32 characters.");
    }

    const password = await promptPasswordHidden("Admin password");
    if (password.length < 8 || password.length > 72) {
      throw new Error("Admin password must be between 8 and 72 characters.");
    }

    await mongoose.connect(process.env.MONGO_URI);

    const existingAdmin = await User.exists({ role: "ADMIN" });
    if (existingAdmin) {
      throw new Error("An admin account already exists.");
    }

    await User.create({
      name,
      email,
      phone,
      password,
      role: "ADMIN",
      isVerified: true,
      verificationStatus: "APPROVED",
    });

    console.log("Admin account created successfully.");
  } catch (error) {
    if (error && error.code === 11000) {
      console.error("An account with that email already exists.");
    } else if (error instanceof mongoose.Error.MongooseServerSelectionError) {
      console.error("Could not connect to MongoDB.");
    } else {
      console.error(error.message || "Unable to create admin account.");
    }
    process.exitCode = 1;
  } finally {
    rl.close();
    await mongoose.disconnect();
  }
};

main();
