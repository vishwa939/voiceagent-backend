import mongoose from "mongoose";
import { ORDER_STATUS } from "../../core/config/constants.js";

const orderSchema = new mongoose.Schema(
  {
    orderId: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
    },
    customerName: {
      type: String,
      required: true,
      trim: true,
    },
    phoneLast4: {
      type: String,
      required: true,
      trim: true,
      match: /^\d{4}$/,
    },
    item: {
      type: String,
      required: true,
      trim: true,
    },
    value: {
      type: Number,
      required: true,
      min: 0,
    },
    paymentMethod: {
      type: String,
      enum: ["Prepaid", "COD"],
      required: true,
    },
    status: {
      type: String,
      enum: Object.values(ORDER_STATUS),
      required: true,
    },
    notes: {
      type: String,
      default: "",
      trim: true,
    },
    deliveredDaysAgo: {
      type: Number,
      default: null,
    },
  },
  { timestamps: true }
);

export const Order = mongoose.model("Order", orderSchema);
