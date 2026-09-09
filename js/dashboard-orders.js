import {db,escapeHTML} from './firebase-config.js';
import {collection,getDocs} from 'https://www.gstatic.com/firebasejs/10.11.0/firebase-firestore.js';
import {callOrderService,statusLabels} from './order-service.js';
export {statusLabels};
const next={new:'preparing',preparing:'out_for_delivery',out_for_delivery:'done'};
const actionNames={preparing:'بدء تجهيز الطلب',out_for_delivery:'تأكيد الخروج للتوصيل',done:'تأكيد التسليم'};
export function renderSecureOrderActions(container,id,order,onChanged){
 container.replaceChildren();
 const info=document.createElement('p');info.textContent='الحالة: '+(statusLabels[order.status]||order.status)+' — الدفع: '+({cash_due:'عند الاستلام',unpriced:'لم يتم التسعير',paid:'مدفوع',refund_required:'يحتاج استرداد'}[order.paymentStatus]||order.paymentStatus);container.append(info);
 const error=document.createElement('p');error.setAttribute('role','alert');error.style.color='var(--error-color)';container.append(error);
 function button(label,action){const b=document.createElement('button');b.type='button';b.className='btn-primary';b.style.margin='6px';b.textContent=label;b.onclick=async()=>{b.disabled=true;error.textContent='';try{await action();}catch(e){error.textContent=e.message||'تعذر تنفيذ العملية';}finally{b.disabled=false;}};container.append(b);}
 if(next[order.status])button(actionNames[next[order.status]],async()=>{const result=await callOrderService('pharmacyUpdateStatus',{orderId:id,status:next[order.status]});onChanged({...order,status:result.status});});
 if(['new','review','quoted','preparing'].includes(order.status))button('إلغاء الطلب وإرجاع الكمية',async()=>{if(!confirm('تأكيد إلغاء الطلب وإرجاع الكميات للمخزون؟'))return;await callOrderService('pharmacyUpdateStatus',{orderId:id,status:'cancelled'});onChanged({...order,status:'cancelled'});});
 for(let i=0;i<(order.prescriptionPaths||[]).length;i++)button('عرض صورة الروشتة '+(i+1),async()=>{const {url}=await callOrderService('pharmacyPrescriptionImage',{orderId:id,index:i});if(!url.startsWith('https://'))throw Error('رابط صورة غير صالح');const image=document.createElement('img');image.src=url;image.alt='صورة الروشتة';image.style.cssText='max-width:100%;max-height:400px;display:block;margin:12px 0';container.append(image);});
 if(order.quote){const q=document.createElement('p');q.textContent='آخر عرض: '+order.quote.total+' ج.م — النسخة '+order.quote.version+' — صالح 15 دقيقة دون حجز مخزون حتى الموافقة.';container.append(q);}
 if(order.kind==='prescription'&&['review','quoted'].includes(order.status))button('تجهيز عرض سعر للروشتة',async()=>{
 const snap=await getDocs(collection(db,'products'));const options=snap.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>(a.name||a.nameEn||'').localeCompare(b.name||b.nameEn||''));
 const panel=document.createElement('div');panel.style.cssText='padding:16px;border:1px solid var(--border-color);border-radius:12px;margin-top:10px';
 const rows=document.createElement('div');panel.append(rows);const add=document.createElement('button');add.type='button';add.className='btn-outline';add.textContent='إضافة منتج';
 function addRow(){const row=document.createElement('div');row.style.cssText='display:flex;gap:8px;margin:10px 0';const select=document.createElement('select');select.setAttribute('aria-label','منتج الروشتة');select.style.flex='1';select.innerHTML=options.map(p=>'<option value="'+escapeHTML(p.id)+'">'+escapeHTML(p.name||p.nameEn||p.id)+'</option>').join('');const quantity=document.createElement('input');quantity.type='number';quantity.min='1';quantity.step='1';quantity.value='1';quantity.style.width='75px';quantity.setAttribute('aria-label','الكمية');const remove=document.createElement('button');remove.type='button';remove.textContent='حذف';remove.onclick=()=>row.remove();row.append(select,quantity,remove);rows.append(row);}
 add.onclick=addRow;panel.append(add);addRow();const submit=document.createElement('button');submit.type='button';submit.className='btn-primary';submit.textContent='حساب السعر وإرسال العرض';submit.onclick=async()=>{submit.disabled=true;try{const items=Array.from(rows.children).map(row=>({id:row.querySelector('select').value,quantity:Number(row.querySelector('input').value)}));const quote=await callOrderService('pharmacyQuotePrescription',{orderId:id,items});onChanged({...order,status:'quoted',quote});}catch(e){error.textContent=e.message;}finally{submit.disabled=false;}};panel.append(submit);container.append(panel);
 });
}
