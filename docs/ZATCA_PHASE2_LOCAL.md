# المرحلة الثانية من ZATCA

## مسار الفاتورة الحالي

- ينشئ `save_invoice_draft` المسودة برقم يبدأ بـ`DRAFT-` ويحسب المبالغ من بيانات الأصناف الموثوقة.
- يثبّت `issue_invoice` حالة الفاتورة ويرحّل القيد. يستدعيه الإصدار المحلي بعد التحقق من بيانات الطرفين وتوليد XML وقبل حفظ معاملة التحضير.
- تتحقق وظيفة `zatca` من جلسة المستخدم ونطاق الشركة، وتحتفظ باستجابة الإرسال في `zatca_submissions.response`. يحتاج الإرسال الحالي إلى XML وتجزئة جاهزين. تنزيل XML المخلّص يقرأ النسخة المحفوظة في الاستجابة المقبولة.

## تجربة محلية ببيانات اصطناعية

```powershell
node.exe scripts/zatca-standard-preview.mjs
node.exe --test scripts/zatca-standard-preview.test.mjs
```

ينتج الأمر ملف `.tmp/zatca-standard/standard.xml` ومعاينة عربية A4 من نفس بيانات الاختبار. المبالغ 100.00 قبل الضريبة و15.00 ضريبة و115.00 إجماليًا. محوّل XML على الخادم يقبل بيانات فاتورة قياسية محلية بالريال وموضع سلسلة محددًا مسبقًا. لا تستخدم العينة للتخليص أو المشاركة الرسمية.

## ما يلزم للربط

- يتطلب نقل الإصدار المحلي إلى بيئة مستضافة تهيئة بوابة الخادم وإتاحة إدخال حقول العنوان الوطني والهوية وتاريخ التوريد ووسيلة الدفع.
- يحتاج قبول Clearance وReporting في المحاكاة إلى تعريف وحدة EGS، ورمز OTP للتهيئة، وCSR، وشهادة CSID وبيانات اعتماد المحاكاة، ومفتاح الوحدة الخاص المحفوظ على الخادم. يلزم استكمال التوقيع والختم وQR للمبسطة وربط سجل الإبلاغ بنقطة البيع.
- يلزم اختبار SDK، وتأكيد سلوك رفض الهيئة وفقد الرد وعزل الشركات بطلبات فعلية في المحاكاة. تحتاج الإشعارات الدائنة والمدينة إلى مسار إصدار مستقل ومرجع للفاتورة الأصلية. معاينة A4 الحالية لا تتضمن PDF/A-3.

[مواصفات ZATCA](https://zatca.gov.sa/en/E-Invoicing/SystemsDevelopers/Pages/E-Invoice-specifications.aspx) · [تنزيل SDK](https://zatca.gov.sa/en/E-Invoicing/SystemsDevelopers/ComplianceEnablementToolbox/Pages/DownloadSDK.aspx)

## قبول الإصدار المحلي

الترحيل المقترح `20261126000200_local_standard_invoice_preparation.sql` يضيف إعداد وحدة واحدة لكل شركة، وبيانات العنوان المكملة للعملاء، وجدول المستندات المحضّرة. مشغّل المعاينة يربط طلب الإصدار الحالي من الواجهة بخادم الاختبار على PostgreSQL. تتولى المعاملة قفل المسودة والوحدة، والتحقق من الحقول، وتوليد XML، واستدعاء القيد المحاسبي الحالي، وحفظ اللقطة والعداد والتجزئة. تُحفظ هوية المسودة بجانب الرقم النهائي وتُعاد اللقطة نفسها إذا تكرر الطلب. تسري التغييرات على الفواتير القياسية المحلية بالريال بنسبة 15% في هذا المسار. تبقى إتاحة المسار في Supabase المستضاف مرتبطة بربط خادم الإصدار وتوفير شاشة تهيئة الوحدة وحقول الفاتورة واختبارات الهيئة.

بعد تثبيت اعتماد PostgreSQL المحلي في `.tmp/receipt-postgres` كما هو موثق في `supabase/functions/ai/README.md`:

```powershell
$env:AI_LOCAL_PREVIEW = 'true'
$env:ZATCA_LOCAL_PREVIEW = 'true'
node.exe database/tests/zatca-standard-issuance.mjs
node.exe scripts/redesign-acceptance.mjs --zatca-issuance
```

يحفظ فحص PostgreSQL التقرير وXML واللقطة في `.tmp/zatca-issuance/`. يحفظ فحص المتصفح نسخة XML ومعاينة A4 المولّدة من لقطة الإصدار في `.tmp/zatca-issuance-ui/`. يتحقق الفحص من ربط PIH بالتجزئة السابقة داخل السلسلة المحلية. ما زال تحقق SDK من قواعد XML والتجزئة الفعلية، والتخليص لدى الهيئة، معلقًا.

## تدقيق XML والتجزئة

المرفق **User Manual - Software Development Kit (SDK)** دليل تشغيل لأداة التحقق، كما يوضح القسم 1.1 في ص. 3. لا يظهر رقم إصدار للدليل في الغلاف أو البيانات الوصفية. تسجل البيانات الوصفية تاريخ إنشاء الملف في 25 أكتوبر 2021. يعرض القسم 3.2.4 في ص. 15 أمر `-v` لمعرفة إصدار الأداة المثبتة.

- يولّد الإصدار المحلي جسم XML قابلًا للتجزئة مباشرةً ويحفظه مع ترويسة XML في المعاملة. صار الهروب في النص والسمات منفصلًا، بما يشمل محرف الرجوع في النص ورفض المحارف غير المسموح بها. يتبع ذلك خطوات التجزئة في الدليل التقني للهيئة، §5.2، ص. 52. يغطي هذا التنفيذ ملف الفاتورة القياسية غير المخلّصة دون توقيع أو QR.
- يصدّر قبول PostgreSQL `standard-1.xml` و`standard-2.xml` من السجلَّين المثبّتين، ويكتب `chain.json` من قيم قاعدة البيانات. يقارن `zatca-local-hash-audit.py` القيم بحساب مستقل من الملفين باستخدام libxml2، مع الاقتصار على الملف البسيط الذي تتطابق فيه نواتج C14N 1.0 و1.1. يستند تدقيق PIH إلى BR-KSA-26، ص. 54 من مواصفة XML.
- حزمة SDK الرسمية المفكوكة مطلوبة مع مسار مشغّل Windows، مثل `fatoorah.bat`. يشير الدليل إلى متطلب Java في ص. 7 لإصدار الدليل. يُراجع شرط Java في دليل الحزمة الفعلية عند تثبيتها. يستخدم المشغّل أدناه `validatexml -f` و`generatehash -f` وفق ص. 15 و19، ويحفظ السجلات ومقارنة التجزئة. تعرض ص. 15 وسيط `-p` كمسار الملف السابق، فيما تعرضه ص. 18 كقيمة تجزئة. تحقّق من `-h` للحزمة المثبتة واستخدم `-PreviousArgument Hash` إذا كانت تتوقع التجزئة.

```powershell
python -m pip install --no-deps --target .tmp/zatca-xml-tools lxml
$env:PYTHONPATH = (Resolve-Path .tmp/zatca-xml-tools).Path
python scripts/zatca-local-hash-audit.py
powershell -File scripts/zatca-sdk-audit.ps1 -SdkLauncher 'C:\path\to\sdk\fatoorah.bat'
```

عند توفر بيئة معزولة، يتطلب التخليص `ZATCA_COMPANY_CREDENTIALS` بإعداد الشركة `environment=simulation` وحقلي `binarySecurityToken` و`secret` وربط وظيفة `zatca` بقاعدة الاختبار. يقرأ التنزيل الرسمي XML المحفوظ من استجابة التخليص المقبولة. يبقى XML المحلي في حالة «غير مخلّصة».

تقرأ وظيفة التخليص القياسي XML وUUID والتجزئة من `zatca_prepared_standard_documents` بعد التحقق من حساب المستخدم ونطاق الشركة. تطابق وحدة الفاتورة مع `unitId` في إعداد الشركة. يظل الملف المعاد من الهيئة منفصلًا عن XML المرسل. يُحفظ الملف المعاد ضمن استجابة التخليص وتُحدّث حالة الفاتورة في معاملة واحدة باستخدام `record_zatca_simulation_clearance`. تتطلب تجربة المحاكاة مشروع Supabase معزولًا يحتوي على جداول الإصدار والترحيل `20261126000300_zatca_simulation_clearance.sql` ووظيفة `zatca`. مسار الإبلاغ المبسّط يستخدم ملفه الموقّع الحالي.

أضف السر `ZATCA_COMPANY_CREDENTIALS` من إعداد **Edge Functions → Secrets** في مشروع الاختبار فقط. الحقول المطلوبة تحت معرّف الشركة الاختبارية هي `environment` (بقيمة `simulation`)، و`unitId`، و`binarySecurityToken`، و`secret`. طابق `unitId` مع الوحدة التي أصدرت الفاتورة. جهّز الحساب الاختباري بصلاحية استخدام الفوترة.

```powershell
$env:AI_LOCAL_PREVIEW = 'true'
$env:ZATCA_LOCAL_PREVIEW = 'true'
node.exe database/tests/zatca-simulation-clearance.mjs
```

يختبر الأمر حفظ ملف القبول الصناعي، والرفض، وفقد رد الهيئة، وإعادة الطلب لكل حالة باستخدام PostgreSQL محلي. تبقى حالات الرفض والنتيجة المجهولة خارج التنزيل، ويعيد الطلب المتكرر حالة الطلب المحفوظة. هذا الفحص لا يتصل بالهيئة. [دليل ZATCA للتخليص](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/DEVELOPER-PORTAL-MANUAL.pdf)

[الدليل التقني الرسمي، §5.2](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-invoicing-Detailed-Technical-Guideline.pdf) · [مواصفة XML، BR-KSA-26](https://zatca.gov.sa/ar/E-Invoicing/SystemsDevelopers/Documents/20230519_ZATCA_Electronic_Invoice_XML_Implementation_Standard_%20vF.pdf)

### حزمة ZIP واختبار SDK 3.0.8 على Windows

تحتوي حزمة `zatca-envoice-sdk-203.zip` على مشغّل Java في `Apps/cli-3.0.8-jar-with-dependencies.jar`، ومكتبة SDK، ومخططات UBL 2.1، وقواعد Schematron، ودليل الحزمة. تستخدم ص. 7–8 من دليل الحزمة `-validate -invoice` و`-generateHash -invoice`. يؤكد `-help` إصدار البرنامج. يمكن تشغيل JAR مباشرة باستخدام Java، مع مسارات محلية في نسخة من إعداد الحزمة، دون تشغيل مثبّتها أو تغيير PATH.

```powershell
$sdk = (Resolve-Path .tmp/zatca-sdk/zatca-envoice-sdk-203).Path
$config = Get-Content -LiteralPath "$sdk/Configuration/config.json" -Raw | ConvertFrom-Json
$config.PSObject.Properties | ForEach-Object {
  if ($_.Value -is [string] -and $_.Value.StartsWith('D:')) {
    $_.Value = $_.Value -replace '^D:\\zatca-envoice-sdk-203', $sdk
  }
}
$env:SDK_CONFIG = Join-Path (Split-Path $sdk) 'local-config.json'
$config | ConvertTo-Json | Set-Content -LiteralPath $env:SDK_CONFIG -Encoding ascii
$java = 'C:/Program Files/Android/Android Studio/jbr/bin/java.exe'
powershell -NoProfile -File scripts/zatca-sdk-audit.ps1 -SdkLauncher $java -SdkJar "$sdk/Apps/cli-3.0.8-jar-with-dependencies.jar"
```

يقرأ السكربت نتيجة التحقق الشاملة من مخرجات JAR لأن البرنامج أعاد رمز خروج صفر حتى عند رفض XML. يطابق التجزئة مع قاعدة البيانات، ويطابق PIH في الملف الثاني مع تجزئة الملف الأول التي أخرجها SDK. سجلات الجولة الأولى في `.tmp/zatca-sdk/before-fix/`. رفضت قواعد KSA المرفقة عنوان الطرفين بسبب غياب الرقم الإضافي. تمرّر بيانات الاختبار الآن رقمًا إضافيًا اصطناعيًا في `cbc:PlotIdentification` واسم المنطقة في `cbc:CountrySubentity`. أظهر فحص قاعدة `BR-KSA-10` في ملف Schematron المرفق أنها تختبر وجود المنطقة رغم غيابها عن وصف رسالة الخطأ. يتحقق المولّد من أربعة أرقام عند توفير الرقم الإضافي. تبقى الحقول المكملة اختيارية في مسار الإصدار المحلي.
