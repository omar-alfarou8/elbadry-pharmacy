import {auth} from './firebase-config.js';
import {RecaptchaVerifier,signInWithPhoneNumber} from 'https://www.gstatic.com/firebasejs/10.11.0/firebase-auth.js';
export async function requireCustomerPhone(number){
 const local=String(number).replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/[\s()-]/g,'').replace(/^\+20/,'0');
 if(!/^01[0125]\d{8}$/.test(local))throw Error('اكتب رقم موبايل مصري صحيح');const international='+20'+local.slice(1);if(auth.currentUser?.phoneNumber===international)return;
 return new Promise((resolve,reject)=>{
 const dialog=document.createElement('dialog');dialog.style.cssText='padding:24px;border:1px solid #d1e5e4;border-radius:16px;max-width:400px;width:90%;font-family:Tajawal,sans-serif';
 dialog.innerHTML='<h3>تأكيد رقم الموبايل</h3><p>هنبعت كود تحقق على رقم طلبك.</p><div id="customer-recaptcha"></div><p role="alert"></p><button type="button" class="btn-primary" data-send>إرسال الكود</button><label style="display:block;margin:12px 0">كود التحقق<input inputmode="numeric" autocomplete="one-time-code" maxlength="6" style="display:block;width:100%;padding:12px"></label><button type="button" class="btn-primary" data-confirm>تأكيد</button><button type="button" class="btn-outline" data-close>إلغاء</button>';
 document.body.append(dialog);dialog.showModal();let verifier,confirmation;const message=dialog.querySelector('[role=alert]'),send=dialog.querySelector('[data-send]'),confirm=dialog.querySelector('[data-confirm]');
 const close=()=>{verifier?.clear();dialog.close();dialog.remove();};dialog.oncancel=e=>{e.preventDefault();close();reject(Error('تم إلغاء تسجيل الدخول'));};dialog.querySelector('[data-close]').onclick=()=>{close();reject(Error('تم إلغاء تسجيل الدخول'));};
 send.onclick=async()=>{send.disabled=true;try{verifier?.clear();verifier=new RecaptchaVerifier(auth,'customer-recaptcha',{size:'normal'});confirmation=await signInWithPhoneNumber(auth,international,verifier);message.textContent='تم إرسال الكود. انتظر دقيقة قبل إعادة المحاولة.';setTimeout(()=>{if(send.isConnected)send.disabled=false;},60000);}catch(e){message.textContent='تعذر إرسال الكود؛ راجع إعداد SMS والدومين المسموح أو حاول لاحقًا.';send.disabled=false;}};
 confirm.onclick=async()=>{if(!confirmation){message.textContent='اطلب الكود أولًا';return;}confirm.disabled=true;try{await confirmation.confirm(dialog.querySelector('input').value.trim());close();resolve();}catch(e){message.textContent='الكود غير صحيح أو انتهت صلاحيته';confirm.disabled=false;}};
 });
}
