import {requireCustomerPhone} from './customer-auth.js';
import {callOrderService,uploadPrescription} from './order-service.js';
let busy=false,pending=null;
export async function submitSecureWebsiteOrder({cart,selectedImageFile,currentDeliveryFee}){
 if(busy)return;busy=true;const button=document.getElementById('submitBtn'),alert=document.getElementById('alertBox');button.disabled=true;alert.classList.remove('hidden');
 try{
 const name=document.getElementById('name').value,phone=document.getElementById('phone').value,address=document.getElementById('address').value,zone=document.getElementById('governorate').value,note=document.getElementById('orderDetails').value;
 if(!name.trim()||address.trim().length<8||!zone)throw Error('أكمل الاسم والعنوان التفصيلي والمنطقة');
 if(selectedImageFile&&cart.length)throw Error('أرسل الروشتة كطلب مستقل لتتم مراجعتها قبل اعتماد المنتجات');
 if(!selectedImageFile&&!cart.length)throw Error('أضف منتجات للسلة أو ارفع صورة روشتة');
 await requireCustomerPhone(phone);
 const kind=selectedImageFile?'prescription':'products';
 const signature=JSON.stringify({name,phone,address,zone,note,cart:cart.map(x=>({id:x.id,quantity:x.quantity})),image:selectedImageFile?[selectedImageFile.name,selectedImageFile.size,selectedImageFile.lastModified]:null});
 if(!pending||pending.signature!==signature)pending={signature,requestId:crypto.randomUUID(),paths:null};
 if(kind==='prescription'&&!pending.paths)pending.paths=[await uploadPrescription(selectedImageFile)];
 const expectedTotal=Math.round((cart.reduce((sum,p)=>sum+Number(p.price)*Number(p.quantity),0)+Number(currentDeliveryFee))*100)/100;
 const result=await callOrderService('pharmacyCreateOrder',{requestId:pending.requestId,kind,address:{name,address,zone},items:cart.map(x=>({id:x.id,quantity:Number(x.quantity)})),prescriptionPaths:pending.paths||[],note,payment:'cash',expectedTotal,source:'web'});
 alert.textContent='تم استلام طلبك. رقم الطلب: '+result.orderId+(result.total===null?' — السعر بعد مراجعة الصيدلي':' — الإجمالي '+result.total+' ج.م');
 alert.className='alert alert-success';
 const link=document.createElement('a');link.href='/my-orders';link.textContent=' متابعة طلباتي';alert.append(link);
 localStorage.removeItem('elbadry_cart');pending=null;document.getElementById('orderForm').reset();
 // Clear the page draft after success, preventing an accidental second submission.
 button.textContent='تم إرسال الطلب';button.disabled=true;
 }catch(e){alert.textContent=e.message||'تعذر إرسال الطلب';alert.className='alert alert-error';button.disabled=false;}finally{busy=false;}
}
