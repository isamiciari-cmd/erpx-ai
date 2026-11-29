import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  ArrowRight, ArrowUpRight, Boxes, Building2, ChartNoAxesCombined, Check,
  CircleDollarSign, FileText, Layers3, Mail, MessageSquare, ReceiptText, ScanLine, ShoppingCart,
} from 'lucide-react';
import './landing-page.css';

const modules = [
  { id: 'sales', icon: ShoppingCart, color: 'violet', ar: 'المبيعات ونقاط البيع', en: 'Sales and POS',
    arText: 'افتح الوردية، امسح الباركود، وسجّل البيع. تابع إيصال العملية وحركة المخزون من نفس مسار العمل.',
    enText: 'Open a shift, scan products, and record a sale. Follow the receipt and inventory movement from the same workflow.',
    arSteps: ['فتح وردية', 'تسجيل بيع', 'مراجعة الإيصال'], enSteps: ['Open a shift', 'Record a sale', 'Review the receipt'] },
  { id: 'inventory', icon: Boxes, color: 'blue', ar: 'المخزون والمشتريات', en: 'Inventory and purchasing',
    arText: 'تابع الكميات حسب المستودع. راجع الأرصدة المنخفضة وجهّز طلب شراء للأصناف المطلوبة.',
    enText: 'Track stock by warehouse, review low quantities, and prepare a purchase request for the items you need.',
    arSteps: ['مراجعة الأرصدة', 'تحديد الأصناف', 'تجهيز طلب شراء'], enSteps: ['Review stock', 'Select items', 'Prepare a purchase request'] },
  { id: 'finance', icon: ReceiptText, color: 'green', ar: 'الفواتير والتحصيل', en: 'Invoicing and collections',
    arText: 'أنشئ الفواتير، سجّل الدفعات، وراجع المبلغ المتبقي لكل عميل من سجل واضح.',
    enText: 'Create invoices, record payments, and review the outstanding balance for each customer.',
    arSteps: ['إنشاء فاتورة', 'تسجيل دفعة', 'مطابقة الذمم'], enSteps: ['Create an invoice', 'Record a payment', 'Reconcile balances'] },
  { id: 'reports', icon: ChartNoAxesCombined, color: 'amber', ar: 'التقارير والفروع', en: 'Reporting and branches',
    arText: 'اعرض مؤشرات المبيعات والتحصيل حسب الفرع والفترة، وأتح لكل فريق البيانات التي يحتاجها حسب صلاحياته.',
    enText: 'Review sales and collections by branch and period, and give teams access according to their roles.',
    arSteps: ['اختيار الفرع', 'تحديد الفترة', 'مراجعة التقرير'], enSteps: ['Choose a branch', 'Select a period', 'Review the report'] },
];

const plans = [
  { id: 'starter', ar: 'المبتدئ', en: 'Starter', monthly: 99, yearly: 990,
    arText: 'للشركات الصغيرة', enText: 'For small businesses' },
  { id: 'business', ar: 'الأعمال', en: 'Business', monthly: 299, yearly: 2990,
    arText: 'للشركات المتوسطة', enText: 'For mid-sized companies' },
  { id: 'enterprise', ar: 'المؤسسات', en: 'Enterprise', monthly: 999, yearly: 9990,
    arText: 'للمؤسسات متعددة الفروع', enText: 'For multi-branch organizations' },
];

const whatsappUrl = 'https://wa.me/966581819226';

export default function LandingPage() {
  const { i18n } = useTranslation();
  const arabic = (i18n.resolvedLanguage || i18n.language).startsWith('ar');
  const local = (ar: string, en: string) => arabic ? ar : en;
  const [activeIndex, setActiveIndex] = useState(0);
  const [yearly, setYearly] = useState(false);
  const active = modules[activeIndex];
  const Icon = active.icon;
  const steps = arabic ? active.arSteps : active.enSteps;
  const subject = encodeURIComponent(local('طلب عرض توضيحي لنظام ERPX-AI', 'ERPX-AI demo request'));
  const formatAmount = (amount: number) => new Intl.NumberFormat(arabic ? 'ar-SA' : 'en', { maximumFractionDigits: 0 }).format(amount);

  return (
    <div className="erpx-landing" lang={arabic ? 'ar' : 'en'} dir={arabic ? 'rtl' : 'ltr'}>
      <header className="landing-header">
        <div className="landing-wrap landing-nav">
          <a href="#top" className="landing-brand" aria-label="ERPX-AI">
            <span className="landing-brand-mark"><Layers3 size={19} aria-hidden="true" /></span>
            <bdi>ERPX<span>-AI</span></bdi>
          </a>
          <nav aria-label={local('أقسام الموقع', 'Site sections')}>
            <a href="#modules">{local('الوحدات', 'Modules')}</a>
            <a href="#pricing">{local('الباقات', 'Plans')}</a>
            <a href="#contact">{local('التواصل', 'Contact')}</a>
          </nav>
          <div className="landing-nav-actions">
            <button type="button" className="landing-language" onClick={() => void i18n.changeLanguage(arabic ? 'en' : 'ar')}
              aria-label={local('عرض الموقع بالإنجليزية', 'View site in Arabic')}>
              {arabic ? 'EN' : 'عربي'}
            </button>
            <Link className="landing-login" to="/login">{local('تسجيل الدخول', 'Sign in')}</Link>
            <a className="landing-nav-demo" href="#contact">{local('اطلب عرضًا توضيحيًا', 'Request a demo')}</a>
          </div>
        </div>
      </header>

      <main id="top">
        <section className="landing-wrap landing-hero">
          <div className="landing-hero-copy">
            <h1>{local('مبيعاتك ومخزونك وفواتيرك', 'Sales, stock and invoicing')} <span>{local('في نظام واحد.', 'in one place.')}</span></h1>
            <p>{local(
              'سجّل البيع من نقطة البيع، وتابع حركة المخزون، وراجع ما حُصّل وما تبقّى من الفواتير لكل فرع.',
              'Record sales at the register, track stock movement, and see what’s been collected or is still due across your branches.',
            )}</p>
            <div className="landing-actions">
              <a className="landing-button landing-button-primary" href="#contact">{local('اطلب عرضًا توضيحيًا', 'Request a demo')}<ArrowRight size={17} aria-hidden="true" /></a>
              <a className="landing-button landing-button-light" href="#modules">{local('استكشف النظام', 'Explore the platform')}</a>
            </div>
          </div>

          <figure className="landing-hero-visual" aria-label={local('معاينة توضيحية لإدارة المبيعات والمخزون', 'Illustrative sales and inventory preview')}>
            <div className="landing-splash-icon landing-splash-cart" aria-hidden="true"><ShoppingCart /></div>
            <div className="landing-splash-icon landing-splash-box" aria-hidden="true"><Boxes /></div>
            <div className="landing-splash-icon landing-splash-scan" aria-hidden="true"><ScanLine /></div>
            <div className="landing-product-preview">
              <div className="landing-preview-toolbar">
                <span className="landing-preview-brand"><Layers3 size={14} aria-hidden="true" /><bdi>ERPX-AI</bdi></span>
                <span className="landing-preview-data">{local('بيانات توضيحية', 'Illustrative data')}</span>
              </div>
              <div className="landing-preview-title">
                <span className="landing-preview-mark"><ChartNoAxesCombined size={19} aria-hidden="true" /></span>
                <div><strong>{local('لوحة التشغيل', 'Operations overview')}</strong><small>{local('فرع جدة', 'Jeddah branch')}</small></div>
              </div>
              <div className="landing-preview-metrics">
                <div><small>{local('المبيعات', 'Sales')}</small><strong><bdi>{formatAmount(24580)}</bdi> <span>{local('ر.س', 'SAR')}</span></strong></div>
                <div><small>{local('التحصيل', 'Collected')}</small><strong><bdi>{formatAmount(18400)}</bdi> <span>{local('ر.س', 'SAR')}</span></strong></div>
              </div>
              <div className="landing-preview-chart">
                <small>{local('المبيعات خلال الأسبوع', 'Sales this week')}</small>
                <div className="landing-bars" aria-hidden="true">
                  {[39, 52, 43, 65, 58, 76, 91].map((height) => <span key={height} style={{ height: `${height}%` }} />)}
                </div>
              </div>
              <div className="landing-preview-row"><ReceiptText size={16} aria-hidden="true" /><span>{local('فاتورة مبيعات', 'Sales invoice')}</span><bdi>INV-0248</bdi><small>{local('مسدّدة', 'Paid')}</small></div>
            </div>
          </figure>
        </section>

        <section id="modules" className="landing-modules">
          <div className="landing-wrap" id="features">
            <div className="landing-section-heading">
              <h2>{local('من أول بيع إلى إقفال اليوم', 'From the first sale to close of day')}</h2>
              <p>{local('استكشف كيف تترابط مهام فريقك في ERPX-AI.', 'See how your team’s workflows connect in ERPX-AI.')}</p>
            </div>
            <div className="landing-module-layout">
              <div className="landing-module-options" aria-label={local('عرض مسارات العمل', 'Explore workflows')}>
                {modules.map((module, index) => {
                  const ModuleIcon = module.icon;
                  return <button key={module.id} type="button" aria-pressed={index === activeIndex} aria-controls="landing-workflow" onClick={() => setActiveIndex(index)}>
                    <span className={`landing-module-icon ${module.color}`}><ModuleIcon size={19} aria-hidden="true" /></span>
                    <span>{local(module.ar, module.en)}</span><ArrowRight className="landing-module-arrow" size={16} aria-hidden="true" />
                  </button>;
                })}
              </div>
              <div id="landing-workflow" className={`landing-module-detail ${active.color}`} aria-live="polite">
                <span className={`landing-module-icon ${active.color}`}><Icon size={26} aria-hidden="true" /></span>
                <h3>{local(active.ar, active.en)}</h3>
                <p>{local(active.arText, active.enText)}</p>
                <ol>{steps.map((step) => <li key={step}><Check size={15} aria-hidden="true" />{step}</li>)}</ol>
              </div>
            </div>
          </div>
        </section>

        <section id="pricing" className="landing-wrap landing-pricing">
          <div className="landing-section-heading">
            <h2>{local('باقات ERPX-AI', 'ERPX-AI plans')}</h2>
            <div className="landing-period" role="group" aria-label={local('فترة الفوترة', 'Billing interval')}>
              <button type="button" aria-pressed={!yearly} onClick={() => setYearly(false)}>{local('شهري', 'Monthly')}</button>
              <button type="button" aria-pressed={yearly} onClick={() => setYearly(true)}>{local('سنوي', 'Yearly')}</button>
            </div>
          </div>
          <div className="landing-plans" aria-live="polite">
            {plans.map((plan) => <article key={plan.id} className={plan.id === 'business' ? 'landing-plan-featured' : undefined}>
              <h3>{local(plan.ar, plan.en)}</h3><p>{local(plan.arText, plan.enText)}</p>
              <div className="landing-price"><strong><bdi>{formatAmount(yearly ? plan.yearly : plan.monthly)}</bdi></strong><span>{local('ر.س', 'SAR')} / {yearly ? local('سنة', 'year') : local('شهر', 'month')}</span></div>
              <Link className="landing-button landing-button-light" to="/register">{local('تسجيل شركة', 'Register a company')}<ArrowUpRight size={16} aria-hidden="true" /></Link>
            </article>)}
          </div>
        </section>

        <section id="contact" className="landing-wrap landing-contact">
          <div className="landing-contact-panel">
            <div>
              <h2>{local('شاهد كيف يعمل', 'See')} <bdi>ERPX-AI</bdi>{local(' مع فريقك', ' in action')}</h2>
              <p>{local('تواصل معنا لترتيب عرض للمبيعات والمخزون والفوترة.', 'Get in touch to arrange a walkthrough of sales, inventory, and invoicing.')}</p>
            </div>
            <div className="landing-actions">
              <a className="landing-button landing-button-primary" href={`mailto:info@erpx-ai.com?subject=${subject}`}><Mail size={17} aria-hidden="true" />{local('راسلنا بالبريد', 'Email us')}</a>
              <a className="landing-button landing-button-light" href={`${whatsappUrl}?text=${subject}`} target="_blank" rel="noopener noreferrer"><MessageSquare size={17} aria-hidden="true" />{local('واتساب', 'WhatsApp')}</a>
            </div>
          </div>
        </section>
      </main>
      <footer className="landing-wrap landing-footer">
        <a href="#top" className="landing-brand"><span className="landing-brand-mark"><Layers3 size={19} aria-hidden="true" /></span><bdi>ERPX<span>-AI</span></bdi></a>
        <div className="landing-footer-links">
          <a href="#modules"><Boxes size={15} aria-hidden="true" />{local('الوحدات', 'Modules')}</a>
          <a href="#pricing"><CircleDollarSign size={15} aria-hidden="true" />{local('الباقات', 'Plans')}</a>
          <a href="#contact"><Building2 size={15} aria-hidden="true" />{local('التواصل', 'Contact')}</a>
          <Link to="/register"><FileText size={15} aria-hidden="true" />{local('تسجيل شركة', 'Register a company')}</Link>
        </div>
      </footer>
    </div>
  );
}
