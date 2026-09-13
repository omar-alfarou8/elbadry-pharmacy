import {test,beforeEach} from 'node:test';
import assert from 'node:assert/strict';
if(!process.env.FIRESTORE_EMULATOR_HOST||!(process.env.GCLOUD_PROJECT||'').startsWith('demo-'))throw Error('Integration tests require a demo Firebase project and Firestore emulator');
const {getFirestore}=await import('firebase-admin/firestore');
const f=await import('../src/index.js');const db=getFirestore();
const actor={uid:'test-customer',token:{phone_number:'+201012345678'}};
const request=(id,uid=actor)=>({auth:uid,data:{requestId:id,kind:'products',payment:'cash',expectedTotal:100,address:{name:'عميل اختبار تجريبي',address:'عنوان تجريبي طويل',zone:'test-zone'},items:[{id:'test-product',quantity:1}]}});
beforeEach(async()=>{await db.recursiveDelete(db.collection('customers'));await db.recursiveDelete(db.collection('orders'));await db.recursiveDelete(db.collection('orderRateLimits'));await db.doc('products/test-product').set({name:'منتج اختبار',price:100,stock:1,maxLimit:2});await db.doc('settings/delivery').set({fees:{'test-zone':0}});});
test('two simultaneous orders cannot both purchase the last unit',async()=>{const results=await Promise.allSettled([f.pharmacyCreateOrder.run(request('request-parallel-01')),f.pharmacyCreateOrder.run(request('request-parallel-02'))]);assert.equal(results.filter(x=>x.status==='fulfilled').length,1);assert.equal((await db.doc('products/test-product').get()).data().stock,0);assert.equal((await db.collection('orders').get()).size,1);});
test('retry reuses order and does not debit inventory twice',async()=>{const input=request('request-repeated-01');const first=await f.pharmacyCreateOrder.run(input);const second=await f.pharmacyCreateOrder.run(input);assert.equal(first.orderId,second.orderId);assert.equal(second.reused,true);assert.equal((await db.doc('products/test-product').get()).data().stock,0);});
test('cancel is idempotent and restores inventory only once',async()=>{const order=await f.pharmacyCreateOrder.run(request('request-cancelled-01'));const input={auth:actor,data:{orderId:order.orderId,status:'cancelled'}};await f.pharmacyUpdateStatus.run(input);await f.pharmacyUpdateStatus.run(input);assert.equal((await db.doc('products/test-product').get()).data().stock,1);});
test('client cannot read another customer order or advance its own stage',async()=>{const order=await f.pharmacyCreateOrder.run(request('request-ownership-01'));await assert.rejects(()=>f.pharmacyGetOrder.run({auth:{uid:'stranger',token:{}},data:{orderId:order.orderId}}),{code:'permission-denied'});await assert.rejects(()=>f.pharmacyUpdateStatus.run({auth:actor,data:{orderId:order.orderId,status:'preparing'}}),{code:'permission-denied'});});
test('stale checkout price is rejected without changing stock',async()=>{const input=request('request-stale-price-01');input.data.expectedTotal=1;await assert.rejects(()=>f.pharmacyCreateOrder.run(input),{code:'failed-precondition'});assert.equal((await db.doc('products/test-product').get()).data().stock,1);});
test('quote reserves nothing until accepted; acceptance is idempotent',async()=>{
 const ref=db.doc('orders/test-prescription');
 await ref.set({schemaVersion:2,customerId:actor.uid,kind:'prescription',status:'review',governorate:'test-zone',items:[],prescriptionPaths:[],stockDebited:false});
 const quote=await f.pharmacyQuotePrescription.run({auth:{uid:'test-admin',token:{admin:true}},data:{orderId:ref.id,items:[{id:'test-product',quantity:1}]}});
 assert.equal((await db.doc('products/test-product').get()).data().stock,1);
 const accept={auth:actor,data:{orderId:ref.id,version:quote.version}};await f.pharmacyAcceptQuote.run(accept);await f.pharmacyAcceptQuote.run(accept);
 assert.equal((await db.doc('products/test-product').get()).data().stock,0);
});
test('email-only auth cannot submit a customer order',async()=>await assert.rejects(()=>f.pharmacyCreateOrder.run(request('request-no-phone-01',{uid:'email-customer',token:{}})),{code:'failed-precondition'}));

test('anonymous first order creates its own customer profile without OTP',async()=>{
const guest={uid:'guest-first',token:{firebase:{sign_in_provider:'anonymous'}}};
const input=request('request-guest-first-01',guest);input.data.address.phone='01012345678';
const result=await f.pharmacyCreateOrder.run(input);
assert.equal((await db.doc('orders/'+result.orderId).get()).data().customerId,guest.uid);
const profile=(await f.pharmacyGetCustomer.run({auth:guest,data:{}})).profile;
assert.equal(profile.phone,'01012345678');assert.equal(profile.contactPhoneVerified,false);
});
test('same contact phone never grants another guest order or profile access',async()=>{
const first={uid:'guest-one',token:{firebase:{sign_in_provider:'anonymous'}}};
const other={uid:'guest-two',token:{firebase:{sign_in_provider:'anonymous'}}};
const input=request('request-isolated-guest-01',first);input.data.address.phone='01012345678';
const order=await f.pharmacyCreateOrder.run(input);
await assert.rejects(()=>f.pharmacyGetOrder.run({auth:other,data:{orderId:order.orderId}}),{code:'permission-denied'});
assert.equal((await f.pharmacyGetCustomer.run({auth:other,data:{}})).profile,null);
});
test('linking phone on same uid preserves guest order ownership',async()=>{
const guest={uid:'guest-upgraded',token:{firebase:{sign_in_provider:'anonymous'}}};
const input=request('request-upgrade-guest-01',guest);input.data.address.phone='01012345678';
const order=await f.pharmacyCreateOrder.run(input);
const upgraded={uid:guest.uid,token:{phone_number:'+201012345678',firebase:{sign_in_provider:'phone'}}};
assert.equal((await f.pharmacyGetOrder.run({auth:upgraded,data:{orderId:order.orderId}})).customerId,guest.uid);
});
