import { productFor, json, musicStore, accessToken, paypal, nonce, sign, env } from "../lib/checkout.mjs";

export default async function handler(req) {
  if(req.method!=="POST") return json({error:"Method not allowed"},405);
  try {
    const {productId}=await req.json();
    const product=typeof productId==="string" && productFor(productId);
    if(!product) return json({error:"Invalid product"},400);
    // Never accept a music payment unless the full private MP3 is available.
    if(product.file && !(await musicStore().getMetadata(product.file))) return json({error:"This download is not available yet. Please check back soon."},503);
    const state=nonce();
    const token=sign({purpose:"checkout",state,exp:Date.now()+24*60*60*1000});
    const access=await accessToken();
    const amount={currency_code:"USD",value:product.price};
    const configuredOrigin=env("PAYPAL_RETURN_ORIGIN");
    const origin=env("PAYPAL_MODE")==="sandbox"&&configuredOrigin ? new URL(configuredOrigin).origin : "https://londonkoi.org";
    if(!origin.startsWith("https://")) throw Error("Return origin must use HTTPS");
    const response=await paypal(access,"/v2/checkout/orders","POST",{
      intent:"CAPTURE",
      purchase_units:[{reference_id:productId,custom_id:state,amount:{...amount,breakdown:{item_total:amount}},items:[{name:product.name,quantity:"1",unit_amount:amount,category:product.file?"DIGITAL_GOODS":"PHYSICAL_GOODS"}]}],
      payment_source:{paypal:{experience_context:{return_url:origin+"/payment-success.html?state="+encodeURIComponent(token),cancel_url:origin+"/#music",user_action:"PAY_NOW",shipping_preference:product.file?"NO_SHIPPING":"GET_FROM_FILE"}}}
    });
    if(!response.ok) return json({error:"Unable to create PayPal order"},502);
    const order=await response.json();
    const approval=order.links?.find(link=>["payer-action","approve"].includes(link.rel))?.href;
    if(!approval||!order.id) throw Error("Approval link missing");
    return json({success:true,orderId:order.id,approvalUrl:approval});
  } catch(e){console.error("Create order:",e.message);return json({error:"PayPal checkout unavailable"},503);}
}
export const config={path:"/api/paypal-create-order",method:"POST"};
