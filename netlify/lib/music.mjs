import { createHmac, timingSafeEqual } from "node:crypto";
import { getStore } from "@netlify/blobs";

export const PRODUCTS = Object.freeze({
  facetime_remix: { name: "FaceTime Remix", price: "4.99", description: "Digital track", file: "facetime-remix.mp3" },
  ride_the_wave: { name: "Ride the Wave", price: "9.99", description: "Digital track", file: "ride-the-wave.mp3" },
  be_great: { name: "Be Great", price: "7.99", description: "Digital track", file: "be-great.mp3" },
  london_koi_tee: { name: "Koi Ware T-Shirt", price: "24.99", description: "Official London Koi merchandise" }
});
export function productFor(id) {
  return typeof id === "string" && Object.hasOwn(PRODUCTS, id) ? PRODUCTS[id] : null;
}
export function mode() {
  const value = Netlify.env.get("PAYPAL_MODE") || "sandbox";
  if (!["sandbox", "live"].includes(value)) throw new Error("Invalid PAYPAL_MODE");
  return value;
}
export function musicStore() {
  return getStore({ name: mode() === "live" ? "lk-music-private" : "lk-music-sandbox", consistency: "strong" });
}
export function json(value, status = 200) {
  return Response.json(value, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" } });
}
export function sign(kind, fields, lifetime) {
  const secret = Netlify.env.get("PAYPAL_CLIENT_SECRET");
  if (!secret) throw new Error("PayPal credentials not configured");
  const payload = Buffer.from(JSON.stringify({ ...fields, kind, mode: mode(), exp: Date.now() + lifetime })).toString("base64url");
  return payload + "." + createHmac("sha256", secret).update("londonkoi:music:v1:" + payload).digest("base64url");
}
export function verify(kind, token) {
  if (typeof token !== "string" || token.length > 2048 || !/^[\w-]+\.[\w-]+$/.test(token)) return null;
  const secret = Netlify.env.get("PAYPAL_CLIENT_SECRET");
  if (!secret) return null;
  const [payload, signature] = token.split(".");
  const expected = createHmac("sha256", secret).update("londonkoi:music:v1:" + payload).digest();
  const actual = Buffer.from(signature, "base64url");
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  try {
    const value = JSON.parse(Buffer.from(payload, "base64url").toString());
    return value.kind === kind && value.mode === mode() && Number.isFinite(value.exp) && value.exp > Date.now() ? value : null;
  } catch { return null; }
}
export function verifiedCapture(order, id, productId) {
  const product = productFor(productId);
  const unit = order.purchase_units?.[0];
  const captures = unit?.payments?.captures;
  let custom;
  try { custom = JSON.parse(unit?.custom_id); } catch { return null; }
  const capture = captures?.[0];
  return product && order.id === id && order.status === "COMPLETED" && order.purchase_units.length === 1 &&
    custom?.store === "londonkoi-v1" && custom.productId === productId && captures?.length === 1 &&
    capture?.status === "COMPLETED" && typeof capture.id === "string" &&
    capture.amount?.currency_code === "USD" && capture.amount?.value === product.price &&
    unit.amount?.currency_code === "USD" && unit.amount?.value === product.price ? capture : null;
}
