import { verify, productFor, musicStore, json } from "../lib/music.mjs";
export default async (request) => {
  if (request.method !== "POST") return json({error:"Method not allowed"},405);
  try {
    const form = await request.formData();
    const grant = verify("download", form.get("token"));
    const product = grant && productFor(grant.productId);
    if (!product?.file) return json({error:"Download permission is invalid or expired. Reopen your payment confirmation."},403);
    const stream = await musicStore().get(product.file, {type:"stream"});
    if (!stream) return json({error:"Your payment was confirmed, but the file is temporarily unavailable. Contact the store with your order number."},503);
    return new Response(stream, {headers:{
      "Content-Type":"audio/mpeg",
      "Content-Disposition":'attachment; filename="London-Koi-' + product.file + '"',
      "Cache-Control":"private, no-store",
      "X-Content-Type-Options":"nosniff",
      "Referrer-Policy":"no-referrer"
    }});
  } catch (error) {
    console.error("Music download failed", error.message);
    return json({error:"Download temporarily unavailable. Please retry the confirmation page."},503);
  }
};
export const config = { path: "/api/music-download", method:["POST"] };
