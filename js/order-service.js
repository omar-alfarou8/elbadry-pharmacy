import {auth,storage,app,orderServiceEnabled,functionsRegion} from './firebase-config.js';
import {getFunctions,httpsCallable} from 'https://www.gstatic.com/firebasejs/10.11.0/firebase-functions.js';
import {ref,uploadBytes} from 'https://www.gstatic.com/firebasejs/10.11.0/firebase-storage.js';
export const statusLabels={new:'تم استلام الطلب',review:'بانتظار مراجعة الصيدلي',quoted:'بانتظار موافقة العميل',preparing:'جاري التجهيز',out_for_delivery:'خرج للتوصيل',done:'تم التسليم',cancelled:'تم الإلغاء'};
const functions=getFunctions(app,functionsRegion);
export async function callOrderService(name,data){
 if(!orderServiceEnabled)throw new Error('خدمة الطلبات الجديدة لم تُفعّل بعد. يلزم نشرها وإعداد App Check وصلاحيات الحساب.');
 return (await httpsCallable(functions,name)(data)).data;
}
export async function uploadPrescription(file){
 if(!auth.currentUser)throw new Error('سجل الدخول أولًا');
 const extension={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'}[file.type];
 if(!extension||file.size>10*1024*1024)throw new Error('الصورة يجب أن تكون JPG أو PNG أو WebP وأقل من 10 ميجابايت');
 const path='prescriptions/'+auth.currentUser.uid+'/'+crypto.randomUUID()+'.'+extension;
 await uploadBytes(ref(storage,path),file,{contentType:file.type});return path;
}
