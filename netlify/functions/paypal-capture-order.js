import { json, accessToken, paypal, verify, validOrderId, orderDetails, completedCapture, sign, musicStore } from "../lib/checkout.mjs";

export default async function handler(req) {
  if(req.method!=="POST") return json({error:"Method not allowed"},405);
  try {
    const {orderId,state}=await req.json();
    const checkout=verify(state,"checkout");
    if(!validOrderId(orderId)||!checkout) return json({error:"Invalid or expired checkout. Do not pay again if already charged."},400);
    const access=await accessToken(), path="/v2/checkout/orders/"+encodeURIComponent(orderId);
    let response=await paypal(access,path);
    if(!response.ok) return json({error:"Could not verify PayPal order"},502);
    let order=await response.json();
    let details=orderDetails(order,checkout.state);
    if(!details) return json({error:"Order does not match this checkout"},403);
    if(order.status==="APPROVED") {
      if(details.product.file && !(await musicStore().getMetadata(details.product.file))) return json({error:"Music temporarily unavailable. Payment has not been captured."},503);
      // A stable request ID prevents duplicate capture on retry.
      response=await paypal(access,path+"/capture","POST",{},orderId+"-capture");
      // Re-read authoritative order even if the capture request timed out or was repeated.
      response=await paypal(access,path);
      if(!response.ok) return json({error:"Payment verification unavailable. Please retry this page, not checkout."},502);
      order=await response.json();
      details=orderDetails(order,checkout.state);
    }
    const paid=completedCapture(order,details);
    if(!paid) return json({error:"Payment not confirmed. If charged, retry this page instead of paying again."},409);
    let downloadUrl=null;
    if(details.product.file) {
      const ticket=sign({purpose:"download",orderId,productId:details.productId,captureId:paid.id,state:checkout.state,exp:Date.now()+24*60*60*1000});
      downloadUrl="/api/music-download?ticket="+encodeURIComponent(ticket);
    }
    return json({success:true,orderId,status:"COMPLETED",amount:paid.amount.value,product:details.product.name,downloadUrl});
  }catch(e){console.error("Capture order:",e.message);return json({error:"Payment verification unavailable. Retry this page; do not pay twice."},503);}
}
export const config={path:"/api/paypal-capture-order",method:"POST"};
