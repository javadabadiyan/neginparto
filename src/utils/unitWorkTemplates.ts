export interface UnitWorkPreset {
  reportCategory: string;
  metricName: string;
  unitLabel: string;
  defaultTarget: number;
  suggestedActivityDetail: string;
}

export interface UnitWorkProfile {
  unitKey: string;
  category: string;
  dutySummary: string;
  workScopeBullets: string[];
  categories: string[];
  presets: UnitWorkPreset[];
}

const normalizeText = (s?: string) =>
  String(s || '')
    .replace(/[\u200c\u200e\u200f\ufeff]/g, ' ')
    .replace(/[يیئى]/g, 'ی')
    .replace(/[كک]/g, 'ک')
    .replace(/[أإآ]/g, 'ا')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

const CATALOG_PROFILES: Record<string, UnitWorkProfile> = {
  dispatching: {
    unitKey: 'dispatching',
    category: 'عملیات اصلی معدن',
    dutySummary:
      'مدیریت لحظه‌ای اعزام ناوگان بارگیری و حمل، ثبت تناژ استخراج، باطله‌برداری، حمل و خردایش در شیفت‌های کاری.',
    workScopeBullets: [
      'ثبت و پایش روزانه/ماهانه تناژ استخراج ماده معدنی و باطله‌برداری',
      'کنترل سیکل بارگیری و حمل بین جبهه کار و سنگ‌شکن',
      'انطباق حجم عملیات واقعی با برنامه مصوب تولید معدن',
    ],
    categories: ['استخراج ماده معدنی', 'باطله‌برداری', 'حمل و بارگیری', 'خردایش و دانه‌بندی'],
    presets: [
      {
        reportCategory: 'استخراج ماده معدنی',
        metricName: 'تناژ استخراج ماده معدنی از سینه کار',
        unitLabel: 'تن',
        defaultTarget: 50000,
        suggestedActivityDetail: 'بارگیری و انتقال ماده معدنی از جبهه‌های فعال استخراج طبق برنامه شیفت‌ها',
      },
      {
        reportCategory: 'باطله‌برداری',
        metricName: 'حجم باطله‌برداری و تراش پله‌ها',
        unitLabel: 'مترمکعب',
        defaultTarget: 60000,
        suggestedActivityDetail: 'عملیات باطله‌برداری و حمل به دامپ باطله در شیفت روز و شب',
      },
    ],
  },
  workshop: {
    unitKey: 'workshop',
    category: 'پشتیبانی فنی و ناوگان',
    dutySummary:
      'تعمیر اساسی و سرویس دوره‌ای ماشین‌آلات سنگین (دامپتراک، لودر، بیل مکانیکی، بولدوزر) و ارتقای ضریب آماده‌به‌کاری ناوگان.',
    workScopeBullets: [
      'ثبت وضعیت دستگاه‌های آماده به‌کار، خراب و در انتظار قطعه',
      'اجرای سرویس‌های دوره‌ای (۲۵۰/۵۰۰/۱۰۰۰ ساعته) و تعمیرات هیدرولیک و موتور',
      'پیگیری تامین قطعات یدکی فوری جهت بازگشت سریع ماشین‌آلات به خط تولید',
    ],
    categories: ['تعمیرات سنگین', 'سرویس دوره‌ای', 'تامین قطعه', 'آماده‌به‌کاری ناوگان'],
    presets: [
      {
        reportCategory: 'آماده‌به‌کاری ناوگان',
        metricName: 'نرخ آماده‌به‌کاری ماشین‌آلات سنگین معدن',
        unitLabel: 'درصد',
        defaultTarget: 85,
        suggestedActivityDetail: 'پایش آماده‌به‌کاری ناوگان و کاهش زمان توقف دستگاه‌ها در تعمیرگاه مرکزی',
      },
      {
        reportCategory: 'سرویس دوره‌ای',
        metricName: 'تعداد سرویس‌های دوره‌ای و تعمیرات انجام‌شده',
        unitLabel: 'دستگاه',
        defaultTarget: 18,
        suggestedActivityDetail: 'انجام سرویس‌های دوره‌ای، تعویض روغن، فیلتر و رفع عیوب هیدرولیک ناوگان',
      },
    ],
  },
  extraction: {
    unitKey: 'extraction',
    category: 'عملیات اصلی معدن',
    dutySummary:
      'اجرای عملیات استخراج کانسنگ در پله‌ها، آماده‌سازی جبهه‌های کار و رمپ‌های دسترسی و هدایت شیفت‌های استخراج.',
    workScopeBullets: [
      'استخراج و تفکیک کانسنگ با عیار استاندارد در پله‌های فعال',
      'آماده‌سازی جبهه کار جدید، ایجاد برم و رعایت شیب ایمن پله‌ها',
      'هماهنگی با واحد حفاری، آتشباری و دیسپچینگ برای پایداری خوراک',
    ],
    categories: ['عملکرد استخراج', 'آماده‌سازی جبهه کار', 'مدیریت شیفت و باطله', 'بهره‌وری بارگیری'],
    presets: [
      {
        reportCategory: 'عملکرد استخراج',
        metricName: 'تناژ استخراج کانسنگ سینه کار اصلی',
        unitLabel: 'تن',
        defaultTarget: 50000,
        suggestedActivityDetail: 'عملیات استخراج و بارگیری کانسنگ در پله‌های فعال مطابق نقشه طراحی معدن',
      },
      {
        reportCategory: 'آماده‌سازی جبهه کار',
        metricName: 'طول جبهه کار و پله آماده‌سازی‌شده',
        unitLabel: 'متر',
        defaultTarget: 450,
        suggestedActivityDetail: 'تسطیح و آماده‌سازی رمپ دسترسی و پله جدید برای استقرار بیل و دامپتراک',
      },
      {
        reportCategory: 'مدیریت شیفت و باطله',
        metricName: 'حجم باطله‌برداری جبهه استخراج',
        unitLabel: 'مترمکعب',
        defaultTarget: 38000,
        suggestedActivityDetail: 'تراش و تخلیه باطله روی پله‌های فوقانی جهت آزادسازی ذخیره کانسنگ',
      },
      {
        reportCategory: 'بهره‌وری بارگیری',
        metricName: 'ساعات کارکرد مفید ماشین‌آلات استخراج',
        unitLabel: 'ساعت',
        defaultTarget: 620,
        suggestedActivityDetail: 'عملکرد شیفت‌های روز و شب با کمترین زمان انتظار کامیون در سینه کار',
      },
    ],
  },
  'drilling-blasting': {
    unitKey: 'drilling-blasting',
    category: 'عملیات اصلی معدن',
    dutySummary:
      'حفاری چال‌های انفجاری، طراحی الگوی آتشباری، مدیریت مصرف ماده ناریه و بهینه‌سازی خردایش اولیه سنگ معدن.',
    workScopeBullets: [
      'حفاری چال‌های تولیدی و باطله با دستگاه‌های دریل واگن مطابق نقشه',
      'اجرای ایمن عملیات خرج‌گذاری و آتشباری پله‌ها و کنترل لرزش و پرتاب سنگ',
      'تحلیل دانه‌بندی خردشده پس از انفجار و کنترل خرج ویژه (Powder Factor)',
    ],
    categories: ['حفاری چال', 'آتشباری و انفجار', 'مصرف مواد ناریه', 'ایمنی و راندمان دریل'],
    presets: [
      {
        reportCategory: 'حفاری چال',
        metricName: 'متراژ حفاری چال‌های انفجاری',
        unitLabel: 'متر',
        defaultTarget: 12500,
        suggestedActivityDetail: 'تکمیل الگوی حفاری پله‌های استخراجی و باطله در شیفت‌های مصوب',
      },
      {
        reportCategory: 'آتشباری و انفجار',
        metricName: 'تعداد چال آماده و منفجرشده',
        unitLabel: 'چال',
        defaultTarget: 1400,
        suggestedActivityDetail: 'انفجار ایمن بلوک‌های عملیاتی بدون تخته سنگ (بولدوزری) اضافه',
      },
      {
        reportCategory: 'مصرف مواد ناریه',
        metricName: 'مصرف ماده ناریه و خرج انفجاری',
        unitLabel: 'کیلوگرم',
        defaultTarget: 18000,
        suggestedActivityDetail: 'کنترل دقیق مصرف آنفو، امولایت و چاشنی‌ها متناسب با تناژ سنگ خردشده',
      },
      {
        reportCategory: 'ایمنی و راندمان دریل',
        metricName: 'حجم سنگ خردشده حاصل از آتشباری',
        unitLabel: 'تن',
        defaultTarget: 55000,
        suggestedActivityDetail: 'تامین خوراک با دانه‌بندی مناسب برای دستگاه‌های بارگیری و سنگ‌شکن',
      },
    ],
  },
  processing: {
    unitKey: 'processing',
    category: 'تولید و فرآوری',
    dutySummary:
      'راه‌اندازی و راهبری خطوط سنگ‌شکن اولیه و ثانویه، سرند، آسیاب و تغلیظ جهت تولید محصول نهایی با کیفیت استاندارد.',
    workScopeBullets: [
      'تامین و ثبت تناژ خوراک ورودی به سنگ‌شکن و تولید محصول نهایی',
      'کنترل ساعات کارکرد مفید کارخانه و مدیریت توقفات برنامه‌ای و اضطراری',
      'پایش کیفیت دانه‌بندی و ریکاوری فرآیند فرآوری',
    ],
    categories: ['تولید و فرآوری', 'خردایش سنگ‌شکن', 'کارکرد و توقفات خط', 'کیفیت محصول'],
    presets: [
      {
        reportCategory: 'خردایش سنگ‌شکن',
        metricName: 'تناژ خوراک ورودی به سنگ‌شکن اولیه',
        unitLabel: 'تن',
        defaultTarget: 44000,
        suggestedActivityDetail: 'تغذیه مستمر خطوط سنگ‌شکن ۱ و ۲ با تنظیم بهینه فک و هیدروکن',
      },
      {
        reportCategory: 'تولید و فرآوری',
        metricName: 'تناژ محصول نهایی / کنسانتره تولیدی',
        unitLabel: 'تن',
        defaultTarget: 36000,
        suggestedActivityDetail: 'تولید محصول دانه‌بندی/کنسانتره مطابق عیار و رطوبت استاندارد فروش',
      },
      {
        reportCategory: 'کارکرد و توقفات خط',
        metricName: 'ساعات کارکرد مفید خطوط فرآوری',
        unitLabel: 'ساعت',
        defaultTarget: 620,
        suggestedActivityDetail: 'پایداری خط تولید در ۳ شیفت کاری و کاهش توقفات ناشی از گرفتگی نوار نقاله',
      },
      {
        reportCategory: 'کیفیت محصول',
        metricName: 'نرخ بازیابی (ریکاوری) خط فرآوری',
        unitLabel: 'درصد',
        defaultTarget: 88,
        suggestedActivityDetail: 'تنظیم سرندها و تجهیزات فرآوری برای حداقل تلفات در باطله کارخانه',
      },
    ],
  },
  haulage: {
    unitKey: 'haulage',
    category: 'عملیات اصلی معدن',
    dutySummary:
      'حمل‌ونقل مستمر کانسنگ و باطله، هماهنگی ناوگان کامیون و تریلی، توزین در باسکول و نگهداری مسیرهای ترابری معدن.',
    workScopeBullets: [
      'انجام سرویس‌های حمل کانسنگ از معدن به کارخانه/دپو و ارسال بار به مشتریان',
      'مدیریت مصرف سوخت، لاستیک و نظارت بر عملکرد رانندگان در شیفت‌ها',
      'ثبت و تطبیق بارنامه‌ها و آمار توزین باسکول',
    ],
    categories: ['حمل و بارگیری', 'باسکول و توزین', 'مدیریت ناوگان و سوخت', 'نگهداری جاده معدنی'],
    presets: [
      {
        reportCategory: 'حمل و بارگیری',
        metricName: 'تناژ کل حمل‌شده کانسنگ و باطله',
        unitLabel: 'تن',
        defaultTarget: 65000,
        suggestedActivityDetail: 'حمل پیوسته از سینه کار به سنگ‌شکن و دپوی محصول طبق برنامه ترابری',
      },
      {
        reportCategory: 'باسکول و توزین',
        metricName: 'تعداد سرویس‌های توزین‌شده در باسکول',
        unitLabel: 'سرویس',
        defaultTarget: 1850,
        suggestedActivityDetail: 'کنترل کامل قبض‌های باسکول و تطبیق بارنامه‌های خروجی و داخلی',
      },
      {
        reportCategory: 'مدیریت ناوگان و سوخت',
        metricName: 'میانگین آماده‌به‌کاری ناوگان ترابری',
        unitLabel: 'درصد',
        defaultTarget: 86,
        suggestedActivityDetail: 'پایش مصرف گازوئیل و سلامت لاستیک‌ها و تعویض به‌موقع شیفت رانندگان',
      },
    ],
  },
  maintenance: {
    unitKey: 'maintenance',
    category: 'پشتیبانی فنی و ناوگان',
    dutySummary:
      'اجرای برنامه نگهداری پیشگیرانه (PM)، تعمیرات تجهیزات ثابت کارخانه، شبکه برق صنعتی، پست‌های فشار قوی و تاسیسات پمپاژ آب.',
    workScopeBullets: [
      'اجرای چک‌لیست‌های PM روی نوار نقاله، سنگ‌شکن، الکتروموتورها و گیربکس‌ها',
      'پایش پایداری برق فشار قوی، دیزل‌ژنراتورها و ایستگاه‌های پمپاژ آب معدن',
      'ثبت تعمیرات اضطراری و زمان میانگین رفع خرابی (MTTR)',
    ],
    categories: ['نگهداری پیشگیرانه (PM)', 'برق صنعتی و اتوماسیون', 'تاسیسات و پمپاژ', 'تعمیرات تجهیزات ثابت'],
    presets: [
      {
        reportCategory: 'نگهداری پیشگیرانه (PM)',
        metricName: 'نرخ تحقق برنامه سرویس‌های پیشگیرانه (PM)',
        unitLabel: 'درصد',
        defaultTarget: 94,
        suggestedActivityDetail: 'اجرای کامل برنامه بازدیدهای دوره‌ای، گریس‌کاری، هم‌محوری و تعویض بلبرینگ‌ها',
      },
      {
        reportCategory: 'برق صنعتی و اتوماسیون',
        metricName: 'پایداری تامین برق و دیزل‌ژنراتورها',
        unitLabel: 'درصد',
        defaultTarget: 99,
        suggestedActivityDetail: 'بازدید تابلوهای فشار متوسط، خازن‌ها و سرویس ژنراتورهای پشتیبان سایت',
      },
      {
        reportCategory: 'تعمیرات تجهیزات ثابت',
        metricName: 'ساعات تعمیرات و اورهال خطوط ثابت',
        unitLabel: 'ساعت',
        defaultTarget: 120,
        suggestedActivityDetail: 'تعویض لاینرهای سنگ‌شکن، رولیک‌های نوار نقاله و جوشکاری قطعات سایش‌پذیر',
      },
    ],
  },
  geology: {
    unitKey: 'geology',
    category: 'مهندسی و فنی معدن',
    dutySummary:
      'نمونه‌برداری و کنترل عیار سینه کار، مغزه‌گیری اکتشافی، نقشه‌برداری توپوگرافی پله‌ها و محاسبه احجام استخراجی.',
    workScopeBullets: [
      'برداشت نقشه‌برداری ماهانه برای محاسبه دقیق حجم استخراج و باطله‌برداری',
      'نمونه‌برداری سینه کار، آزمایشگاه عیار و علامت‌گذاری مرز کانسنگ و باطله',
      'پایش متراژ حفاری اکتشافی و به‌روزرسانی مدل بلوکی ذخیره',
    ],
    categories: ['نقشه‌برداری و احجام', 'کنترل عیار و نمونه', 'حفاری اکتشافی', 'طراحی مهندسی پله'],
    presets: [
      {
        reportCategory: 'نقشه‌برداری و احجام',
        metricName: 'برداشت نقشه‌برداری پله‌ها و کنترل احجام ماهانه',
        unitLabel: 'هکتار',
        defaultTarget: 45,
        suggestedActivityDetail: 'برداشت پیمایش سه‌بعدی پله‌ها، پیاده‌سازی طرح آتشباری و تایید حجم عملیات',
      },
      {
        reportCategory: 'کنترل عیار و نمونه',
        metricName: 'تعداد نمونه‌های آنالیز عیار و کنترل کیفیت',
        unitLabel: 'نمونه',
        defaultTarget: 320,
        suggestedActivityDetail: 'نمونه‌برداری منظم از پودرها و سینه کار جهت حفظ میانگین عیار خوراک کارخانه',
      },
      {
        reportCategory: 'حفاری اکتشافی',
        metricName: 'متراژ مغزه‌گیری و حفاری اکتشافی تکمیلی',
        unitLabel: 'متر',
        defaultTarget: 600,
        suggestedActivityDetail: 'لاگینگ زمین‌شناسی مغزه‌ها و تحویل نمونه‌ها به آزمایشگاه مرجع',
      },
    ],
  },
  hse: {
    unitKey: 'hse',
    category: 'انطباق و ایمنی',
    dutySummary:
      'نظارت بر رعایت اصول ایمنی در معدن و کارخانه، پیشگیری از حوادث شغلی، آموزش پرسنل، معاینات طب کار و پایش محیط زیست.',
    workScopeBullets: [
      'بازرسی روزانه سینه کار، ماشین‌آلات، کارگاه و انبار مواد ناریه',
      'برگزاری دوره‌های آموزشی، مانور آتش‌نشانی/امداد و تامین تجهیزات حفاظت فردی (PPE)',
      'پایش شاخص‌های صفر حادثه و مدیریت پسماند و گردوغبار سایت',
    ],
    categories: ['ایمنی و بازرسی', 'آموزش و مانور HSE', 'بهداشت حرفه‌ای و طب کار', 'محیط زیست و پسماند'],
    presets: [
      {
        reportCategory: 'ایمنی و بازرسی',
        metricName: 'نرخ انطباق ایمنی شیفت‌های معدن و کارخانه',
        unitLabel: 'درصد',
        defaultTarget: 98,
        suggestedActivityDetail: 'انجام بازرسی‌های ایمنی روزانه و رفع فوری موارد ناایمن در پله‌ها و تعمیرگاه',
      },
      {
        reportCategory: 'ایمنی و بازرسی',
        metricName: 'تعداد بازرسی‌های ایمنی و چک‌لیست ناوگان',
        unitLabel: 'مورد',
        defaultTarget: 65,
        suggestedActivityDetail: 'کنترل کپسول‌های آتش‌نشانی، تجهیزات حفاظت فردی و گواهینامه ایمنی اپراتورها',
      },
      {
        reportCategory: 'آموزش و مانور HSE',
        metricName: 'نفر-ساعت آموزش و مانور ایمنی پرسنل',
        unitLabel: 'نفر-ساعت',
        defaultTarget: 240,
        suggestedActivityDetail: 'برگزاری کارگاه‌های ایمنی کار در ارتفاع، برق، آتشباری و اصول رانندگی ایمن معدنی',
      },
      {
        reportCategory: 'بهداشت حرفه‌ای و طب کار',
        metricName: 'معاینات دوره‌ای طب کار و پایش آلاینده‌ها',
        unitLabel: 'نفر',
        defaultTarget: 40,
        suggestedActivityDetail: 'انجام آزمایش‌های شنوایی‌سنجی، اسپیرومتری و پایش گردوغبار سنگ‌شکن',
      },
    ],
  },
  warehouse: {
    unitKey: 'warehouse',
    category: 'زنجیره تامین و ستاد',
    dutySummary:
      'تامین قطعات یدکی ماشین‌آلات سنگین و کارخانه، مدیریت موجودی انبار و سوخت، ثبت حواله‌ها و پیگیری خریدهای بازرگانی.',
    workScopeBullets: [
      'تامین به‌موقع قطعات بحرانی و مصرفی (فیلتر، لاستیک، لاینر، روغن، قطعات هیدرولیک)',
      'مدیریت ورود و خروج کالا، صدور حواله انبار و کنترل نقطه سفارش اقلام',
      'هماهنگی خریدهای داخلی/خارجی و امور بارگیری و فروش محصول',
    ],
    categories: ['پشتیبانی و تامین', 'مدیریت موجودی انبار', 'تامین سوخت و مصرفی', 'بازرگانی و خرید'],
    presets: [
      {
        reportCategory: 'پشتیبانی و تامین',
        metricName: 'نرخ تامین به‌موقع قطعات مصرفی و بحرانی',
        unitLabel: 'درصد',
        defaultTarget: 95,
        suggestedActivityDetail: 'تامین فوری قطعات درخواستی تعمیرگاه و کارخانه بدون توقف خط تولید',
      },
      {
        reportCategory: 'مدیریت موجودی انبار',
        metricName: 'تعداد حواله‌های صادره و اسناد انبار',
        unitLabel: 'حواله',
        defaultTarget: 320,
        suggestedActivityDetail: 'ثبت دقیق ورود و خروج قطعات یدکی، ابزارآلات و انبارگردانی دوره‌ای',
      },
      {
        reportCategory: 'تامین سوخت و مصرفی',
        metricName: 'حجم سوخت (گازوئیل) دریافت و توزیع‌شده',
        unitLabel: 'لیتر',
        defaultTarget: 120000,
        suggestedActivityDetail: 'پایش مصرف روزانه سوخت ناوگان و کنترل مغایرت مخازن سایت',
      },
    ],
  },
  security: {
    unitKey: 'security',
    category: 'انطباق و ایمنی',
    dutySummary:
      'حفاظت فیزیکی از محوطه معدن و تاسیسات، کنترل تردد خودروها و کامیون‌های باربری در گیت و باسکول و صیانت از اموال شرکت.',
    workScopeBullets: [
      'ثبت و کنترل ورود و خروج پرسنل، مهمانان و ناوگان باربری',
      'گشت‌های شبانه‌روزی حفاظتی در انبار قطعات، دپوی مواد معدنی و مخازن سوخت',
      'تطبیق مجوزهای خروج کالا، حواله انبار و قبوض باسکول',
    ],
    categories: ['کنترل تردد و گیت', 'حفاظت فیزیکی و گشت', 'انطباق خروج کالا و باسکول'],
    presets: [
      {
        reportCategory: 'کنترل تردد و گیت',
        metricName: 'تعداد تردد خودروها و کامیون‌های کنترل‌شده',
        unitLabel: 'دستگاه',
        defaultTarget: 2200,
        suggestedActivityDetail: 'کنترل دقیق مجوز ورود و خروج، بارنامه و تطبیق محموله‌های معدنی در گیت باسکول',
      },
      {
        reportCategory: 'حفاظت فیزیکی و گشت',
        metricName: 'شیفت‌های گشت حفاظتی بدون حادثه امنیتی',
        unitLabel: 'شیفت',
        defaultTarget: 90,
        suggestedActivityDetail: 'اجرای کامل گشت‌های کنترلی در محوطه کارخانه، انبارها و پله‌های استخراجی',
      },
    ],
  },
  'it-pmo': {
    unitKey: 'it-pmo',
    category: 'زنجیره تامین و ستاد',
    dutySummary:
      'نگهداری زیرساخت شبکه و ارتباطات رادیویی/اینترنتی معدن و ستاد، پشتیبانی سامانه‌های جامع پرسنلی و باسکول و کنترل پیشرفت پروژه.',
    workScopeBullets: [
      'تضمین پایداری سرورها، دیتابیس سامانه جامع، شبکه داخلی معدن و دوربین‌های مداربسته',
      'پشتیبانی فنی کاربران، رفع تیکت‌های سخت‌افزاری و نرم‌افزاری و پشتیبان‌گیری منظم',
      'تهیه گزارش‌های پیشرفت برنامه تولید و کنترل پروژه برای مدیرعامل',
    ],
    categories: ['زیرساخت شبکه و سرور', 'پشتیبانی و سامانه‌ها', 'امنیت و پشتیبان‌گیری', 'کنترل پروژه و برنامه‌ریزی'],
    presets: [
      {
        reportCategory: 'زیرساخت شبکه و سرور',
        metricName: 'پایداری شبکه، باسکول و دوربین‌های سایت معدن',
        unitLabel: 'درصد',
        defaultTarget: 99.5,
        suggestedActivityDetail: 'پایش مداوم لینک‌های رادیویی معدن، سرور باسکول و دسترسی بدون قطعی سامانه',
      },
      {
        reportCategory: 'پشتیبانی و سامانه‌ها',
        metricName: 'تعداد درخواست‌ها و تیکت‌های پشتیبانی رفع‌شده',
        unitLabel: 'مورد',
        defaultTarget: 45,
        suggestedActivityDetail: 'پشتیبانی سیستم‌های واحدها، آموزش کاربران اکسل/سامانه و نگهداری تجهیزات اداری',
      },
      {
        reportCategory: 'کنترل پروژه و برنامه‌ریزی',
        metricName: 'درصد پیشرفت پروژه‌های توسعه و برنامه‌ریزی معدن',
        unitLabel: 'درصد',
        defaultTarget: 90,
        suggestedActivityDetail: 'تجمیع گزارش‌های روزانه، کنترل انحراف برنامه و بروزرسانی داشبورد مدیریتی',
      },
    ],
  },
  'finance-hr': {
    unitKey: 'finance-hr',
    category: 'زنجیره تامین و ستاد',
    dutySummary:
      'مدیریت حقوق و دستمزد و کارانه، اسناد حسابداری و بودجه، امور قراردادها و پرونده‌های پرسنلی، بیمه و تعهدات کارکنان.',
    workScopeBullets: [
      'محاسبه و تسویه به‌موقع حقوق ماهانه، کارانه، بیمه تامین اجتماعی و مالیات',
      'تکمیل پرونده‌های پرسنلی، قراردادها، طبقه‌بندی مشاغل و ثبت تعهدات و تضامین',
      'کنترل بهای تمام‌شده، نقدینگی و پرداخت به پیمانکاران و تامین‌کنندگان',
    ],
    categories: ['حقوق، کارانه و تسویه', 'امور مالی و بودجه', 'کارگزینی و پرونده پرسنل', 'تعهدات و بیمه'],
    presets: [
      {
        reportCategory: 'حقوق، کارانه و تسویه',
        metricName: 'نرخ تسویه به‌موقع حقوق و کارانه پرسنل',
        unitLabel: 'درصد',
        defaultTarget: 100,
        suggestedActivityDetail: 'کنترل کارکرد، ورود فایل حقوق و کارانه در سامانه و پرداخت طبق تقویم مالی',
      },
      {
        reportCategory: 'کارگزینی و پرونده پرسنل',
        metricName: 'تعداد پرونده‌های پرسنلی و احکام به‌روزرسانی‌شده',
        unitLabel: 'پرونده',
        defaultTarget: 85,
        suggestedActivityDetail: 'ثبت مدارک هویتی، بستگان تحت تکفل، سوابق بیمه و قراردادهای جدید',
      },
      {
        reportCategory: 'امور مالی و بودجه',
        metricName: 'درصد تطبیق هزینه‌ها با بودجه مصوب ماهانه',
        unitLabel: 'درصد',
        defaultTarget: 95,
        suggestedActivityDetail: 'ثبت اسناد بهای تمام‌شده استخراج و کنترل هزینه‌های جاری واحدها',
      },
    ],
  },
};

const KEYWORD_SPECIFIC_PROFILES: Array<{ keywords: string[]; profile: UnitWorkProfile }> = [
  {
    keywords: ['منابع انسانی', 'کارگزینی', 'امور کارکنان', 'امور اداری پرسنل'],
    profile: {
      unitKey: 'hr-custom',
      category: 'منابع انسانی و کارگزینی',
      dutySummary:
        'جذب و استخدام نیرو، مدیریت قراردادها و پرونده‌های پرسنلی، طبقه‌بندی مشاغل، بیمه تکمیلی/تامین اجتماعی و پیگیری تعهدات کارکنان.',
      workScopeBullets: [
        'تکمیل و پایش پرونده‌های پرسنلی، مدارک هویتی و اطلاعات بستگان تحت تکفل',
        'تنظیم قراردادهای کاری، احکام کارگزینی و تطبیق سوابق بیمه مشاغل سخت و زیان‌آور',
        'کنترل کارکرد ماهانه، مرخصی‌ها، کارانه و صدور معرفی‌نامه‌ها و تعهدات',
      ],
      categories: ['امور استخدام و قرارداد', 'پرونده‌ها و طبقه‌بندی مشاغل', 'بیمه و رفاه پرسنل', 'کارکرد و حضور و غیاب'],
      presets: [
        {
          reportCategory: 'پرونده‌ها و طبقه‌بندی مشاغل',
          metricName: 'تعداد پرونده‌های پرسنلی تکمیل و بازبینی‌شده',
          unitLabel: 'پرونده',
          defaultTarget: 100,
          suggestedActivityDetail: 'تکمیل مدارک هویتی، ثبت اطلاعات بستگان و به‌روزرسانی احکام شغلی پرسنل',
        },
        {
          reportCategory: 'امور استخدام و قرارداد',
          metricName: 'تعداد جذب، تمدید قرارداد و تایید کارکرد ماهانه',
          unitLabel: 'نفر',
          defaultTarget: 60,
          suggestedActivityDetail: 'بررسی رزومه‌ها، انعقاد قراردادهای جدید و ارسال کارکرد تاییدشده به واحد حقوق',
        },
        {
          reportCategory: 'بیمه و رفاه پرسنل',
          metricName: 'نرخ پوشش بیمه تکمیلی و خدمات رفاهی پرسنل',
          unitLabel: 'درصد',
          defaultTarget: 100,
          suggestedActivityDetail: 'ارسال لیست بیمه تامین اجتماعی و تکمیلی، بررسی اسناد خسارت درمان و تعهدات',
        },
      ],
    },
  },
  {
    keywords: ['امور مالی', 'مالی و اقتصادی', 'حسابداری', 'خزانه', 'اقتصادی', 'بودجه'],
    profile: {
      unitKey: 'finance-custom',
      category: 'مالی، حسابداری و اقتصادی',
      dutySummary:
        'ثبت اسناد حسابداری، محاسبه بهای تمام‌شده استخراج و فرآوری، مدیریت بودجه و نقدینگی، مالیات، تسویه حقوق/کارانه و کنترل تعهدات بانکی.',
      workScopeBullets: [
        'بستن حساب‌های ماهانه و تهیه گزارش بهای تمام‌شده عملیات معدنی و ناوگان',
        'پرداخت حقوق و دستمزد، کارانه، اسناد خرید قطعات و صورت‌وضعیت پیمانکاران',
        'پایش تعهدات حسابداری، ضمانت‌نامه‌ها، مالیات ارزش افزوده و حقوق',
      ],
      categories: ['حسابداری و اسناد مالی', 'حقوق، دستمزد و کارانه', 'بهای تمام‌شده و بودجه', 'تعهدات و امور بانکی'],
      presets: [
        {
          reportCategory: 'حسابداری و اسناد مالی',
          metricName: 'نرخ بستن به‌موقع اسناد و حساب‌های ماهانه',
          unitLabel: 'درصد',
          defaultTarget: 100,
          suggestedActivityDetail: 'ثبت کامل اسناد هزینه، فاکتورهای خرید قطعات و مغایرت‌گیری حساب‌های بانکی',
        },
        {
          reportCategory: 'حقوق، دستمزد و کارانه',
          metricName: 'تعداد فیش‌ها و اسناد مالی حقوق و کارانه تسویه‌شده',
          unitLabel: 'فیش',
          defaultTarget: 120,
          suggestedActivityDetail: 'کنترل مالیات حقوق، بیمه، کسورات وام و واریز خالص پرداختی و کارانه پرسنل',
        },
        {
          reportCategory: 'بهای تمام‌شده و بودجه',
          metricName: 'انحراف هزینه‌های عملیاتی نسبت به بودجه مصوب',
          unitLabel: 'درصد',
          defaultTarget: 95,
          suggestedActivityDetail: 'تحلیل بهای تمام‌شده هر تن استخراج و فرآوری و کنترل هزینه‌های مازاد',
        },
      ],
    },
  },
  {
    keywords: ['فناوری اطلاعات', 'آی تی', 'کامپیوتر', 'شبکه', 'سامانه'],
    profile: CATALOG_PROFILES['it-pmo'],
  },
  {
    keywords: ['تولید و عملیات', 'تولید', 'عملیات معدن'],
    profile: {
      unitKey: 'production-ops',
      category: 'تولید و عملیات',
      dutySummary:
        'راهبری عملیات تولید و خطوط کاری، کنترل راندمان شیفت‌ها، کاهش توقفات و ضایعات و تحقق برنامه کمی تولید.',
      workScopeBullets: [
        'مدیریت شیفت‌های تولیدی و هماهنگی بین ماشین‌آلات، خطوط و نیروی انسانی',
        'کاهش توقفات خط، کنترل کیفیت و بهینه‌سازی نرخ بهره‌وری',
        'ثبت گزارش تولید واقعی در مقایسه با هدف مصوب ماهانه',
      ],
      categories: ['تولید و راندمان', 'کنترل کیفیت و ضایعات', 'ساعات کارکرد و شیفت'],
      presets: [
        {
          reportCategory: 'تولید و راندمان',
          metricName: 'میزان تولید محقق‌شده در دوره جاری',
          unitLabel: 'تن',
          defaultTarget: 45000,
          suggestedActivityDetail: 'اجرای برنامه تولید در ۳ شیفت با کنترل کامل کیفیت خروجی خطوط',
        },
        {
          reportCategory: 'کنترل کیفیت و ضایعات',
          metricName: 'نرخ راندمان خط و کاهش ضایعات عملیاتی',
          unitLabel: 'درصد',
          defaultTarget: 94,
          suggestedActivityDetail: 'تنظیم فرآیندهای عملیاتی برای جلوگیری از اتلاف مواد و توقف خط',
        },
      ],
    },
  },
  {
    keywords: ['تراش', 'باطله برداری', 'باطله‌برداری'],
    profile: {
      unitKey: 'stripping-custom',
      category: 'عملیات اصلی معدن',
      dutySummary:
        'عملیات تراش پله‌های فوقانی، باطله‌برداری جبهه‌های شمالی و جنوبی، حمل به دامپ باطله و آماده‌سازی مسیر دسترسی به کانسنگ.',
      workScopeBullets: [
        'تراش و تخلیه باطله مطابق طرح هندسی و شیب پایدار معدن',
        'هماهنگی لودر، بیل مکانیکی و دامپتراک‌ها برای حداکثر راندمان باطله‌برداری',
        'تسطیح و نگهداری مسیر دامپ باطله با بولدوزر و گریدر',
      ],
      categories: ['باطله‌برداری', 'تراش و آماده‌سازی پله', 'راندمان ناوگان باطله'],
      presets: [
        {
          reportCategory: 'باطله‌برداری',
          metricName: 'حجم باطله‌برداری جبهه‌های عملیاتی',
          unitLabel: 'مترمکعب',
          defaultTarget: 60000,
          suggestedActivityDetail: 'بارگیری و تخلیه باطله در دامپ‌های مصوب با بهره‌گیری کامل از ناوگان',
        },
        {
          reportCategory: 'تراش و آماده‌سازی پله',
          metricName: 'حجم سنگ و خاک آزادشده روی سینه کار',
          unitLabel: 'مترمکعب',
          defaultTarget: 25000,
          suggestedActivityDetail: 'آزادسازی بلوک جدید استخراج و ایجاد برم ایمنی در جبهه شمالی',
        },
      ],
    },
  },
  {
    keywords: ['مدیریت و پشتیبانی', 'پشتیبانی', 'خدمات', 'اداری', 'دبیرخانه', 'کمپ', 'تغذیه', 'رفاهی'],
    profile: {
      unitKey: 'admin-support',
      category: 'مدیریت، اداری و پشتیبانی',
      dutySummary:
        'پشتیبانی اداری و دبیرخانه مدیرعامل، مدیریت خدمات کمپ و تغذیه پرسنل، اسکان، ایاب‌وذهاب و پیگیری مکاتبات و مصوبات.',
      workScopeBullets: [
        'اداره دبیرخانه، ثبت نامه‌ها، پیگیری مصوبات مدیریتی و هماهنگی جلسات',
        'ارائه خدمات رفاهی، تغذیه، اسکان کمپ معدن و سرویس ایاب‌وذهاب پرسنل',
        'پشتیبانی ملزومات اداری، نظافت و امور خدماتی تمام واحدهای سایت و دفتر',
      ],
      categories: ['خدمات پشتیبانی و کمپ', 'دبیرخانه و مکاتبات', 'ایاب‌وذهاب و تغذیه', 'امور اداری واحدها'],
      presets: [
        {
          reportCategory: 'دبیرخانه و مکاتبات',
          metricName: 'تعداد مکاتبات، نامه‌ها و مصوبات پیگیری‌شده',
          unitLabel: 'مورد',
          defaultTarget: 140,
          suggestedActivityDetail: 'ثبت، ارجاع و پیگیری مکاتبات اداری، بانکی و مصوبات جلسات مدیریت',
        },
        {
          reportCategory: 'خدمات پشتیبانی و کمپ',
          metricName: 'نرخ رضایت و پوشش خدمات رفاهی و کمپ معدن',
          unitLabel: 'درصد',
          defaultTarget: 95,
          suggestedActivityDetail: 'تامین منظم تغذیه شیفت‌ها، اسکان پرسنل اقماری و سرویس حمل‌ونقل کارکنان',
        },
      ],
    },
  },
  {
    keywords: ['آزمایشگاه', 'کنترل کیفیت', 'عیار', 'کوانتومتری'],
    profile: {
      unitKey: 'lab-qc',
      category: 'مهندسی، فنی و کنترل کیفیت',
      dutySummary:
        'آنالیز شیمیایی و فیزیکی نمونه‌های کانسنگ، محصول کارخانه و محموله‌های ارسالی جهت کنترل دقیق عیار و رطوبت.',
      workScopeBullets: [
        'آماده‌سازی، پودر کردن و آنالیز نمونه‌های سینه کار، خوراک کارخانه و باطله',
        'کنترل کیفی محموله‌های بارگیری‌شده جهت تایید مشخصات قرارداد فروش',
        'کالیبراسیون تجهیزات آزمایشگاهی و ثبت گواهی کیفیت هر پارت',
      ],
      categories: ['آنالیز عیار و شیمیایی', 'کنترل کیفیت محصول', 'کالیبراسیون و ایمنی آزمایشگاه'],
      presets: [
        {
          reportCategory: 'آنالیز عیار و شیمیایی',
          metricName: 'تعداد نمونه‌های آنالیزشده عیار و رطوبت',
          unitLabel: 'نمونه',
          defaultTarget: 350,
          suggestedActivityDetail: 'انجام آزمایش‌های عیارسنجی سینه کار، خوراک سنگ‌شکن و محصول ارسالی در موعد مقرر',
        },
        {
          reportCategory: 'کنترل کیفیت محصول',
          metricName: 'نرخ انطباق محموله‌های خروجی با استاندارد فروش',
          unitLabel: 'درصد',
          defaultTarget: 98,
          suggestedActivityDetail: 'کنترل عیار و دانه‌بندی دپوهای فروش و صدور برگ تاییدیه کیفیت',
        },
      ],
    },
  },
  {
    keywords: ['دیسپچینگ', 'کنترل تولید'],
    profile: CATALOG_PROFILES.dispatching,
  },
  {
    keywords: ['تعمیرگاه', 'ماشین آلات', 'ماشين آلات'],
    profile: CATALOG_PROFILES.workshop,
  },
  {
    keywords: ['استخراج', 'معدن کاری', 'معدن‌کاری'],
    profile: CATALOG_PROFILES.extraction,
  },
  {
    keywords: ['حفاری', 'آتشباری', 'اتشباری'],
    profile: CATALOG_PROFILES['drilling-blasting'],
  },
  {
    keywords: ['فرآوری', 'فراوری', 'سنگ شکن', 'سنگ‌شکن'],
    profile: CATALOG_PROFILES.processing,
  },
  {
    keywords: ['حمل', 'ترابری', 'بارگیری', 'باسکول'],
    profile: CATALOG_PROFILES.haulage,
  },
  {
    keywords: ['نگهداری', 'تعمیرات', 'نت', 'تاسیسات'],
    profile: CATALOG_PROFILES.maintenance,
  },
  {
    keywords: ['زمین شناسی', 'زمین‌شناسی', 'اکتشاف', 'نقشه برداری', 'نقشه‌برداری'],
    profile: CATALOG_PROFILES.geology,
  },
  {
    keywords: ['ایمنی', 'بهداشت', 'محیط زیست', 'hse'],
    profile: CATALOG_PROFILES.hse,
  },
  {
    keywords: ['انبار', 'تدارکات', 'بازرگانی', 'خرید'],
    profile: CATALOG_PROFILES.warehouse,
  },
  {
    keywords: ['حراست', 'انتظامات', 'نگهبانی'],
    profile: CATALOG_PROFILES.security,
  },
];

export function getUnitWorkProfile(unitName: string, unitId?: string): UnitWorkProfile {
  if (unitId && CATALOG_PROFILES[unitId]) {
    return CATALOG_PROFILES[unitId];
  }
  const norm = normalizeText(unitName);
  if (unitId === 'all' || !norm || norm === 'all') {
    return {
      unitKey: 'all',
      category: 'تجمیع واحدها',
      dutySummary:
        'پایش و ثبت گزارش‌های عملکردی واحدهای تخصصی معدن مطابق وظایف هر واحد برای ارائه گزارش شفاف به مدیرعامل.',
      workScopeBullets: [
        'ثبت گزارش‌های کمی و کیفی متناسب با مأموریت هر واحد',
        'مقایسه عملکرد دوره جاری در برابر ماه قبل و هدف مصوب',
        'ارسال خودکار خلاصه اقدامات واحد به داشبورد راهبردی مدیرعامل',
      ],
      categories: ['عملکرد تولید و عملیات', 'پشتیبانی و تامین', 'ایمنی و کیفیت', 'اداری و مالی'],
      presets: CATALOG_PROFILES.extraction.presets.slice(0, 2),
    };
  }

  // Exact catalog ID checks by standard name snippets
  for (const item of KEYWORD_SPECIFIC_PROFILES) {
    if (item.keywords.some((kw) => norm.includes(normalizeText(kw)))) {
      return item.profile;
    }
  }

  return {
    unitKey: `custom:${norm}`,
    category: 'واحد اختصاصی معدن / ستاد',
    dutySummary: `ثبت فعالیت‌های عملیاتی، شاخص‌های عملکرد و دستاوردهای دوره واحد «${unitName.trim()}» جهت ارائه مستقیم به مدیرعامل.`,
    workScopeBullets: [
      `ثبت شاخص‌های اصلی فعالیت‌های انجام‌شده در واحد «${unitName.trim()}»`,
      'ارائه شرح کارهای کلیدی، موانع و اقدامات اصلاحی دوره جاری',
      'مقایسه عملکرد ماه جاری با دوره قبل و برنامه هدف واحد',
    ],
    categories: [
      `عملکرد اختصاصی ${unitName.trim()}`,
      'تحقق برنامه و اهداف دوره',
      'کیفیت و بهره‌وری واحد',
      'اقدامات و پیگیری‌ها',
    ],
    presets: [
      {
        reportCategory: `عملکرد اختصاصی ${unitName.trim()}`,
        metricName: `نرخ تحقق برنامه و وظایف دوره ${unitName.trim()}`,
        unitLabel: 'درصد',
        defaultTarget: 95,
        suggestedActivityDetail: `انجام وظایف محوله واحد ${unitName.trim()} مطابق برنامه ماهانه و تحویل گزارش کار به مدیریت`,
      },
      {
        reportCategory: 'اقدامات و پیگیری‌ها',
        metricName: `تعداد فعالیت‌ها / پرونده‌های تکمیل‌شده ${unitName.trim()}`,
        unitLabel: 'مورد',
        defaultTarget: 40,
        suggestedActivityDetail: `خلاصه کارهای انجام‌شده و اقدامات اجرایی واحد ${unitName.trim()} در دوره جاری`,
      },
    ],
  };
}

export function getUnitTemplateRows(unitName = 'کارخانه فرآوری و سنگ‌شکن'): Record<string, any>[] {
  const profile = getUnitWorkProfile(unitName);
  const presets = profile.presets.length > 0 ? profile.presets : CATALOG_PROFILES.processing.presets;
  return presets.slice(0, 3).map((p, idx) => ({
    'دوره (سال-ماه)': '1403-08',
    'نام واحد عملیاتی': unitName,
    'دسته‌بندی / نوع گزارش': p.reportCategory,
    'عنوان شاخص / موضوع فعالیت': p.metricName,
    'مقدار محقق‌شده ماه': idx === 0 ? Math.round(p.defaultTarget * 1.03) : Math.round(p.defaultTarget * 0.97),
    'مقدار ماه قبل': Math.round(p.defaultTarget * 0.92),
    'هدف / برنامه ماه': p.defaultTarget,
    'واحد سنجش (یکا)': p.unitLabel,
    'وضعیت / ارزیابی': idx === 0 ? 'فراتر از برنامه' : 'محقق‌شده',
    'ثبت‌کننده / سرپرست واحد': `مسئول ${unitName}`,
    'توضیحات': p.suggestedActivityDetail,
  }));
}
