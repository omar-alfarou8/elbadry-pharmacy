import {initializeApp} from 'firebase-admin/app';
import {getFirestore,FieldValue,Timestamp} from 'firebase-admin/firestore';
import {getStorage} from 'firebase-admin/storage';
import {onCall,HttpsError} from 'firebase-functions/v2/https';
import {setGlobalOptions} from 'firebase-functions/v2';
import {OrderError,fail,text,phone,addressOf,requestId,itemsOf,deliveryFee,priceItems,fingerprint,assertSameRequest,transition,refundStatus} from './domain.js';
initializeApp();const db=getFirestore();
setGlobalOptions({region:process.env.PHARMACY_REGION||'europe-west1',maxInstances:3,minInstances:0,concurrency:20,timeoutSeconds:30,memory:'256MiB'});
const callable=handler=>onCall({enforceAppCheck:true},async request=>{try{if(!request.auth)fail('unauthenticated','سجل الدخول أولًا');return await handler(request);}catch(e){if(e instanceof OrderError)throw new HttpsError(e.code,e.message);if(e instanceof HttpsError)throw e;console.error('Pharmacy service failed',{code:e.code||'unknown'});throw new HttpsError('internal','تعذر تنفيذ العملية. أعد المحاولة بنفس الطلب.');}});
function admin(r){if(r.auth.token.admin!==true)fail('permission-denied','هذه العملية للإدارة فقط');}
function customer(r){if(typeof r.auth.token.phone_number!=='string'&&r.auth.token.firebase?.sign_in_provider!=='anonymous')fail('failed-precondition','استخدم حساب الضيف أو حساب الهاتف');return r.auth.uid;}
function orderRef(id){if(typeof id!=='string'||! /^[a-zA-Z0-9_-]{1,128}$/.test(id))fail('invalid-argument','رقم الطلب غير صالح');return db.collection('orders').doc(id);}
function own(order,r){if(order.customerId!==r.auth.uid&&r.auth.token.admin!==true)fail('permission-denied','الطلب غير متاح');}
function current(snap){if(!snap.exists)fail('not-found','الطلب غير موجود');const order=snap.data();if(order.schemaVersion!==2)fail('failed-precondition','هذا طلب قديم؛ استخدم مسار إدارة الطلبات القديمة');return order;}
function history(tx,ref,status,uid){tx.set(ref.collection('history').doc(),{status,actorUid:uid,createdAt:FieldValue.serverTimestamp()});}
async function pricing(tx,items,zone,approved=false){
 const refs=items.map(x=>db.collection('products').doc(x.id));const productSnaps=items.length?await tx.getAll(...refs):[];
 const cats=await tx.get(db.collection('categories'));const delivery=await tx.get(db.doc('settings/delivery'));
 const products=Object.fromEntries(productSnaps.filter(s=>s.exists).map(s=>[s.id,s.data()]));
 const categories=Object.fromEntries(cats.docs.map(s=>[s.data().name,s.data().discount]));
 const lines=items.length?priceItems(items,products,categories,{prescriptionApproved:approved}):[];
 const fee=deliveryFee(delivery.data(),zone);return {lines,fee,total:lines.reduce((s,x)=>s+x.unitCents*x.quantity,0)+fee};
}
function debit(tx,lines){for(const item of lines)if(item.stockTracked)tx.update(db.doc('products/'+item.id),{stock:FieldValue.increment(-item.quantity)});}
export const pharmacyCreateOrder=callable(async r=>{
 const uid=customer(r),input=r.data||{},key=requestId(input.requestId);
 const a=addressOf(input.address,r.auth.token.phone_number);
 const kind=input.kind==='prescription'?'prescription':'products';
 if(input.payment&&input.payment!=='cash')fail('failed-precondition','الدفع الإلكتروني لم يتم تفعيله بعد');
 const items=kind==='products'?itemsOf(input.items):[];
 const paths=kind==='prescription'?input.prescriptionPaths:[];
 if(!Array.isArray(paths)||paths.length>3||(kind==='prescription'&&!paths.length))fail('invalid-argument','أضف من صورة إلى ثلاث صور');
 for(const path of paths){if(typeof path!=='string'||!path.startsWith('prescriptions/'+uid+'/')||path.includes('..'))fail('permission-denied','مسار الروشتة غير صالح');
 const [metadata]=await getStorage().bucket().file(path).getMetadata();
 if(!['image/jpeg','image/png','image/webp'].includes(metadata.contentType)||Number(metadata.size)>10*1024*1024)fail('invalid-argument','صيغة الصورة أو حجمها غير مناسب');
 }
 const clean={a,kind,items,paths,note:text(input.note,1500),payment:'cash'};
 const hash=fingerprint(clean),ref=db.doc('orders/'+fingerprint({uid,key}));
 return db.runTransaction(async tx=>{
 const existing=await tx.get(ref);if(existing.exists){own(existing.data(),r);assertSameRequest(existing.data(),hash);return {orderId:ref.id,total:existing.data().total,reused:true};}
 const rateRef=db.doc('orderRateLimits/'+uid),rate=await tx.get(rateRef),now=Date.now();const window=rate.data();
 if(window&&now-window.start<60000&&window.count>=5)fail('resource-exhausted','انتظر دقيقة قبل إرسال طلب جديد');
 const priced=await pricing(tx,items,a.governorate);
 if(kind==='products'&&(!Number.isFinite(input.expectedTotal)||Math.round(input.expectedTotal*100)!==priced.total))fail('failed-precondition','السعر أو رسوم التوصيل تغيرت؛ راجع السلة قبل التأكيد');
 const status=kind==='products'?'new':'review';debit(tx,priced.lines);
 tx.set(ref,{schemaVersion:2,customerId:uid,...a,kind,items:priced.lines,prescriptionPaths:paths,orderDetails:clean.note,total:kind==='products'?priced.total/100:null,deliveryFee:priced.fee/100,status,paymentStatus:kind==='products'?'cash_due':'unpriced',paymentMethod:'cash',stockDebited:kind==='products',stockRestored:false,fingerprint:hash,source:input.source==='web'?'web':'mobile',createdAt:FieldValue.serverTimestamp(),updatedAt:FieldValue.serverTimestamp()});
 tx.set(db.doc('customers/'+uid),{name:a.name,phone:a.phone,address:a.address,governorate:a.governorate,contactPhoneVerified:typeof r.auth.token.phone_number==='string'&&phone(r.auth.token.phone_number)===a.phone,updatedAt:FieldValue.serverTimestamp()},{merge:true});
 tx.set(rateRef,window&&now-window.start<60000?{start:window.start,count:window.count+1}:{start:now,count:1});
 history(tx,ref,status,uid);return{orderId:ref.id,total:kind==='products'?priced.total/100:null,reused:false};
 });
});
export const pharmacyListOrders=callable(async r=>{
 const snap=await db.collection('orders').where('customerId','==',r.auth.uid).orderBy('createdAt','desc').limit(50).get();
 return{orders:snap.docs.map(d=>({id:d.id,...d.data(),createdAt:d.data().createdAt?.toDate().toISOString()}))};
});
export const pharmacyGetOrder=callable(async r=>{
 const ref=orderRef(r.data?.orderId),snap=await ref.get(),order=current(snap);own(order,r);
 return{id:ref.id,...order,createdAt:order.createdAt?.toDate().toISOString(),updatedAt:order.updatedAt?.toDate().toISOString(),quote:order.quote?{...order.quote,expiresAt:order.quote.expiresAt.toDate().toISOString()}:null};
});
export const pharmacyUpdateStatus=callable(async r=>{
 const ref=orderRef(r.data?.orderId),target=r.data?.status,isAdmin=r.auth.token.admin===true;
 return db.runTransaction(async tx=>{
 const order=current(await tx.get(ref));own(order,r);
 if(order.status===target)return{status:target,reused:true};
 if(['quoted','review'].includes(target))fail('failed-precondition','استخدم إجراء تسعير الروشتة');
 transition(order.status,target,isAdmin);
 let restore=[];
 if(target==='cancelled'&&order.stockDebited&&!order.stockRestored){
 const tracked=order.items.filter(x=>x.stockTracked);const snaps=tracked.length?await tx.getAll(...tracked.map(x=>db.doc('products/'+x.id))):[];
 restore=tracked.filter((_,i)=>snaps[i].exists);
 }
 for(const item of restore)tx.update(db.doc('products/'+item.id),{stock:FieldValue.increment(item.quantity)});
 const patch={status:target,updatedAt:FieldValue.serverTimestamp()};
 if(target==='cancelled'){patch.stockRestored=true;patch.paymentStatus=refundStatus(order.paymentStatus);}
 tx.update(ref,patch);history(tx,ref,target,r.auth.uid);return {status:target,reused:false};
 });
});
export const pharmacyQuotePrescription=callable(async r=>{
 admin(r);const ref=orderRef(r.data?.orderId),items=itemsOf(r.data?.items);
 return db.runTransaction(async tx=>{
 const order=current(await tx.get(ref));
 if(order.kind!=='prescription'||!['review','quoted'].includes(order.status))fail('failed-precondition','الروشتة ليست متاحة للتسعير');
 const priced=await pricing(tx,items,order.governorate,true);
 const quote={version:(order.quote?.version||0)+1,items:priced.lines,total:priced.total/100,deliveryFee:priced.fee/100,expiresAt:Timestamp.fromMillis(Date.now()+15*60*1000)};
 tx.update(ref,{quote,status:'quoted',updatedAt:FieldValue.serverTimestamp()});history(tx,ref,'quoted',r.auth.uid);return{version:quote.version,total:quote.total};
 });
});
export const pharmacyAcceptQuote=callable(async r=>{
 customer(r);const ref=orderRef(r.data?.orderId);
 return db.runTransaction(async tx=>{
 const order=current(await tx.get(ref));own(order,r);
 if(order.acceptedQuoteVersion===r.data?.version&&order.stockDebited)return{orderId:ref.id,total:order.total,reused:true};
 if(order.status!=='quoted'||!order.quote||order.quote.version!==r.data?.version||order.quote.expiresAt.toMillis()<Date.now())fail('failed-precondition','العرض تغير أو انتهت صلاحيته؛ اطلب مراجعة الصيدلي');
 const priced=await pricing(tx,itemsOf(order.quote.items),order.governorate,true);
 if(priced.total!==Math.round(order.quote.total*100)||priced.lines.some((p,i)=>p.unitCents!==order.quote.items[i].unitCents))fail('failed-precondition','الأسعار تغيرت؛ يلزم عرض جديد');
 debit(tx,priced.lines);tx.update(ref,{items:priced.lines,total:priced.total/100,deliveryFee:priced.fee/100,status:'new',acceptedQuoteVersion:order.quote.version,stockDebited:true,stockRestored:false,paymentStatus:'cash_due',updatedAt:FieldValue.serverTimestamp()});history(tx,ref,'new',r.auth.uid);
 return{orderId:ref.id,total:priced.total/100,reused:false};
 });
});
export const pharmacyPrescriptionImage=callable(async r=>{
 const order=current(await orderRef(r.data?.orderId).get());own(order,r);const index=r.data?.index;
 if(!Number.isInteger(index)||index<0||index>=order.prescriptionPaths.length)fail('invalid-argument','الصورة غير موجودة');
 const [url]=await getStorage().bucket().file(order.prescriptionPaths[index]).getSignedUrl({version:'v4',action:'read',expires:Date.now()+5*60*1000});
 return{url,expiresInSeconds:300};
});

export const pharmacyGetCustomer=callable(async r=>{const snap=await db.doc('customers/'+r.auth.uid).get();return {profile:snap.exists?snap.data():null};});

export {
  hrStaffGetState,
  hrStaffCheckIn,
  hrStaffCheckOut,
  hrAdminGetData,
  hrAdminCreateEmployee,
  hrAdminUpdateEmployee,
  hrAdminUpdateIpSettings,
  hrAdminManageSession
} from './hr.js';
