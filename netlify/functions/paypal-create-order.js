import { randomBytes } from "node:crypto";
import { products as PRODUCTS, access as getPayPalAccessToken, base as paypalBaseUrl, asset, sign } from "../lib/paypal.mjs";
export default async (request) => {
  if (request.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { "Content-Type": "application/json" }
    });
  }

  try {
    const { productId } = await request.json();
    const quantity = 1;

    if (!productId || !Object.hasOwn(PRODUCTS, productId)) {
      return new Response(JSON.stringify({ error: "Invalid product ID" }), {
        status: 400,
        headers: { "Content-Type": "application/json" }
      });
    }

    const product = PRODUCTS[productId];
    if (product.file) { asset(product); sign("configuration-check"); }
    const nonce = randomBytes(32).toString("hex");
    const totalPrice = (parseFloat(product.price) * quantity).toFixed(2);

    const accessToken = await getPayPalAccessToken();
    const createOrderResponse = await fetch(`${paypalBaseUrl()}/v2/checkout/orders`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        intent: "CAPTURE",
        purchase_units: [
          {
            amount: {
              currency_code: "USD",
              value: totalPrice,
              breakdown: {
                item_total: {
                  currency_code: "USD",
                  value: totalPrice
                }
              }
            },
            items: [
              {
                name: product.name,
                description: product.description,
                quantity: String(quantity),
                unit_amount: {
                  currency_code: "USD",
                  value: product.price
                }
              }
            ],
            custom_id: JSON.stringify({
              productId,
              nonceHash: sign(nonce)
            })
          }
        ],
        application_context: {
          return_url: "https://londonkoi.org/payment-success.html",
          cancel_url: "https://londonkoi.org/#music",
          user_action: "PAY"
        }
      })
    });

    if (!createOrderResponse.ok) {
      const error = await createOrderResponse.json();
      console.error("PayPal create order failed:", error);
      return new Response(JSON.stringify({ error: "Failed to create PayPal order" }), {
        status: 400,
        headers: { "Content-Type": "application/json" }
      });
    }

    const orderData = await createOrderResponse.json();
    const approvalLink = orderData.links?.find((link) => link.rel === "approve");

    if (!approvalLink?.href || !orderData.id) throw new Error("PayPal approval link missing");

    return new Response(JSON.stringify({
      success: true,
      orderId: orderData.id,
      approvalUrl: approvalLink?.href
    }), {
      status: 200,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "Set-Cookie": `lk_order_${orderData.id}=${nonce}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=86400` }
    });
  } catch (error) {
    console.error("PayPal create order error:", error);
    return new Response(JSON.stringify({ error: error.message === "PayPal credentials not configured" ? "PayPal credentials not configured" : "PayPal checkout unavailable" }), {
      status: 500,
      headers: { "Content-Type": "application/json" }
    });
  }
};

export const config = { path: "/api/paypal-create-order", method: ["POST"] };
