import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  TrendingUp,
  Users,
  DollarSign,
  AlertCircle,
  Globe,
  Eye,
  EyeOff,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useLocalizedCopy } from '@/i18n/localizedCopy';
import { LanguageSwitcher } from '../../components/LanguageSwitcher';
import { supabase, isDemoMode, hasSupabaseConfig } from '../../lib/supabase';
import { useAuth } from '../../contexts/AuthContext';

const LOGIN_INTRO_DURATION_MS = 10_000;
const LOGIN_REQUEST_TIMEOUT_MS = 30_000;
// Main video from Outcrowd's CoreShift shot on Dribbble.
const LOGIN_INTRO_VIDEO = 'https://cdn.dribbble.com/userupload/42824629/file/original-f0bde744caba8b9b04b7bc81e600350c.mp4';

function LoginVerification({ arabic, showVideo }: { arabic: boolean; showVideo: boolean }) {
  const reduceMotion = useReducedMotion();
  const [videoFailed, setVideoFailed] = useState(false);

  return (
    <main className="min-h-dvh grid place-items-center bg-white p-4 text-slate-900" dir={arabic ? 'rtl' : 'ltr'}>
      <div className="flex w-full max-w-3xl flex-col items-center gap-5">
        {showVideo && !reduceMotion && !videoFailed && (
          <video
            src={LOGIN_INTRO_VIDEO}
            autoPlay
            muted
            playsInline
            loop
            onError={() => setVideoFailed(true)}
            aria-hidden="true"
            className="w-full max-h-[68dvh] object-contain"
          />
        )}
        <p role="status" className="text-center text-sm font-medium">
          {arabic ? 'جارٍ التحقق من الهوية…' : 'Verifying your identity…'}
        </p>
      </div>
    </main>
  );
}

interface ProductionLoginProps {
  onLoginSuccess?: () => void;
}

export default function ProductionLogin({ onLoginSuccess }: ProductionLoginProps) {
  const { t, i18n } = useTranslation();
  const copy = useLocalizedCopy();
  const arabic = (i18n.resolvedLanguage || i18n.language).startsWith('ar');
  const { signIn, currentUser, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const { state } = useLocation();
  const from = state?.from;
  const destination = typeof from === 'string' && /^\/printed-documents\/[\da-f-]{36}$/i.test(from) ? from : '/dashboard';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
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

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (attemptStartedAt.current !== null) return;
    setError('');

    if (!email.trim() || !password.trim()) {
      setError('Please enter both email and password.');
      return;
    }

    attemptStartedAt.current = performance.now();
    setIntroComplete(false);
    setSignInComplete(false);
    setIsSubmitting(true);

    try {
      await signIn(email.trim(), password, LOGIN_REQUEST_TIMEOUT_MS);
      setSignInComplete(true);
    } catch (err) {
      console.error('[Login] Unexpected sign-in error:', err);
      setError(err instanceof Error ? err.message : 'Unable to sign in. Please try again.');
      attemptStartedAt.current = null;
      setIsSubmitting(false);
    }
  };

  const handleForgotPassword = async () => {
    try {
      if (!hasSupabaseConfig || isDemoMode) {
        alert('استعادة كلمة المرور تحتاج اتصالاً مهيأً بقاعدة البيانات.');
        return;
      }
      if (!email) {
        alert(t('auth.enterEmailFirst'));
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
  if (authLoading) return <div role="status" className="min-h-screen bg-black p-8 text-white">
    {arabic ? 'جارٍ التحقق من الهوية…' : 'Verifying your identity…'}
  </div>;
  if (currentUser) return <Navigate to={destination} replace />;

  return (
    <div className="erpx-login flex bg-black">
      {/* Left side - Illustration */}
      <motion.div
        initial={{ opacity: 0, x: -50 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.8 }}
        className="hidden lg:flex lg:w-1/2 bg-gradient-to-br from-gray-950 via-blue-950 to-gray-950 items-center justify-center relative overflow-hidden"
      >
        {/* Background glow */}
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="w-96 h-96 bg-blue-500/10 rounded-full blur-3xl" />
        </div>

        {/* Content */}
        <div className="relative z-10 max-w-md px-8">
          <motion.h2
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.3, duration: 0.6 }}
            className="text-4xl font-bold text-white mb-4"
          >
            {t('welcome.title')}
          </motion.h2>
          <motion.p
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.4, duration: 0.6 }}
            className="text-gray-400 mb-12"
          >
            {t('welcome.subtitle')}
          </motion.p>

          {/* Feature cards */}
          <div className="grid grid-cols-2 gap-4">
            {[
              { icon: BarChart3, label: t('welcome.analytics') },
              { icon: TrendingUp, label: t('welcome.growth') },
              { icon: Users, label: t('welcome.team') },
              { icon: DollarSign, label: t('welcome.revenue') },
            ].map((feature, i) => (
              <motion.div
                key={feature.label}
                initial={{ opacity: 0, scale: 0.8 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ delay: 0.5 + i * 0.1, duration: 0.4 }}
                className="bg-white/5 backdrop-blur-sm border border-white/10 rounded-xl p-4 hover:bg-white/10 transition-all"
              >
                <feature.icon className="w-8 h-8 text-blue-400 mb-2" />
                <p className="text-sm text-gray-300">{feature.label}</p>
              </motion.div>
            ))}
          </div>
        </div>

        {/* Grid overlay */}
        <div className="absolute inset-0 bg-[linear-gradient(rgba(59,130,246,0.03)_1px,transparent_1px),linear-gradient(90deg,rgba(59,130,246,0.03)_1px,transparent_1px)] bg-[size:50px_50px]" />
      </motion.div>

      {/* Right side - Login form */}
      <motion.div
        initial={{ opacity: 0, x: 50 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.8 }}
        className="erpx-login-panel w-full lg:w-1/2"
      >
        {/* Language Switcher and Website Button - Top Right */}
        <div className="erpx-login-toolbar">
          <LanguageSwitcher variant="compact" />
          <Link to="/">
            <motion.div
              initial={{ opacity: 0, y: -20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.2, duration: 0.6 }}
              className="flex items-center gap-2 px-6 py-3 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg text-white transition-all group cursor-pointer"
            >
              <Globe className="w-5 h-5 text-blue-400 group-hover:text-blue-300 transition-colors" />
              <span className="text-sm font-semibold">{t('auth.visitWebsite')}</span>
            </motion.div>
          </Link>
        </div>

        <div className="erpx-login-content w-full max-w-md">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.3, duration: 0.6 }}
            className="mb-12"
          >
            <h1 className="text-3xl font-bold text-white mb-2">{t('auth.signIn')}</h1>
            <p className="text-gray-400">{t('auth.enterCredentials')}</p>
          </motion.div>

          {isDemoMode && <p className="mb-4 text-sm text-amber-400" role="status">وضع تجريبي محلي: لا يمثل اتصالاً بقاعدة بيانات الإنتاج.</p>}
          <form onSubmit={handleLogin} className="space-y-6" aria-busy={isSubmitting}>
            {error && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                role="alert"
                id="login-error"
                className="p-4 bg-red-500/10 border border-red-500/50 rounded-lg flex items-start gap-3"
              >
                <AlertCircle className="w-5 h-5 text-red-500 mt-0.5 flex-shrink-0" />
                <p className="text-sm text-red-400">{error}</p>
              </motion.div>
            )}

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.4, duration: 0.6 }}
            >
              <label htmlFor="email" className="block text-sm text-gray-400 mb-2">
                {t('auth.email')}
              </label>
              <input
                id="email"
                dir="ltr"
                aria-describedby={error ? "login-error" : undefined}
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="erpx-login-input"
                placeholder="you@company.com"
                required
                autoComplete="email"
              />
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.5, duration: 0.6 }}
            >
              <label htmlFor="password" className="block text-sm text-gray-400 mb-2">
                {t('auth.password')}
              </label>
              <div className="relative">
                <input
                  id="password"
                  dir="ltr"
                  aria-describedby={error ? "login-error" : undefined}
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
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? (arabic ? "إخفاء كلمة المرور" : "Hide password") : (arabic ? "إظهار كلمة المرور" : "Show password")}
                  className="erpx-login-visibility"
                >
                  {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.6, duration: 0.6 }}
              className="flex items-center justify-between"
            >
              <button
                type="button"
                onClick={handleForgotPassword}
                className="text-sm text-blue-400 hover:text-blue-300 transition-colors"
              >
                {t('auth.forgotPassword')}
              </button>
            </motion.div>

            <motion.button
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.7, duration: 0.6 }}
              type="submit"
              disabled={isSubmitting || (!hasSupabaseConfig && !isDemoMode)}
              className="erpx-login-submit w-full rounded-lg font-semibold disabled:cursor-not-allowed disabled:opacity-70"
            >
              {isSubmitting ? (arabic ? 'جارٍ تسجيل الدخول…' : 'Signing in…') : t('auth.signIn')}
            </motion.button>
          </form>

          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.8, duration: 0.6 }}
            className="mt-8 space-y-4"
          >
            {/* Register New Company Button */}
            <Link
              to="/register"
              className="block w-full py-3 px-6 erpx-login-register text-white rounded-lg font-semibold transition-all text-center"
            >
              {t('auth.registerNewCompany')}
            </Link>

          </motion.div>
        </div>
      </motion.div>
    </div>
  );
}
