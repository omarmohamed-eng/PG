// A short, local list of drugs common in Saudi clinics, with the interactions, allergy clashes and pregnancy or child cautions
// a GP, dermatologist or dentist meets most. It is a safety net while writing the prescription, not a full drug reference:
// a drug that is not on the list is simply not checked.
// Each drug: key, [names people write: Arabic, generic, brands], classes.
const DRUGS = [
  ['paracetamol', ['باراسيتامول', 'بنادول', 'فيفادول', 'أدول', 'ادول', 'paracetamol', 'panadol', 'fevadol', 'adol', 'acetaminophen', 'tylenol'], ['analgesic']],
  ['ibuprofen', ['إيبوبروفين', 'ايبوبروفين', 'بروفين', 'ibuprofen', 'brufen', 'advil', 'nurofen'], ['nsaid']],
  ['diclofenac', ['ديكلوفيناك', 'فولتارين', 'كتافلام', 'diclofenac', 'voltaren', 'cataflam'], ['nsaid']],
  ['naproxen', ['نابروكسين', 'نابروسين', 'naproxen', 'naprosyn'], ['nsaid']],
  ['celecoxib', ['سيليكوكسيب', 'سيليبريكس', 'celecoxib', 'celebrex'], ['nsaid']],
  ['mefenamic', ['ميفيناميك', 'بونستان', 'mefenamic', 'ponstan'], ['nsaid']],
  ['aspirin', ['أسبرين', 'اسبرين', 'أسبوسيد', 'اسبوسيد', 'aspirin', 'aspocid', 'jusprin'], ['aspirin', 'antiplatelet']],
  ['clopidogrel', ['كلوبيدوقريل', 'كلوبيدوجريل', 'بلافيكس', 'clopidogrel', 'plavix'], ['antiplatelet']],
  ['warfarin', ['وارفارين', 'ماريفان', 'كومادين', 'warfarin', 'marevan', 'coumadin'], ['anticoagulant']],
  ['rivaroxaban', ['ريفاروكسابان', 'زاريلتو', 'rivaroxaban', 'xarelto'], ['anticoagulant']],
  ['apixaban', ['أبيكسابان', 'ابيكسابان', 'إليكويس', 'اليكويس', 'apixaban', 'eliquis'], ['anticoagulant']],
  ['enoxaparin', ['إينوكسابارين', 'كليكسان', 'enoxaparin', 'clexane'], ['anticoagulant']],
  ['amoxicillin', ['أموكسيسيلين', 'اموكسيسيلين', 'أموكسيل', 'amoxicillin', 'amoxil'], ['penicillin']],
  ['amoxiclav', ['أوجمنتين', 'اوجمنتين', 'أموكسيكلاف', 'augmentin', 'amoxiclav', 'curam'], ['penicillin']],
  ['penicillin', ['بنسلين', 'penicillin'], ['penicillin']],
  ['cephalexin', ['سيفاليكسين', 'كيفلكس', 'cephalexin', 'keflex'], ['cephalosporin']],
  ['cefuroxime', ['سيفوروكسيم', 'زينات', 'cefuroxime', 'zinnat'], ['cephalosporin']],
  ['cefixime', ['سيفيكسيم', 'سوبراكس', 'cefixime', 'suprax'], ['cephalosporin']],
  ['ceftriaxone', ['سيفترياكسون', 'روسيفين', 'ceftriaxone', 'rocephin'], ['cephalosporin']],
  ['azithromycin', ['أزيثرومايسين', 'ازيثرومايسين', 'زيثروماكس', 'azithromycin', 'zithromax'], ['macrolide', 'qt']],
  ['clarithromycin', ['كلاريثرومايسين', 'كلاسيد', 'clarithromycin', 'klacid'], ['macrolide', 'qt', 'cyp3a4']],
  ['erythromycin', ['إريثرومايسين', 'اريثرومايسين', 'erythromycin'], ['macrolide', 'qt', 'cyp3a4']],
  ['ciprofloxacin', ['سيبروفلوكساسين', 'سيبروباي', 'ciprofloxacin', 'ciprobay', 'cipro'], ['quinolone', 'qt']],
  ['levofloxacin', ['ليفوفلوكساسين', 'تافانيك', 'levofloxacin', 'tavanic'], ['quinolone', 'qt']],
  ['metronidazole', ['ميترونيدازول', 'فلاجيل', 'metronidazole', 'flagyl'], ['nitroimidazole']],
  ['doxycycline', ['دوكسيسيكلين', 'doxycycline', 'vibramycin'], ['tetracycline']],
  ['minocycline', ['مينوسيكلين', 'minocycline'], ['tetracycline']],
  ['cotrimoxazole', ['سبترين', 'باكتريم', 'سلفاميثوكسازول', 'septrin', 'bactrim', 'co-trimoxazole', 'cotrimoxazole', 'trimethoprim'], ['sulfa']],
  ['fluconazole', ['فلوكونازول', 'ديفلوكان', 'fluconazole', 'diflucan'], ['azole', 'qt']],
  ['omeprazole', ['أوميبرازول', 'اوميبرازول', 'لوسك', 'omeprazole', 'losec'], ['ppi']],
  ['esomeprazole', ['إيسوميبرازول', 'ايسوميبرازول', 'نيكسيوم', 'esomeprazole', 'nexium'], ['ppi']],
  ['pantoprazole', ['بانتوبرازول', 'كونترولوك', 'pantoprazole', 'controloc', 'pantozol'], ['ppi']],
  ['antacid', ['مالوكس', 'جافيسكون', 'maalox', 'gaviscon', 'antacid'], ['cation']],
  ['calcium', ['كالسيوم', 'كالتريت', 'calcium', 'caltrate'], ['cation']],
  ['iron', ['حديد', 'فيروجلوبين', 'iron', 'ferrous', 'ferroglobin', 'feroglobin'], ['cation']],
  ['domperidone', ['دومبيريدون', 'موتيليوم', 'domperidone', 'motilium'], ['qt']],
  ['ondansetron', ['أوندانسيترون', 'اوندانسيترون', 'زوفران', 'ondansetron', 'zofran'], ['qt']],
  ['metformin', ['ميتفورمين', 'جلوكوفاج', 'metformin', 'glucophage'], ['biguanide']],
  ['gliclazide', ['جليكلازيد', 'دياميكرون', 'gliclazide', 'diamicron'], ['sulfonylurea']],
  ['glimepiride', ['جليميبرايد', 'أماريل', 'اماريل', 'glimepiride', 'amaryl'], ['sulfonylurea']],
  ['insulin', ['إنسولين', 'انسولين', 'insulin', 'lantus', 'novorapid'], ['insulin']],
  ['atorvastatin', ['أتورفاستاتين', 'اتورفاستاتين', 'ليبيتور', 'atorvastatin', 'lipitor'], ['statin']],
  ['simvastatin', ['سيمفاستاتين', 'زوكور', 'simvastatin', 'zocor'], ['statin']],
  ['rosuvastatin', ['روسوفاستاتين', 'كريستور', 'rosuvastatin', 'crestor'], ['statin']],
  ['amlodipine', ['أملوديبين', 'املوديبين', 'نورفاسك', 'amlodipine', 'norvasc'], ['dhp_ccb']],
  ['lisinopril', ['ليسينوبريل', 'زيستريل', 'lisinopril', 'zestril'], ['acei']],
  ['enalapril', ['إينالابريل', 'رينيتك', 'enalapril', 'renitec'], ['acei']],
  ['ramipril', ['راميبريل', 'تريتاس', 'ramipril', 'tritace'], ['acei']],
  ['losartan', ['لوسارتان', 'كوزار', 'losartan', 'cozaar'], ['arb']],
  ['valsartan', ['فالسارتان', 'ديوفان', 'valsartan', 'diovan'], ['arb']],
  ['spironolactone', ['سبيرونولاكتون', 'ألداكتون', 'الداكتون', 'spironolactone', 'aldactone'], ['k_sparing']],
  ['potassium', ['بوتاسيوم', 'potassium', 'slow-k'], ['k_supp']],
  ['bisoprolol', ['بيسوبرولول', 'كونكور', 'bisoprolol', 'concor'], ['betablocker']],
  ['atenolol', ['أتينولول', 'اتينولول', 'تينورمين', 'atenolol', 'tenormin'], ['betablocker']],
  ['propranolol', ['بروبرانولول', 'إنديرال', 'اندرال', 'propranolol', 'inderal'], ['betablocker']],
  ['verapamil', ['فيراباميل', 'إيزوبتين', 'verapamil', 'isoptin'], ['nondhp_ccb']],
  ['diltiazem', ['ديلتيازيم', 'diltiazem'], ['nondhp_ccb']],
  ['furosemide', ['فوروسيميد', 'لازكس', 'furosemide', 'lasix'], ['loop']],
  ['hydrochlorothiazide', ['هيدروكلوروثيازيد', 'hydrochlorothiazide', 'hctz'], ['thiazide']],
  ['digoxin', ['ديجوكسين', 'لانوكسين', 'digoxin', 'lanoxin'], ['digoxin']],
  ['amiodarone', ['أميودارون', 'اميودارون', 'كوردارون', 'amiodarone', 'cordarone'], ['qt']],
  ['nitrate', ['نيتروجليسرين', 'إيزوسوربيد', 'ايزوسوربيد', 'nitroglycerin', 'isosorbide', 'imdur', 'glyceryl trinitrate'], ['nitrate']],
  ['sildenafil', ['سيلدينافيل', 'فياجرا', 'sildenafil', 'viagra'], ['pde5']],
  ['tadalafil', ['تادالافيل', 'سياليس', 'tadalafil', 'cialis'], ['pde5']],
  ['sertraline', ['سيرترالين', 'لوسترال', 'sertraline', 'lustral', 'zoloft'], ['ssri']],
  ['fluoxetine', ['فلوكسيتين', 'بروزاك', 'fluoxetine', 'prozac'], ['ssri']],
  ['escitalopram', ['إسيتالوبرام', 'اسيتالوبرام', 'سيبرالكس', 'escitalopram', 'cipralex'], ['ssri', 'qt']],
  ['tramadol', ['ترامادول', 'ترامال', 'tramadol', 'tramal'], ['opioid']],
  ['lithium', ['ليثيوم', 'lithium'], ['lithium']],
  ['methotrexate', ['ميثوتريكسات', 'methotrexate'], ['methotrexate']],
  ['isotretinoin', ['إيزوتريتينوين', 'ايزوتريتينوين', 'روكتان', 'روأكيوتان', 'أكيوتان', 'isotretinoin', 'roaccutane', 'accutane'], ['retinoid']],
  ['vitamin_a', ['فيتامين أ', 'فيتامين a', 'vitamin a'], ['vitamin_a']],
  ['prednisolone', ['بريدنيزولون', 'بريدو', 'prednisolone', 'predo', 'prednisone'], ['steroid']],
  ['dexamethasone', ['ديكساميثازون', 'dexamethasone'], ['steroid']],
  ['levothyroxine', ['ليفوثيروكسين', 'إلتروكسين', 'التروكسين', 'يوثيروكس', 'levothyroxine', 'eltroxin', 'euthyrox'], ['thyroid']],
  ['salbutamol', ['سالبيوتامول', 'فنتولين', 'salbutamol', 'ventolin'], ['beta_agonist']],
  ['montelukast', ['مونتيلوكاست', 'سينجولير', 'montelukast', 'singulair'], ['leukotriene']],
  ['cetirizine', ['سيتيريزين', 'زيرتك', 'cetirizine', 'zyrtec'], ['antihistamine']],
  ['loratadine', ['لوراتادين', 'كلاريتين', 'loratadine', 'claritine'], ['antihistamine']],
  ['allopurinol', ['ألوبيورينول', 'الوبيورينول', 'زيلوريك', 'allopurinol', 'zyloric'], ['xanthine']],
  ['colchicine', ['كولشيسين', 'colchicine'], ['colchicine']],
  ['hydroxychloroquine', ['هيدروكسي كلوروكوين', 'بلاكونيل', 'hydroxychloroquine', 'plaquenil'], ['qt']],
  ['finasteride', ['فيناسترايد', 'بروبيشيا', 'بروسكار', 'finasteride', 'propecia', 'proscar'], ['5ari']],
  ['tranexamic', ['ترانيكساميك', 'سيكلوكابرون', 'tranexamic', 'cyklokapron'], ['antifibrinolytic']],
];

// [a, b, severity, what happens and what to do]. a and b are a drug key or a class; 'major' means avoid the pair.
const RULES = [
  ['anticoagulant', 'nsaid', 'major', 'خطر نزيف عالي. استخدم باراسيتامول للألم بدلاً من المسكنات المضادة للالتهاب.'],
  ['anticoagulant', 'aspirin', 'major', 'خطر نزيف عالي. لا تجمعهم إلا بقرار من طبيب القلب.'],
  ['anticoagulant', 'clopidogrel', 'major', 'خطر نزيف عالي. الجمع يحتاج سبب واضح ومتابعة.'],
  ['anticoagulant', 'anticoagulant', 'major', 'مضادين للتجلط مع بعض: خطر نزيف شديد.'],
  ['warfarin', 'clarithromycin', 'major', 'يرفع مستوى INR ويزيد النزيف. اختر مضاداً آخر أو راقب INR خلال 3 إلى 5 أيام.'],
  ['warfarin', 'erythromycin', 'major', 'يرفع مستوى INR ويزيد النزيف. راقب INR.'],
  ['warfarin', 'quinolone', 'major', 'يرفع مستوى INR. راقب INR خلال أيام من البدء.'],
  ['warfarin', 'metronidazole', 'major', 'يرفع INR بشكل كبير. يفضّل بديل أو تقليل جرعة الوارفارين ومراقبة INR.'],
  ['warfarin', 'fluconazole', 'major', 'يرفع INR بشكل كبير. راقب INR أو اختر بديلاً.'],
  ['warfarin', 'cotrimoxazole', 'major', 'يرفع INR بشكل كبير. اختر مضاداً آخر.'],
  ['clopidogrel', 'omeprazole', 'moderate', 'يقلل مفعول كلوبيدوقريل. استخدم بانتوبرازول كواقي معدة.'],
  ['clopidogrel', 'esomeprazole', 'moderate', 'يقلل مفعول كلوبيدوقريل. استخدم بانتوبرازول كواقي معدة.'],
  ['clopidogrel', 'aspirin', 'moderate', 'علاج مزدوج لمضادات الصفائح. أحياناً مقصود بعد القسطرة، تأكد من السبب.'],
  ['simvastatin', 'clarithromycin', 'major', 'خطر تكسّر العضلات. أوقف سيمفاستاتين خلال مدة المضاد.'],
  ['simvastatin', 'erythromycin', 'major', 'خطر تكسّر العضلات. أوقف سيمفاستاتين خلال مدة المضاد.'],
  ['atorvastatin', 'clarithromycin', 'moderate', 'يرفع مستوى الستاتين. قلّل الجرعة أو أوقفه مؤقتاً.'],
  ['simvastatin', 'amiodarone', 'moderate', 'لا تتجاوز سيمفاستاتين 20 ملغ يومياً.'],
  ['simvastatin', 'nondhp_ccb', 'moderate', 'لا تتجاوز سيمفاستاتين 10 ملغ يومياً.'],
  ['simvastatin', 'amlodipine', 'moderate', 'لا تتجاوز سيمفاستاتين 20 ملغ يومياً.'],
  ['acei', 'k_sparing', 'major', 'ارتفاع البوتاسيوم. لو لازم الجمع، حلّل البوتاسيوم ووظائف الكلى.'],
  ['arb', 'k_sparing', 'major', 'ارتفاع البوتاسيوم. لو لازم الجمع، حلّل البوتاسيوم ووظائف الكلى.'],
  ['acei', 'k_supp', 'major', 'ارتفاع البوتاسيوم. لا تضف بوتاسيوم إلا بتحليل.'],
  ['arb', 'k_supp', 'major', 'ارتفاع البوتاسيوم. لا تضف بوتاسيوم إلا بتحليل.'],
  ['k_sparing', 'k_supp', 'major', 'ارتفاع خطير في البوتاسيوم.'],
  ['acei', 'arb', 'major', 'لا يُنصح بالجمع: خطر على الكلى وارتفاع البوتاسيوم.'],
  ['acei', 'nsaid', 'moderate', 'يقلل مفعول دواء الضغط ويضغط على الكلى. استخدمه أقصر مدة.'],
  ['arb', 'nsaid', 'moderate', 'يقلل مفعول دواء الضغط ويضغط على الكلى. استخدمه أقصر مدة.'],
  ['nsaid', 'nsaid', 'moderate', 'مسكنين من نفس المجموعة: نفس الفائدة بضرر أكبر على المعدة والكلى. اكتفِ بواحد.'],
  ['nsaid', 'aspirin', 'moderate', 'يزيد نزيف المعدة، وإيبوبروفين قد يقلل حماية الأسبرين للقلب.'],
  ['nsaid', 'steroid', 'moderate', 'يزيد خطر قرحة ونزيف المعدة. أضف واقي معدة.'],
  ['ssri', 'opioid', 'major', 'ترامادول مع مضادات الاكتئاب: خطر متلازمة السيروتونين والتشنجات.'],
  ['ssri', 'nsaid', 'moderate', 'يزيد خطر نزيف المعدة. فكّر في واقي معدة.'],
  ['ssri', 'aspirin', 'moderate', 'يزيد خطر النزيف.'],
  ['quinolone', 'cation', 'moderate', 'الكالسيوم والحديد ومضادات الحموضة تمنع امتصاص المضاد. خذ المضاد قبلها بساعتين أو بعدها بست ساعات.'],
  ['tetracycline', 'cation', 'moderate', 'الكالسيوم والحديد ومضادات الحموضة تمنع امتصاص المضاد. افصل بينهم ساعتين على الأقل.'],
  ['thyroid', 'cation', 'moderate', 'يقلل امتصاص هرمون الغدة. افصل بينهم 4 ساعات.'],
  ['pde5', 'nitrate', 'major', 'هبوط شديد في الضغط. ممنوع الجمع.'],
  ['methotrexate', 'cotrimoxazole', 'major', 'تسمم في نخاع العظم. ممنوع الجمع.'],
  ['methotrexate', 'nsaid', 'moderate', 'يرفع مستوى الميثوتريكسات. راقب صورة الدم ووظائف الكلى.'],
  ['domperidone', 'clarithromycin', 'major', 'إطالة خطيرة في QT واضطراب نبض. ممنوع الجمع.'],
  ['domperidone', 'erythromycin', 'major', 'إطالة خطيرة في QT واضطراب نبض. ممنوع الجمع.'],
  ['domperidone', 'fluconazole', 'major', 'إطالة خطيرة في QT. ممنوع الجمع.'],
  ['qt', 'qt', 'moderate', 'دواءين بيطوّلوا QT. انتبه لو المريض عنده مرض قلب أو نقص بوتاسيوم.'],
  ['digoxin', 'amiodarone', 'major', 'يرفع مستوى الديجوكسين للضعف. قلّل الجرعة للنصف وراقب المستوى.'],
  ['digoxin', 'clarithromycin', 'moderate', 'يرفع مستوى الديجوكسين. راقب الأعراض والمستوى.'],
  ['digoxin', 'nondhp_ccb', 'moderate', 'يرفع مستوى الديجوكسين ويبطّئ النبض.'],
  ['lithium', 'nsaid', 'major', 'يرفع مستوى الليثيوم لحد التسمم.'],
  ['lithium', 'acei', 'major', 'يرفع مستوى الليثيوم لحد التسمم.'],
  ['lithium', 'arb', 'major', 'يرفع مستوى الليثيوم لحد التسمم.'],
  ['lithium', 'thiazide', 'major', 'يرفع مستوى الليثيوم لحد التسمم.'],
  ['retinoid', 'tetracycline', 'major', 'ارتفاع ضغط المخ (صداع وزغللة). ممنوع الجمع.'],
  ['retinoid', 'vitamin_a', 'moderate', 'زيادة فيتامين أ وأعراض تسمم. أوقف فيتامين أ.'],
  ['betablocker', 'nondhp_ccb', 'major', 'بطء شديد في القلب وهبوط. تجنّب الجمع.'],
  ['colchicine', 'clarithromycin', 'major', 'تسمم الكولشيسين. أوقف الكولشيسين خلال المضاد.'],
  ['sulfonylurea', 'clarithromycin', 'moderate', 'هبوط في السكر. نبّه المريض يقيس السكر.'],
  ['sulfonylurea', 'fluconazole', 'moderate', 'هبوط في السكر. نبّه المريض يقيس السكر.'],
  ['sulfonylurea', 'cotrimoxazole', 'moderate', 'هبوط في السكر. نبّه المريض يقيس السكر.'],
  ['ppi', 'ppi', 'moderate', 'واقيين معدة مع بعض بدون فائدة زيادة. اكتفِ بواحد.'],
  ['antihistamine', 'antihistamine', 'moderate', 'مضادين للحساسية من نفس النوع. اكتفِ بواحد.'],
];

// What a patient writes in the allergy field, and the classes it rules out.
const ALLERGY = [
  [/بنسلين|بنيسلين|penicillin|اموكس|أموكس|amox|اوجمنتين|أوجمنتين|augmentin/i, 'penicillin', 'major', 'المريض عنده حساسية بنسلين.'],
  [/بنسلين|بنيسلين|penicillin/i, 'cephalosporin', 'moderate', 'حساسية بنسلين: احتمال تحسس متقاطع ضعيف مع السيفالوسبورين. تجنّبه لو الحساسية كانت شديدة.'],
  [/سلفا|sulfa|سبترين|septrin|bactrim|باكتريم/i, 'sulfa', 'major', 'المريض عنده حساسية سلفا.'],
  [/أسبرين|اسبرين|aspirin|بروفين|ايبوبروفين|إيبوبروفين|ibuprofen|مسكنات|nsaid|فولتارين|voltaren/i, 'nsaid', 'major', 'المريض عنده حساسية من المسكنات المضادة للالتهاب.'],
  [/أسبرين|اسبرين|aspirin|مسكنات|nsaid/i, 'aspirin', 'major', 'المريض عنده حساسية أسبرين أو مسكنات.'],
  [/أزيثرو|ازيثرو|azithro|كلاريثرو|clarithro|اريثرو|إريثرو|erythro|ماكروليد|macrolide/i, 'macrolide', 'major', 'المريض عنده حساسية من مجموعة الماكروليد.'],
  [/سيبرو|cipro|ليفوفلوك|levoflox|كينولون|quinolone/i, 'quinolone', 'major', 'المريض عنده حساسية من مجموعة الكينولون.'],
  [/سيفا|cepha|ceph|سيفترياكسون|ceftriaxone/i, 'cephalosporin', 'major', 'المريض عنده حساسية سيفالوسبورين.'],
];

const PREGNANCY = [
  ['retinoid', 'major', 'إيزوتريتينوين يسبب تشوهات أجنة. ممنوع تماماً في الحمل.'],
  ['warfarin', 'major', 'الوارفارين يسبب تشوهات أجنة. البديل إينوكسابارين.'],
  ['statin', 'major', 'الستاتين ممنوع في الحمل. أوقفه حتى بعد الولادة والرضاعة.'],
  ['acei', 'major', 'مثبطات ACE ممنوعة في الحمل (تضر كلى الجنين). البديل ميثيل دوبا أو لابيتالول أو نيفيديبين.'],
  ['arb', 'major', 'حاصرات الأنجيوتنسين ممنوعة في الحمل. البديل ميثيل دوبا أو لابيتالول أو نيفيديبين.'],
  ['methotrexate', 'major', 'الميثوتريكسات يسبب إجهاض وتشوهات. ممنوع.'],
  ['tetracycline', 'major', 'التتراسيكلين يصبغ أسنان الجنين ويؤثر على العظم. تجنّبه.'],
  ['5ari', 'major', 'فيناسترايد ممنوع في الحمل، حتى لمس الأقراص المكسورة.'],
  ['lithium', 'moderate', 'الليثيوم في الحمل يحتاج تقييم الطبيب النفسي ومتابعة دقيقة.'],
  ['quinolone', 'moderate', 'يفضّل تجنّب الكينولون في الحمل إذا وُجد بديل.'],
  ['nsaid', 'moderate', 'تجنّب المسكنات المضادة للالتهاب بعد الأسبوع 20 من الحمل. استخدم باراسيتامول.'],
  ['sulfa', 'moderate', 'تجنّب السلفا في الثلث الأول وقرب الولادة.'],
  ['fluconazole', 'moderate', 'تجنّب الجرعات العالية من فلوكونازول في الحمل. الكريمات الموضعية أأمن.'],
];
const CHILD = [
  ['aspirin', 16, 'major', 'الأسبرين ممنوع تحت 16 سنة (متلازمة راي) إلا بقرار متخصص.'],
  ['tetracycline', 8, 'major', 'التتراسيكلين ممنوع تحت 8 سنوات لأنه يصبغ الأسنان.'],
  ['quinolone', 18, 'moderate', 'الكينولون للأطفال فقط لو مفيش بديل (يؤثر على المفاصل).'],
  ['opioid', 12, 'major', 'ترامادول ممنوع تحت 12 سنة.'],
  ['domperidone', 12, 'moderate', 'دومبيريدون للأطفال بجرعة حسب الوزن وبحذر.'],
];

const norm = (s) => String(s || '').toLowerCase().replace(/[إأآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim();
const INDEX = DRUGS.map(([key, names, classes]) => ({ key, names: names.map(norm), display: names[0], latin: names.find((n) => /[a-z]/i.test(n)), classes }));

function identify(text) {
  const t = norm(text);
  if (!t) return null;
  // Longest name first, so "co-trimoxazole" wins over shorter matches.
  let best = null;
  for (const d of INDEX) for (const n of d.names) if (n.length >= 3 && t.includes(n) && (!best || n.length > best.len)) best = { d, len: n.length };
  return best ? best.d : null;
}
const has = (d, x) => d.key === x || d.classes.includes(x);

/* Check one prescription. drugs: what the doctor wrote now; current: what the patient already takes (written in the last weeks). */
function check({ drugs = [], current = [], allergies = '', pregnant = false, pregnancyWeeks = null, ageYears = null }) {
  const now = drugs.map((text) => ({ text, d: identify(text) })).filter((x) => x.d);
  const before = current.map((text) => ({ text, d: identify(text), current: true })).filter((x) => x.d && !now.some((n) => n.d.key === x.d.key));
  const out = [];
  const seen = new Set();
  const add = (w) => { const k = [w.kind, w.a, w.b, w.text].join('|'); if (!seen.has(k)) { seen.add(k); out.push(w); } };
  const all = [...now, ...before];
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const x = all[i], y = all[j];
      if (x.current && y.current) continue; // an old pair is not this prescription's problem
      if (x.d.key === y.d.key) { add({ kind: 'duplicate', severity: 'moderate', a: x.text, b: y.text, text: 'نفس الدواء مكتوب مرتين.' }); continue; }
      for (const [a, b, severity, text] of RULES) {
        if ((has(x.d, a) && has(y.d, b)) || (has(x.d, b) && has(y.d, a))) {
          add({ kind: 'interaction', severity, a: x.text, b: y.text, current: !!(x.current || y.current), text });
          break;
        }
      }
    }
  }
  if (allergies) for (const n of now) for (const [re, cls, severity, text] of ALLERGY) if (re.test(allergies) && has(n.d, cls)) add({ kind: 'allergy', severity, a: n.text, text });
  if (pregnant) for (const n of now) for (const [cls, severity, text] of PREGNANCY) {
    if (!has(n.d, cls)) continue;
    const sev = cls === 'nsaid' && pregnancyWeeks != null && pregnancyWeeks >= 30 ? 'major' : severity;
    add({ kind: 'pregnancy', severity: sev, a: n.text, text });
  }
  if (ageYears != null) for (const n of now) for (const [cls, under, severity, text] of CHILD) if (ageYears < under && has(n.d, cls)) add({ kind: 'child', severity, a: n.text, text });
  const rank = { major: 0, moderate: 1 };
  out.sort((p, q) => rank[p.severity] - rank[q.severity]);
  return { warnings: out, known: now.map((n) => ({ text: n.text, key: n.d.key })), unknown: drugs.filter((t) => String(t || '').trim() && !identify(t)) };
}

const suggestions = () => INDEX.map((d) => ({ key: d.key, name: d.display, latin: d.latin }));

module.exports = { check, identify, suggestions, DRUGS };
