import { json, verify, validOrderId, productFor, accessToken, paypal, orderDetails, completedCapture, musicStore } from "../lib/checkout.mjs";

export default async function handler(req) {
  try {
    if(req.method!=="GET") return json({error:"Method not allowed"},405);
    const ticket=verify(new URL(req.url).searchParams.get("ticket"),"download");
    if(!ticket||!validOrderId(ticket.orderId)||!productFor(ticket.productId)?.file) return json({error:"Invalid or expired download link"},403);
    const access=await accessToken();
    const response=await paypal(access,"/v2/checkout/orders/"+encodeURIComponent(ticket.orderId));
    if(!response.ok) return json({error:"Unable to verify purchase"},502);
    const order=await response.json(), details=orderDetails(order,ticket.state);
    const paid=completedCapture(order,details);
    if(!paid||paid.id!==ticket.captureId||details.productId!==ticket.productId) return json({error:"Payment not confirmed"},403);
    const entry=await musicStore().getWithMetadata(details.product.file,{type:"stream"});
    if(!entry?.data) return json({error:"Music unavailable. Please contact the store with your order ID."},503);
    return new Response(entry.data,{headers:{"Content-Type":"audio/mpeg","Content-Disposition":'attachment; filename="'+details.product.file+'"',"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"}});
  }catch(e){console.error("Music download:",e.message);return json({error:"Unable to download right now. Please try again."},503);}
}
export const config={path:"/api/music-download",method:"GET"};
