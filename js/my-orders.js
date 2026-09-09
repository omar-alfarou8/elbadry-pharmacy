import {auth,escapeHTML} from './firebase-config.js';
import {requireCustomerPhone} from './customer-auth.js';
import {callOrderService,statusLabels} from './order-service.js';
const message=document.getElementById('ordersMessage'),list=document.getElementById('customerOrders'),detail=document.getElementById('customerOrderDetail');
async function load(){const {orders}=await callOrderService('pharmacyListOrders',{});list.replaceChildren();detail.replaceChildren();if(!orders.length){message.textContent='لا توجد طلبات مرتبطة بهذا الرقم';return;}message.textContent='';for(const order of orders){const button=document.createElement('button');button.type='button';button.className='btn-outline';button.style.cssText='display:block;margin:12px 0;width:100%;text-align:right';button.textContent=(order.kind==='prescription'?'طلب روشتة':'طلب منتجات')+' — '+(statusLabels[order.status]||order.status)+' — '+(order.total===null?'بعد المراجعة':order.total+' ج.م');button.onclick=()=>show(order.id).catch(e=>message.textContent=e.message);list.append(button);}}
async function show(id){
 const order=await callOrderService('pharmacyGetOrder',{orderId:id});detail.replaceChildren();
 const heading=document.createElement('h3');heading.textContent=statusLabels[order.status];detail.append(heading);
 const lines=document.createElement('div');lines.innerHTML=(order.items||[]).map(x=>'<p>'+escapeHTML(x.name)+' × '+Number(x.quantity)+' — '+Number(x.price)+' ج.م</p>').join('');detail.append(lines);
 const total=document.createElement('p');total.textContent='الإجمالي: '+(order.total===null?'بعد مراجعة الصيدلي':order.total+' ج.م');detail.append(total);
 function action(label,fn){const button=document.createElement('button');button.className='btn-primary';button.style.margin='8px';button.textContent=label;button.onclick=async()=>{button.disabled=true;try{await fn();await load();await show(id);}catch(e){message.textContent=e.message;}finally{button.disabled=false;}};detail.append(button);}
 if(order.status==='quoted'&&order.quote){const quote=document.createElement('div');quote.innerHTML='<h3>عرض الصيدلي</h3>'+(order.quote.items||[]).map(x=>'<p>'+escapeHTML(x.name)+' × '+Number(x.quantity)+' — '+Number(x.price)+' ج.م</p>').join('');const amount=document.createElement('p');amount.textContent='الإجمالي شامل التوصيل: '+order.quote.total+' ج.م — صالح حتى '+new Date(order.quote.expiresAt).toLocaleTimeString('ar-EG');quote.append(amount);detail.append(quote);action('الموافقة والدفع عند الاستلام',()=>callOrderService('pharmacyAcceptQuote',{orderId:id,version:order.quote.version}));}
 if(['new','review','quoted'].includes(order.status))action('إلغاء الطلب',async()=>{if(confirm('تأكيد إلغاء الطلب؟'))await callOrderService('pharmacyUpdateStatus',{orderId:id,status:'cancelled'});});
 action('تحديث الحالة',async()=>{});
}
document.getElementById('ordersLogin').onsubmit=async e=>{e.preventDefault();const button=e.currentTarget.querySelector('button');button.disabled=true;message.textContent='';try{await requireCustomerPhone(document.getElementById('ordersPhone').value);await load();}catch(error){message.textContent=error.message;}finally{button.disabled=false;}};
