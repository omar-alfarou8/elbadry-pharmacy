import {createHash} from 'node:crypto';
export class OrderError extends Error{constructor(code,message){super(message);this.code=code;}}
export const fail=(code,message)=>{throw new OrderError(code,message);};
export const labels={new:'تم استلام الطلب',review:'بانتظار مراجعة الصيدلي',quoted:'بانتظار موافقة العميل',preparing:'جاري التجهيز',out_for_delivery:'خرج للتوصيل',done:'تم التسليم',cancelled:'تم الإلغاء'};
export const transitions={new:['preparing','cancelled'],review:['quoted','cancelled'],quoted:['review','cancelled'],preparing:['out_for_delivery','cancelled'],out_for_delivery:['done'],done:[],cancelled:[]};
export function transition(from,to,admin){
 if(!labels[to]||!transitions[from]?.includes(to))fail('failed-precondition','لا يمكن تغيير الطلب لهذه الحالة');
 if(!admin && !(to==='cancelled'&&['new','review','quoted'].includes(from)))fail('permission-denied','لا يمكن للعميل تغيير هذه الحالة');
}
export function text(v,max=200){return typeof v==='string'?v.trim().slice(0,max):'';}
export function phone(v){return text(v,30).replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/[\s()-]/g,'').replace(/^\+20/,'0');}
export function addressOf(input,verifiedPhone){
 const a={name:text(input?.name,100),phone:phone(input?.phone || verifiedPhone),address:text(input?.address,500),governorate:text(input?.zone,100)};
 if(a.name.split(/\s+/).length<3 || a.name.split(/\s+/).some(part=>!/[\p{L}]/u.test(part))||a.address.length<8||!/^01[0125]\d{8}$/.test(a.phone)||!a.governorate)fail('invalid-argument','بيانات العنوان أو رقم الموبايل غير مكتملة');
 return a;
}
export function requestId(v){if(typeof v!=='string'||! /^[a-zA-Z0-9_-]{16,100}$/.test(v))fail('invalid-argument','معرف الطلب غير صالح');return v;}
export function itemsOf(input){
 if(!Array.isArray(input)||!input.length||input.length>50)fail('invalid-argument','السلة يجب أن تحتوي من 1 إلى 50 منتجًا');
 const seen=new Set();
 return input.map(x=>{if(typeof x?.id!=='string'||!x.id||x.id.includes('/')||x.id.length>128||seen.has(x.id)||!Number.isSafeInteger(x.quantity)||x.quantity<1||x.quantity>10000)fail('invalid-argument','منتج أو كمية غير صالحة');seen.add(x.id);return{id:x.id,quantity:x.quantity};}).sort((a,b)=>a.id.localeCompare(b.id));
}
export function deliveryFee(settings,zone){
 const raw=settings?.fees?.[zone];
 if(raw===undefined||raw===null||raw==='')fail('failed-precondition','المنطقة غير متاحة للتوصيل');
 const fee=Number(raw);if(!Number.isFinite(fee)||fee<0)fail('failed-precondition','رسوم التوصيل غير صالحة');
 return Math.round(fee*100);
}
export function priceItems(items,products,categories,{prescriptionApproved=false}={}){
 return items.map(item=>{
 const p=products[item.id];if(!p||p.isActive===false)fail('failed-precondition','أحد المنتجات غير متاح');
 if(p.requiresPrescription&&!prescriptionApproved)fail('failed-precondition','المنتج يحتاج مراجعة روشتة');
 const stock=p.stock===null||p.stock===undefined||p.stock===''?null:Number(p.stock);
 const max=p.maxLimit===null||p.maxLimit===undefined||p.maxLimit===''?null:Number(p.maxLimit);
 if(stock!==null&&(!Number.isInteger(stock)||stock<item.quantity))fail('failed-precondition','الكمية المطلوبة غير متاحة');
 if(max!==null&&(!Number.isInteger(max)||max<item.quantity))fail('failed-precondition','الكمية تتجاوز الحد الأقصى للطلب');
 if(p.price===null||p.price===undefined||p.price==='')fail('failed-precondition','السعر غير متاح');
 const base=Number(p.price);if(!Number.isFinite(base)||base<0)fail('failed-precondition','السعر غير صالح');
 const own=Number(p.discount)||0;const cats=Array.isArray(p.category)?p.category:[p.category];
 const discount=Math.min(100,Math.max(0,own||Math.max(0,...cats.map(c=>Number(categories[c])||0))));
 const unitCents=Math.round(base*(100-discount));
 return {...item,name:text(p.name||p.nameEn,200),price:unitCents/100,unitCents,stockTracked:stock!==null};
 });
}
export function fingerprint(value){return createHash('sha256').update(JSON.stringify(value)).digest('hex');}
export function assertSameRequest(existing,fingerprintValue){if(existing.fingerprint!==fingerprintValue)fail('already-exists','معرف الطلب مستخدم لطلب مختلف');}
export function refundStatus(payment){if(payment==='paid')return 'refund_required';return payment||'cash_due';}
