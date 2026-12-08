import { asset, products, sign, equal, json } from '../lib/paypal.mjs';
export default async request => {
  try {
    const token=new URL(request.url).searchParams.get('token')||'';
    const [order,id,expires,signature,...rest]=token.split('.');
    if(rest.length || !/^[A-Z0-9-]{10,40}$/i.test(order||'') || !Object.hasOwn(products,id) || !products[id].file || !/^\d{13}$/.test(expires||'') || Number(expires)<Date.now()) return json({error:'Invalid or expired download'},403);
    const nonce=request.headers.get('cookie')?.split(';').map(v=>v.trim()).find(v=>v.startsWith('lk_order_'+order+'='))?.split('=')[1];
    if(!nonce || !equal(signature,sign(order+'.'+id+'.'+expires+'.'+nonce))) return json({error:'Invalid download authorization'},403);
    const p=products[id], upstream=await fetch(asset(p),{redirect:'error'});
    if(!upstream.ok || !upstream.body) return json({error:'Download unavailable'},502);
    return new Response(upstream.body,{headers:{'Content-Type':'audio/mpeg','Content-Disposition':'attachment; filename="'+p.file+'"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
  } catch {return json({error:'Download unavailable'},502);}
};
export const config={path:'/api/music-download',method:['GET']};
