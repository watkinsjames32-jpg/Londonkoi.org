import { productFor, verify, sign, verifiedCapture, json } from "../lib/music.mjs";
// PayPal Capture Order Function
// This endpoint captures (completes) a PayPal order after user approval

function paypalBaseUrl() {
  const mode = Netlify.env.get("PAYPAL_MODE") || "sandbox";
  if (mode !== "sandbox" && mode !== "live") throw new Error("Invalid PAYPAL_MODE");
  return mode === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com";
}

async function getPayPalAccessToken() {
  const clientId = Netlify.env.get("PAYPAL_CLIENT_ID");
  const clientSecret = Netlify.env.get("PAYPAL_CLIENT_SECRET");
  if (!clientId || !clientSecret) {
    throw new Error("PayPal credentials not configured");
  }

  const auth = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  const url = `${paypalBaseUrl()}/v1/oauth2/token`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Authorization": `Basic ${auth}`,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: "grant_type=client_credentials"
  });

  if (!response.ok) {
    throw new Error(`PayPal auth failed: ${response.statusText}`);
  }

  const data = await response.json();
  return data.access_token;
}

export default async (request) => {
  if (request.method !== "POST") return json({error:"Method not allowed"},405);
  try {
    const { orderId, checkoutProof } = await request.json();
    const proof = verify("checkout", checkoutProof);
    if (!proof || proof.orderId !== orderId || !productFor(proof.productId) || !/^[A-Z0-9-]{10,40}$/i.test(orderId)) {
      return json({ error: "This checkout session could not be verified. Please contact the store if you already paid." }, 403);
    }
    const accessToken = await getPayPalAccessToken();
    const url = paypalBaseUrl() + "/v2/checkout/orders/" + encodeURIComponent(orderId);
    const headers = { Authorization: "Bearer " + accessToken, "Content-Type": "application/json" };
    // Read first to make returning to the confirmation page safe after capture.
    const read = async () => {
      const result = await fetch(url, {headers});
      if (!result.ok) throw new Error("PayPal order lookup failed");
      return result.json();
    };
    let order = await read();
    if (order.status === "APPROVED") {
      const result = await fetch(url + "/capture", {
        method: "POST", headers: { ...headers, "PayPal-Request-Id": "lk-" + orderId }, body: "{}"
      });
      // Always re-read the order; a concurrent capture may already have succeeded.
      order = await read();
      if (!result.ok && order.status !== "COMPLETED") return json({error:"Payment capture could not be confirmed. Retry this page, not checkout."}, 409);
    }
    const capture = verifiedCapture(order, orderId, proof.productId);
    if (!capture) return json({error:"Payment has not been verified as completed. Retry this page or contact the store."}, 409);
    const product = productFor(proof.productId);
    const downloadToken = product.file ? sign("download", { orderId, productId: proof.productId, captureId: capture.id }, 24 * 60 * 60 * 1000) : null;
    return json({success:true, orderId, status:"COMPLETED", amount:product.price, payer:order.payer?.email_address, productName:product.name, downloadToken});
  } catch (error) {
    console.error("PayPal order verification failed", error.message);
    return json({error:"Payment verification unavailable. Please retry this page before purchasing again."}, 503);
  }
};
export const config = { path: "/api/paypal-capture-order", method: ["POST"] };
