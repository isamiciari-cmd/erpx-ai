import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import loginVerificationVideo from '../../assets/login-verification.mp4?url';
import loginCardVideo from '../../assets/login-card-background.mp4?url';
import loginPageVideo from '../../assets/login-page-background.mp4?url';
import {
  AlertCircle, ArrowRight, ArrowUpRight, BarChart3, Eye, EyeOff, Globe,
  Layers3, Package, Pause, Play, ReceiptText,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useLocalizedCopy } from '@/i18n/localizedCopy';
import { LanguageSwitcher } from '../../components/LanguageSwitcher';
import { supabase, isDemoMode, hasSupabaseConfig } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { ThemePreferenceSelect } from './ThemePreferenceSelect';

const LOGIN_INTRO_DURATION_MS = 10_000;
const LOGIN_REQUEST_TIMEOUT_MS = 30_000;
const ACCOUNT_SUFFIX = '@erpx-ai.com';

function localUsername(value: string) {
  const trimmed = value.trim();
  return trimmed.toLowerCase().endsWith(ACCOUNT_SUFFIX) &&
    trimmed.indexOf('@') === trimmed.lastIndexOf('@')
    ? trimmed.slice(0, -ACCOUNT_SUFFIX.length)
    : value;
}
function LoginVerification({ arabic, showVideo }: { arabic: boolean; showVideo: boolean }) {
  const reduceMotion = useReducedMotion();
  const { theme } = useTheme();
  const [videoFailed, setVideoFailed] = useState(false);
  const [videoPlaying, setVideoPlaying] = useState(false);
  const showMotion = showVideo && !reduceMotion && !videoFailed;

  return (
    <main
      className="erpx-login-verification"
      data-theme={theme}
      data-motion={showMotion && videoPlaying}
      dir={arabic ? 'rtl' : 'ltr'}
    >
      {showMotion && (
        <video
          src={loginVerificationVideo}
          autoPlay
          muted
          playsInline
          aria-hidden="true"
          onPlaying={() => setVideoPlaying(true)}
          onError={() => setVideoFailed(true)}
          className="erpx-login-verification-video"
        />
      )}
      <p role="status" className="erpx-login-verification-status">
        {arabic ? 'جارٍ التحقق من الهوية…' : 'Verifying your identity…'}
      </p>
    </main>
  );
}

function DarkWorkspacePreview({ arabic }: { arabic: boolean }) {
  const previewRows = [
    { reference: 'INV-2408', amount: '1,840.00', percentage: 78 },
    { reference: 'INV-2407', amount: '975.00', percentage: 58 },
    { reference: 'INV-2406', amount: '2,420.00', percentage: 94 },
    { reference: 'INV-2405', amount: '680.00', percentage: 46 },
    { reference: 'INV-2404', amount: '1,360.00', percentage: 70 },
  ];

  return (
    <figure className="erpx-login-preview" dir={arabic ? 'rtl' : 'ltr'}>
      <div className="erpx-login-diagram" aria-hidden="true">
        <div className="erpx-login-art-window erpx-login-art-chart">
          <div className="erpx-login-art-title"><BarChart3 size={16} />{arabic ? 'نظرة على المبيعات' : 'Sales overview'}</div>
          <div className="erpx-login-art-total"><bdi>24,850</bdi> <span>{arabic ? 'ر.س' : 'SAR'}</span></div>
          <div className="erpx-login-art-bars" dir="ltr">
            {[27, 40, 31, 55, 49, 67, 53, 78, 63, 92, 76, 100, 86, 96].map((height, index) => (
              <span key={index} style={{ height: height + '%' }} />
            ))}
          </div>
        </div>
        <div className="erpx-login-art-window erpx-login-art-invoices">
          <div className="erpx-login-art-title"><ReceiptText size={16} />{arabic ? 'الفواتير' : 'Invoices'}</div>
          <div className="erpx-login-art-row erpx-login-art-columns">
            <span>{arabic ? 'رقم الفاتورة' : 'Invoice no.'}</span>
            <span>{arabic ? 'المبلغ' : 'Amount'}</span>
            <span>{arabic ? 'التحصيل' : 'Collection'}</span>
          </div>
          {previewRows.map(({ reference, amount, percentage }) => (
            <div className="erpx-login-art-row" key={reference}>
              <bdi>{reference}</bdi><bdi>{amount}</bdi>
              <span className="erpx-login-art-progress"><span style={{ width: percentage + '%' }} /></span>
            </div>
          ))}
        </div>
        <div className="erpx-login-art-tile" data-tile="sales"><BarChart3 size={34} /></div>
        <div className="erpx-login-art-tile" data-tile="inventory"><Package size={29} /></div>
        <div className="erpx-login-art-tile" data-tile="invoices"><ReceiptText size={27} /></div>
      </div>
      <figcaption>{arabic ? 'معاينة ببيانات توضيحية' : 'Preview with sample data'}</figcaption>
    </figure>
  );
}

function LightWorkspacePreview({ arabic }: { arabic: boolean }) {
  return (
    <aside className="erpx-login-preview erpx-login-preview-light">
      <div className="erpx-login-preview-copy">
        <h2>{arabic ? 'تابع أعمالك من مكان واحد' : 'Run your business in one place'}</h2>
        <p>{arabic ? 'المبيعات والمخزون والفوترة في مساحة عمل واحدة.' : 'Sales, inventory, and invoicing in one workspace.'}</p>
      </div>

      <figure className="erpx-login-figure">
        <figcaption>{arabic ? 'معاينة ببيانات توضيحية' : 'Preview with sample data'}</figcaption>
        <div className="erpx-login-sample" aria-hidden="true">
          <div className="erpx-login-sample-main">
            <div className="erpx-login-sample-label">
              <span className="erpx-login-sample-icon"><BarChart3 size={17} /></span>
              {arabic ? 'المبيعات' : 'Sales'}
            </div>
            <div className="erpx-login-sample-amount">
              <strong><bdi>24,850</bdi></strong>
              <span>{arabic ? 'ر.س' : 'SAR'}</span>
            </div>
            <div className="erpx-login-sample-chart" dir="ltr">
              {[34, 45, 39, 64, 51, 72, 60, 92, 78, 100, 87, 96].map((height, index) => (
                <span key={index} style={{ height: height + '%' }} />
              ))}
            </div>
          </div>
          <div className="erpx-login-sample-row">
            <span className="erpx-login-sample-icon" data-type="inventory"><Package size={17} /></span>
            <span>{arabic ? 'المخزون' : 'Inventory'}</span>
            <bdi>128</bdi>
          </div>
          <div className="erpx-login-sample-row">
            <span className="erpx-login-sample-icon" data-type="invoices"><ReceiptText size={17} /></span>
            <span>{arabic ? 'الفواتير' : 'Invoices'}</span>
            <bdi>32</bdi>
          </div>
        </div>
      </figure>
    </aside>
  );
}

interface ProductionLoginProps {
  onLoginSuccess?: () => void;
}

export default function ProductionLogin({ onLoginSuccess }: ProductionLoginProps) {
  const { t, i18n } = useTranslation();
  const copy = useLocalizedCopy();
  const { theme } = useTheme();
  const reduceMotion = useReducedMotion();
  const arabic = (i18n.resolvedLanguage || i18n.language).startsWith('ar');
  const { signIn, currentUser, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const { state } = useLocation();
  const from = state?.from;
  const destination = typeof from === 'string' && /^\/printed-documents\/[\da-f-]{36}$/i.test(from) ? from : '/dashboard';
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [cardMotionPaused, setCardMotionPaused] = useState(false);
  const [cardVideoFailed, setCardVideoFailed] = useState(false);
  const [pageVideoFailed, setPageVideoFailed] = useState(false);
  const [error, setError] = useState(!hasSupabaseConfig && !isDemoMode ? 'إعدادات الاتصال بقاعدة البيانات غير مكتملة. تواصل مع مسؤول النظام.' : '');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [introComplete, setIntroComplete] = useState(false);
  const [signInComplete, setSignInComplete] = useState(false);
  const attemptStartedAt = useRef<number | null>(null);

  useEffect(() => {
    if (!isSubmitting || attemptStartedAt.current === null) return;
    const remaining = LOGIN_INTRO_DURATION_MS - (performance.now() - attemptStartedAt.current);
    const timer = window.setTimeout(() => setIntroComplete(true), Math.max(0, remaining));
    return () => window.clearTimeout(timer);
  }, [isSubmitting]);

  useEffect(() => {
    if (!isSubmitting || !signInComplete || !introComplete || authLoading) return;
    onLoginSuccess?.();
    navigate(destination, { replace: true });
  }, [isSubmitting, signInComplete, introComplete, authLoading, onLoginSuccess, navigate, destination]);

  const accountEmail = () => {
    const name = localUsername(username).trim();
    if (!name) {
      setError(arabic ? 'أدخل اسم المستخدم.' : 'Enter your username.');
      return null;
    }
    if (name.includes('@')) {
      setError(arabic ? 'استخدم اسم المستخدم أو عنوانًا من نطاق erpx-ai.com.' : 'Enter a username or an address from erpx-ai.com.');
      return null;
    }
    if (/\s/.test(name)) {
      setError(arabic ? 'لا يجوز أن يحتوي اسم المستخدم على مسافات.' : 'Your username cannot contain spaces.');
      return null;
    }
    return name + ACCOUNT_SUFFIX;
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (attemptStartedAt.current !== null) return;
    setError('');

    const email = accountEmail();
    if (!email) return;
    if (!password.trim()) {
      setError(arabic ? 'أدخل كلمة المرور.' : 'Enter your password.');
      return;
    }

    attemptStartedAt.current = performance.now();
    setIntroComplete(false);
    setSignInComplete(false);
    setIsSubmitting(true);

    try {
      await signIn(email, password, LOGIN_REQUEST_TIMEOUT_MS);
      setSignInComplete(true);
    } catch (err) {
      console.error('[Login] Unexpected sign-in error:', err);
      setError(err instanceof Error ? err.message : 'Unable to sign in. Please try again.');
      attemptStartedAt.current = null;
      setIsSubmitting(false);
    }
  };

  const handleForgotPassword = async () => {
    if (attemptStartedAt.current !== null) return;
    setError('');
    const email = accountEmail();
    if (!email) return;
    try {
      if (!hasSupabaseConfig || isDemoMode) {
        alert('استعادة كلمة المرور تحتاج اتصالاً مهيأً بقاعدة البيانات.');
        return;
      }
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/reset-password`,
      });

      if (error) {
        alert(copy('Failed to send reset email'));
        return;
      }

      alert(t('auth.passwordResetSent'));
    } catch (err) {
      console.error('Forgot password error:', err);
      alert(copy('Failed to send reset email'));
    }
  };

  if (isSubmitting) return <LoginVerification arabic={arabic} showVideo={!introComplete} />;
  if (authLoading) return <LoginVerification arabic={arabic} showVideo={false} />;
  if (currentUser) return <Navigate to={destination} replace />;

  const hasCardVideo = theme === 'light' && !reduceMotion && !cardVideoFailed;
  const hasPageVideo = theme === 'light' && !reduceMotion && !pageVideoFailed;
  const cardMotionLabel = cardMotionPaused
    ? (arabic ? 'تشغيل حركة الخلفية' : 'Play background animation')
    : (arabic ? 'إيقاف حركة الخلفية' : 'Pause background animation');

  return (
    <main className="erpx-login" data-theme={theme} dir={arabic ? 'rtl' : 'ltr'}>
      {hasPageVideo && !cardMotionPaused && (
        <video
          className="erpx-login-page-video"
          src={loginPageVideo}
          autoPlay
          muted
          loop
          playsInline
          aria-hidden="true"
          onError={() => setPageVideoFailed(true)}
        />
      )}
      <div className="erpx-login-frame">
        {hasCardVideo && !cardMotionPaused && (
          <video
            className="erpx-login-card-video"
            src={loginCardVideo}
            autoPlay
            muted
            loop
            playsInline
            aria-hidden="true"
            onError={() => setCardVideoFailed(true)}
          />
        )}
        <header className="erpx-login-header">
          <Link to="/" className="erpx-login-brand" aria-label="ERPX-AI">
            <span className="erpx-login-mark"><Layers3 size={20} aria-hidden="true" /></span>
            <bdi>ERPX<span>-AI</span></bdi>
          </Link>
          <div className="erpx-login-toolbar">
            {(hasCardVideo || hasPageVideo) && (
              <button
                type="button"
                className="erpx-login-card-motion"
                aria-label={cardMotionLabel}
                title={cardMotionLabel}
                onClick={() => setCardMotionPaused(!cardMotionPaused)}
              >
                {cardMotionPaused ? <Play size={16} aria-hidden="true" /> : <Pause size={16} aria-hidden="true" />}
              </button>
            )}
            <ThemePreferenceSelect className="erpx-login-appearance" />
            <LanguageSwitcher variant="compact" className="erpx-login-language" />
            <Link to="/" className="erpx-login-website">
              <Globe size={16} aria-hidden="true" />
              {t('auth.visitWebsite')}
              <ArrowUpRight size={14} aria-hidden="true" />
            </Link>
          </div>
        </header>

        <div className="erpx-login-layout">
          <section className="erpx-login-panel" dir={arabic ? 'rtl' : 'ltr'} aria-labelledby="login-heading">
            <div className="erpx-login-content">
              <h1 id="login-heading">{t('auth.signIn')}</h1>
              <p className="erpx-login-intro">{t('auth.enterCredentials')}</p>

              {isDemoMode && (
                <p className="erpx-login-notice" role="status">
                  {arabic ? 'وضع تجريبي محلي: لا يمثل اتصالاً بقاعدة بيانات الإنتاج.' : 'Local demo mode. No connection to the production database.'}
                </p>
              )}
              <form onSubmit={handleLogin} className="erpx-login-form" noValidate>
                {error && (
                  <div role="alert" id="login-error" className="erpx-login-error">
                    <AlertCircle size={18} aria-hidden="true" />
                    <p>{error}</p>
                  </div>
                )}

                <div className="erpx-login-field">
                  <label htmlFor="email">{arabic ? 'اسم المستخدم' : 'Username'}</label>
                  <div className="erpx-login-input erpx-login-username" dir="ltr">
                    <input
                      id="email"
                      dir="ltr"
                      aria-describedby={error ? 'login-email-domain login-error' : 'login-email-domain'}
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(localUsername(e.target.value))}
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      required
                      autoComplete="username"
                    />
                    <span id="login-email-domain">{ACCOUNT_SUFFIX}</span>
                  </div>
                </div>

                <div className="erpx-login-field">
                  <label htmlFor="password">{t('auth.password')}</label>
                  <div className="erpx-login-password-wrap" dir="ltr">
                    <input
                      id="password"
                      aria-describedby={error ? 'login-error' : undefined}
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="erpx-login-input erpx-login-password"
                      placeholder="••••••••"
                      required
                      autoComplete="current-password"
                    />
                    <button
                      type="button"
                      aria-controls="password"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? (arabic ? 'إخفاء كلمة المرور' : 'Hide password') : (arabic ? 'إظهار كلمة المرور' : 'Show password')}
                      className="erpx-login-visibility"
                    >
                      {showPassword ? <EyeOff size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}
                    </button>
                  </div>
                  <button type="button" onClick={handleForgotPassword} className="erpx-login-forgot">
                    {t('auth.forgotPassword')}
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={!hasSupabaseConfig && !isDemoMode}
                  className="erpx-login-submit"
                >
                  {t('auth.signIn')}
                  <ArrowRight size={17} aria-hidden="true" />
                </button>
              </form>

              <Link to="/register" className="erpx-login-register">
                {t('auth.registerNewCompany')}
              </Link>
            </div>
          </section>
          {theme === 'dark' ? <DarkWorkspacePreview arabic={arabic} /> : <LightWorkspacePreview arabic={arabic} />}
        </div>
      </div>
    </main>
  );
}
