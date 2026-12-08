import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { getStore } from "@netlify/blobs";

export const PRODUCTS = Object.freeze({
  facetime_remix: { name: "FaceTime Remix", price: "1.50", file: "facetime-remix.mp3" },
  ride_the_wave: { name: "Ride The Wave", price: "9.99", file: "ride-the-wave.mp3" },
  be_great: { name: "Be Great", price: "7.99", file: "be-great.mp3" },
  london_koi_tee: { name: "Koi Ware T-Shirt", price: "24.99" }
});
export function productFor(id) { return Object.hasOwn(PRODUCTS, id) ? PRODUCTS[id] : null; }
export function env(key) { return Netlify.env.get(key); }
export function musicStore() { return getStore({name:"paid-music",consistency:"strong"}); }
export function json(body, status=200) { return Response.json(body,{status,headers:{"Cache-Control":"no-store","Referrer-Policy":"no-referrer"}}); }
export function apiBase() {
  const mode=env("PAYPAL_MODE");
  if (!["sandbox","live"].includes(mode)) throw Error("PAYPAL_MODE must be configured");
  return mode==="live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com";
}
export async function accessToken() {
  const id=env("PAYPAL_CLIENT_ID"), secret=env("PAYPAL_CLIENT_SECRET");
  if (!id || !secret) throw Error("PayPal credentials not configured");
  const res=await fetch(apiBase()+"/v1/oauth2/token",{method:"POST",headers:{Authorization:"Basic "+Buffer.from(id+":"+secret).toString("base64"),"Content-Type":"application/x-www-form-urlencoded"},body:"grant_type=client_credentials"});
  if (!res.ok) throw Error("PayPal authentication failed");
  return (await res.json()).access_token;
}
export async function paypal(token,path,method="GET",body,requestId) {
  const headers={Authorization:"Bearer "+token,"Content-Type":"application/json",Prefer:"return=representation"};
  if(requestId) headers["PayPal-Request-Id"]=requestId;
  return fetch(apiBase()+path,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)})});
}
export function nonce(){return randomBytes(24).toString("hex");}
export function validOrderId(id){return typeof id==="string" && /^[A-Z0-9-]{10,40}$/i.test(id);}
export function sign(payload) {
  const secret=env("MUSIC_DOWNLOAD_SECRET") || env("PAYPAL_CLIENT_SECRET");
  if(!secret) throw Error("Download signing key not configured");
  const data=Buffer.from(JSON.stringify(payload)).toString("base64url");
  const mac=createHmac("sha256",secret).update("londonkoi-v1:"+data).digest("base64url");
  return data+"."+mac;
}
export function verify(token,purpose) {
  try {
    if(typeof token!=="string" || token.length>2048) return null;
    const [data,mac,...extra]=token.split(".");
    if(!data||!mac||extra.length) return null;
    const payload=JSON.parse(Buffer.from(data,"base64url").toString());
    const expected=sign(payload).split(".")[1];
    const a=Buffer.from(mac), b=Buffer.from(expected);
    if(a.length!==b.length||!timingSafeEqual(a,b)||payload.purpose!==purpose||!Number.isSafeInteger(payload.exp)||payload.exp<=Date.now()) return null;
    return payload;
  }catch{return null;}
}
export function orderDetails(order,state) {
  if(order?.purchase_units?.length!==1) return null;
  const unit=order.purchase_units[0];
  const productId=unit.reference_id, product=productFor(productId);
  if(!product || unit.custom_id!==state || unit.amount?.currency_code!=="USD" || unit.amount?.value!==product.price) return null;
  return {unit,productId,product};
}
export function completedCapture(order, details) {
  const captures=details?.unit?.payments?.captures;
  if(order.status!=="COMPLETED" || captures?.length!==1) return null;
  const c=captures[0];
  return c.status==="COMPLETED" && c.amount?.currency_code==="USD" && c.amount?.value===details.product.price && typeof c.id==="string" ? c : null;
}
