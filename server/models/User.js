const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");

const USER_ROLES = ["DONOR", "RECIPIENT", "ADMIN"];

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 100,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    password: {
      type: String,
      required: true,
      minlength: 8,
      select: false,
    },
    phone: {
      type: String,
      required: true,
      trim: true,
      maxlength: 32,
    },
    role: {
      type: String,
      required: true,
      enum: USER_ROLES,
    },
    isVerified: {
      type: Boolean,
      default: false,
    },
    verificationStatus: {
      type: String,
      enum: ["PENDING", "APPROVED", "REJECTED", null],
      default: function verificationStatusDefault() {
        return this.role === "RECIPIENT" ? "PENDING" : null;
      },
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (document, result) => {
        delete result.password;
        delete result.__v;
        return result;
      },
    },
    toObject: {
      transform: (document, result) => {
        delete result.password;
        delete result.__v;
        return result;
      },
    },
  }
);

userSchema.pre("save", async function hashPassword() {
  if (this.isModified("password")) {
    this.password = await bcrypt.hash(this.password, 12);
  }
});

userSchema.methods.comparePassword = function comparePassword(candidate) {
  return bcrypt.compare(candidate, this.password);
};

module.exports = mongoose.model("User", userSchema);
module.exports.USER_ROLES = USER_ROLES;
