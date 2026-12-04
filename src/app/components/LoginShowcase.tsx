import { useEffect, useState } from 'react';
import {
  BarChart3, ChevronLeft, ChevronRight, ClipboardList, CreditCard, FileText,
  Package, Pause, Play, Store, Truck, Users, Wallet,
} from 'lucide-react';

const slides = [
  { icon: BarChart3, label: ['المبيعات', 'Sales'], caption: ['إجمالي مبيعات اليوم', 'Total sales today'], value: '24,850', unit: ['ر.س', 'SAR'], detail: ['طلبات مكتملة', 'Completed orders'], count: '64', color: '#c9a1ff', trend: [32, 40, 37, 58, 49, 69, 60, 81, 72, 96] },
  { icon: Package, label: ['المخزون', 'Inventory'], caption: ['أصناف متاحة للبيع', 'Products available for sale'], value: '128', unit: ['صنفًا', 'items'], detail: ['دون الحد الأدنى', 'Below reorder point'], count: '6', color: '#6ee9ca', trend: [61, 58, 70, 58, 82, 76, 79, 91, 86, 97] },
  { icon: FileText, label: ['الفواتير', 'Invoices'], caption: ['فواتير صادرة هذا الشهر', 'Invoices issued this month'], value: '32', unit: ['فاتورة', 'invoices'], detail: ['فواتير مسدّدة', 'Paid invoices'], count: '26', color: '#92bfff', trend: [21, 27, 44, 48, 48, 65, 69, 82, 85, 100] },
  { icon: Store, label: ['نقطة البيع', 'Point of sale'], caption: ['عمليات الوردية الحالية', 'Transactions this shift'], value: '54', unit: ['عملية', 'sales'], detail: ['متوسط قيمة البيع', 'Average sale'], count: 'SAR 86', color: '#ffbd94', trend: [25, 46, 40, 70, 55, 57, 86, 54, 95, 81] },
  { icon: Users, label: ['العملاء', 'Customers'], caption: ['العملاء النشطون', 'Active customers'], value: '246', unit: ['عميلًا', 'customers'], detail: ['عملاء جدد هذا الشهر', 'New this month'], count: '18', color: '#f4a5dc', trend: [32, 40, 49, 56, 70, 68, 71, 82, 90, 99] },
  { icon: CreditCard, label: ['الذمم المدينة', 'Receivables'], caption: ['إجمالي الأرصدة المستحقة', 'Total outstanding balance'], value: '12,400', unit: ['ر.س', 'SAR'], detail: ['فواتير متأخرة', 'Overdue invoices'], count: '4', color: '#ffd28a', trend: [97, 84, 93, 76, 81, 69, 73, 60, 52, 46] },
  { icon: Wallet, label: ['التدفق النقدي', 'Cash flow'], caption: ['صافي التدفق لهذا الشهر', 'Net cash flow this month'], value: '18,690', unit: ['ر.س', 'SAR'], detail: ['مقبوضات الشهر', 'Monthly inflows'], count: 'SAR 29,180', color: '#96e3fb', trend: [33, 46, 31, 43, 57, 52, 68, 81, 74, 96] },
  { icon: Truck, label: ['الموردون', 'Suppliers'], caption: ['الموردون النشطون', 'Active suppliers'], value: '18', unit: ['موردًا', 'suppliers'], detail: ['توريدات قيد الاستلام', 'Deliveries pending'], count: '3', color: '#c6e78c', trend: [44, 44, 53, 60, 60, 69, 79, 78, 90, 90] },
  { icon: ClipboardList, label: ['المشتريات', 'Purchasing'], caption: ['أوامر الشراء المفتوحة', 'Open purchase orders'], value: '12', unit: ['أمرًا', 'orders'], detail: ['بانتظار الاعتماد', 'Awaiting approval'], count: '4', color: '#b2aaff', trend: [39, 51, 45, 66, 50, 84, 75, 93, 78, 91] },
  { icon: BarChart3, label: ['التقارير', 'Reports'], caption: ['مبيعات الشهر الحالي', 'Sales this month'], value: '184,500', unit: ['ر.س', 'SAR'], detail: ['مقارنة بالشهر السابق', 'Compared with last month'], count: '+12%', color: '#83dccb', trend: [30, 41, 52, 43, 62, 59, 80, 73, 89, 100] },
] as const;

export default function LoginShowcase({ arabic, reduceMotion, motionPaused, onMotionToggle }: {
  arabic: boolean;
  reduceMotion: boolean;
  motionPaused: boolean;
  onMotionToggle: () => void;
}) {
  const [index, setIndex] = useState(0);
  const [hovered, setHovered] = useState(false);
  useEffect(() => {
    if (reduceMotion || motionPaused || hovered) return;
    const timer = window.setTimeout(() => setIndex((current) => (current + 1) % slides.length), 5000);
    return () => window.clearTimeout(timer);
  }, [index, reduceMotion, motionPaused, hovered]);

  const locale = arabic ? 0 : 1;
  const displayNumber = new Intl.NumberFormat(arabic ? 'ar-SA' : 'en');
  const slide = slides[index];
  const Icon = slide.icon;
  const Back = arabic ? ChevronRight : ChevronLeft;
  const Forward = arabic ? ChevronLeft : ChevronRight;

  const move = (step: number) => setIndex((current) => (current + step + slides.length) % slides.length);

  return (
    <aside className="login-showcase" aria-label={arabic ? 'معاينات النظام' : 'Workspace previews'}
      onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
      <div className="login-showcase-heading">
        <h2>{arabic ? 'تابع أعمالك من مكان واحد' : 'Run your business in one place'}</h2>
        <p>{arabic ? 'معاينات النظام ببيانات توضيحية' : 'Workspace previews with sample data'}</p>
      </div>
      <article className="login-showcase-card" key={slide.label[1]} data-slide={index + 1}>
        <div className="login-showcase-card-heading">
          <span className="login-showcase-icon" style={{ color: slide.color }}><Icon size={21} aria-hidden="true" /></span>
          <h3>{slide.label[locale]}</h3>
        </div>
        <p className="login-showcase-caption">{slide.caption[locale]}</p>
        <p className="login-showcase-value"><bdi>{slide.value}</bdi><span>{slide.unit[locale]}</span></p>
        <div className="login-showcase-chart" dir="ltr" aria-hidden="true">
          {slide.trend.map((height, column) => (
            <span key={column} style={{ height: height + '%', backgroundColor: slide.color }} />
          ))}
        </div>
        <div className="login-showcase-detail">
          <span>{slide.detail[locale]}</span>
          <bdi>{slide.count}</bdi>
        </div>
      </article>
      <div className="login-showcase-controls">
        <span className="login-showcase-count">
          <bdi>{displayNumber.format(index + 1)} / {displayNumber.format(slides.length)}</bdi>
        </span>
        <div>
          <button type="button" onClick={() => move(-1)} aria-label={arabic ? 'المعاينة السابقة' : 'Previous preview'}><Back size={19} aria-hidden="true" /></button>
          <button type="button" onClick={() => move(1)} aria-label={arabic ? 'المعاينة التالية' : 'Next preview'}><Forward size={19} aria-hidden="true" /></button>
          {!reduceMotion && <button type="button" onClick={onMotionToggle}
            aria-label={motionPaused ? (arabic ? 'تشغيل حركة الخلفية والمعاينات' : 'Resume background and preview motion') : (arabic ? 'إيقاف حركة الخلفية والمعاينات' : 'Pause background and preview motion')}>
            {motionPaused ? <Play size={15} aria-hidden="true" /> : <Pause size={15} aria-hidden="true" />}
          </button>}
        </div>
      </div>
    </aside>
  );
}
