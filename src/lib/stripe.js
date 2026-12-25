import Stripe from "stripe";
import { HttpError } from "./http-error.js";

let client = null;

export function getStripe() {
  if (!process.env.STRIPE_SECRET_KEY) {
    throw new HttpError(503, "Online payment is not set up yet. Please try again later.");
  }

  client ??= new Stripe(process.env.STRIPE_SECRET_KEY);
  return client;
}
