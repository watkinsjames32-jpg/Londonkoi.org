import { access, base, sign, equal, verifiedProduct, products, json, asset } from '../lib/paypal.mjs';
export default async request => {
  if(request.method!=='POST') return json({error:'Method not allowed'},405);
  try {
    const {orderId}=await request.json();
    if(typeof orderId!=='string'||! /^[A-Z0-9-]{10,40}$/i.test(orderId)) return json({error:'Invalid order'},400);
    const nonce=request.headers.get('cookie')?.split(';').map(v=>v.trim()).find(v=>v.startsWith('lk_order_'+orderId+'='))?.split('=')[1];
    if(!nonce || !/^[a-f0-9]{64}$/.test(nonce)) return json({error:'Order session missing'},403);
    const token=await access(), url=base()+'/v2/checkout/orders/'+encodeURIComponent(orderId);
    const headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
    const lookup=await fetch(url,{headers});
    if(!lookup.ok) return json({error:'Order verification failed'},400);
    let order=await lookup.json(), meta;
    try {meta=JSON.parse(order.purchase_units[0].custom_id);} catch {return json({error:'Invalid order metadata'},400);}
    if(!equal(meta.nonceHash,sign(nonce)) || !Object.hasOwn(products,meta.productId)) return json({error:'Order session mismatch'},403);
    if(order.status==='APPROVED') {
      const r=await fetch(url+'/capture',{method:'POST',headers:{...headers,'PayPal-Request-Id':orderId}});
      if(!r.ok) return json({error:'Payment capture failed'},400);
      order=await r.json();
    }
    const id=verifiedProduct(order);
    if(!id || id!==meta.productId) return json({error:'Payment not verified'},400);
    const p=products[id];
    let downloadUrl=null;
    if(p.file) {
      asset(p);
      const expires=Date.now()+15*60*1000;
      const payload=orderId+'.'+id+'.'+expires;
      downloadUrl='/api/music-download?token='+encodeURIComponent(payload+'.'+sign(payload+'.'+nonce));
    }
    return json({success:true,orderId,status:'COMPLETED',amount:p.price,downloadUrl});
  } catch(e) { console.error('Payment verification:',e.message); return json({error:'Payment verification unavailable'},500); }
};
export const config={path:'/api/paypal-capture-order',method:['POST']};
