> تحديث حسابات الضيف ونتائج الاختبارات: [MOBILE-FIREBASE-STATUS.md](./MOBILE-FIREBASE-STATUS.md). شرط الهاتف الموثق القديم أدناه يخص مسار الويب؛ خدمة طلبات التطبيق تدعم الضيف الآن.

# خدمة طلبات الصيدلية — مرحلة قبل النشر

الموقع والداشبورد يظلان على Vercel. كود الخادم في functions وينشر إلى نفس مشروع Firebase باستخدام codebase مستقل pharmacy-orders. لا توجد إعدادات Hosting هنا ولا نقل لاستضافة الموقع.

## المنفذ
- callable functions: pharmacyCreateOrder، pharmacyGetOrder، pharmacyListOrders، pharmacyUpdateStatus، pharmacyQuotePrescription، pharmacyAcceptQuote، pharmacyPrescriptionImage.
- الطلبات الجديدة تحمل schemaVersion=2 و customerId. الأسعار ورسوم التوصيل تقرأ على الخادم، مع مقارنة الإجمالي المعروض قبل الإرسال.
- خصم المخزون وإنشاء الطلب عملية Firestore transaction واحدة، باستخدام معرف طلب ثابت لإعادة المحاولة دون تكرار.
- الدفع الحالي عند الاستلام فقط. الدفع الإلكتروني يرفض برسالة واضحة؛ لا يوجد خصم أو استرداد إلكتروني منفذ.
- حالات new / review / quoted / preparing / out_for_delivery / done / cancelled. المخزون يرجع مرة واحدة عند إلغاء طلب محجوز.
- الروشتة ترفع إلى مسار مرتبط بالمستخدم، يعرضها الخادم برابط موقع مدته خمس دقائق. العرض صالح 15 دقيقة ولا يحجز الكمية حتى قبول العميل؛ يعاد فحص السعر والكمية عند القبول.
- الداشبورد يحتفظ بمسار إكمال الطلبات القديمة ويستخدم الخدمات للطلبات الجديدة.
- order.html لديه مسار جديد خلف feature flag؛ يتطلب تحقق الهاتف. my-orders.html يعرض الطلبات ويتيح قبول عرض الروشتة والإلغاء.
- src/orderService.ts في مشروع الموبايل هو adapter للخدمات. شاشات الموبايل لم تتحول للإرسال الحقيقي؛ ما زال يلزم ربط جلسة Phone Auth وApp Check الخاصة بأندرويد وآيفون والشاشات بهذا adapter.
- لا توجد إشعارات push بعد، ولا مزامنة لحظية لصفحة طلباتي؛ زر تحديث يعيد جلب الحالة.

## شروط التفعيل
1. سجل بحساب يملك المشروع باستخدام Firebase-Login.cmd على هذا الجهاز. مفاتيح Firebase العامة لا تكفي لنشر الخدمات.
2. افحص خطة Blaze وموقع قاعدة Firestore قبل اعتماد منطقة الوظائف. القيمة المبدئية europe-west1؛ اضبط PHARMACY_REGION للخادم وPHARMACY_FUNCTIONS_REGION للموقع وEXPO_PUBLIC_FUNCTIONS_REGION للموبايل إلى نفس المنطقة بعد التحقق.
3. فعّل Phone Authentication وحدد الدومينات المسموحة وسياسة SMS. سجّل Android وiOS داخل المشروع نفسه وجهز ملفات Google services وتوقيع التطبيقات.
4. جهز App Check: reCAPTCHA Enterprise للموقع، ومزودَي الأجهزة للتطبيق. الخدمة تفرض App Check؛ لا تعطلها لتجاوز خطأ الإعداد.
5. امنح حساب إدارة الصيدلية المحدد claim admin=true باستخدام صلاحيات مالك المشروع، ثم أعد تسجيل دخول الإدارة لتحديث التوكن. لم يتم منح صلاحيات لأي حساب تلقائيًا.
6. راجع قواعد Firestore وStorage الحالية وقارنها بمسودات security/*.candidate.rules. لا تنشر المسودات كاملة دون دمج بقية مجموعات الموقع مثل reservations.
7. تأكد أن العميل لا يستطيع الكتابة مباشرة إلى orders أو تعديل stock أو قراءة روشتات الآخرين. قواعد الخدمة الحالية غير معروفة، ولذلك لم تتغير تلقائيًا.
8. أضف composite index من firestore.indexes.json للطلبات حسب customerId وcreatedAt. هذا الملف أيضًا يحتاج الدمج مع الفهارس الحالية.
9. انشر وظائف codebase pharmacy-orders فقط بعد الاختبارات. لا تستخدم firebase deploy عامًا قبل مراجعة الموارد المنشورة.
10. في Vercel أضف FIREBASE_APP_CHECK_SITE_KEY وPHARMACY_FUNCTIONS_REGION، ثم PHARMACY_ORDER_SERVICE_ENABLED=true عند اكتمال الاختبارات والصلاحيات. إعادة نشر الموقع تنشط المسار الجديد.
11. يجب تنسيق إغلاق مسار الكتابة القديم بقواعد الأمان مع نشر نسخة الموقع الجديدة؛ إغلاقه مبكرًا يعطل الطلبات القديمة، وتأخيره يسمح بتجاوز الخدمة.
12. لا تفعّل EXPO_PUBLIC_ORDER_SERVICE_ENABLED حتى توصيل واجهة الموبايل بالمصادقة وApp Check وإجراء اختبار جهاز فعلي.

## الاختبارات
npm --prefix functions test
npm --prefix functions run check
Firebase-Emulator-Test.cmd
اختبارات التكامل تستخدم demo-elbadry حصريًا، وترفض العمل إذا غاب FIRESTORE_EMULATOR_HOST أو كان المشروع ليس demo. لا تحتوي على بيانات مرضى حقيقية.
firebase.emulator.json مخصص للمحاكي فقط، وليس ملف نشر إنتاج.
لم يتم نشر وظائف أو قواعد أو فهارس أو تغيير إعدادات Vercel أو فوترة Firebase.

## آخر نتيجة تحقق
نجحت 10 اختبارات قواعد و7 اختبارات تكامل على محاكي Firestore: تزامن آخر وحدة، تكرار الطلب والإلغاء، ملكية الطلب، تغير السعر، قبول عرض الروشتة، والتحقق من الهاتف. اختبار التكامل يستدعي معالجات callable مباشرة داخل المحاكي؛ لم يختبر مسار HTTP أو App Check الحقيقي أو SMS أو أجهزة الموبايل.
