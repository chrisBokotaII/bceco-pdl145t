import React, { lazy, Suspense, useState } from 'react';
import { AlertCircle, Building2, Lock, Mail, WifiOff } from 'lucide-react';
import { motion } from 'motion/react';
import { useApp } from '../../context/AppContext';
import { APP_TITLE, INSTITUTION_REF } from '../../domain/constants';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion';
import { fadeUp, staggerContainer } from '../../motion/presets';
import { PWAInstallButton } from '../common/PWAInstallButton';
import { ThemeSwitcher } from '../common/ThemeSwitcher';

/** True when the SPA is built for Neon/Postgres API (Production / staging preview). */
const USE_NEON_API = import.meta.env.VITE_API_MODE === 'postgres';

/** Compile-time eliminated when VITE_API_MODE=postgres (Production). */
const DemoAccountPicker = USE_NEON_API
  ? null
  : lazy(() => import('./DemoAccountPicker').then((m) => ({ default: m.DemoAccountPicker })));

export const LoginScreen: React.FC = () => {
  const { loginDemo, isOnline } = useApp();
  const reduced = usePrefersReducedMotion();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await loginDemo(email.trim(), password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec de connexion.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickFill = (accEmail: string, accPassword: string) => {
    setEmail(accEmail);
    setPassword(accPassword);
    setError(null);
  };

  const handleQuickLogin = async (accEmail: string, accPassword: string) => {
    setEmail(accEmail);
    setPassword(accPassword);
    setError(null);
    setSubmitting(true);
    try {
      await loginDemo(accEmail, accPassword);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec de connexion.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-app-page flex flex-col">
      {!USE_NEON_API ? (
        <div className="bg-amber-50 border-b border-amber-200 px-3 sm:px-4 py-2 text-xs font-medium text-amber-950">
          <p className="text-center">
            Environnement de démonstration — données fictives, hors Production opérationnelle.
          </p>
        </div>
      ) : null}

      <main className="flex-1 flex items-center justify-center p-4 sm:p-8 lg:p-12">
        <motion.div
          className="w-full max-w-6xl bg-app-card border border-app-border rounded-lg overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch shadow-sm"
          initial={reduced ? false : { opacity: 0, y: 16, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: reduced ? 0 : 0.45, ease: [0.22, 1, 0.36, 1] }}
        >
          <section className="lg:col-span-5 bg-app-sidebar text-white p-8 lg:p-10 flex flex-col justify-between">
            <motion.div
              className="space-y-6"
              variants={staggerContainer}
              initial={reduced ? false : 'hidden'}
              animate="show"
            >
              <motion.div variants={fadeUp} className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-md bg-blue-600/20 border border-blue-400/30 flex items-center justify-center shrink-0">
                  <Building2 className="w-5 h-5 text-blue-200" />
                </div>
                <div>
                  <p className="text-xs text-blue-200 font-medium tracking-wide">
                    République Démocratique du Congo
                  </p>
                  <p className="text-sm font-semibold text-white">{INSTITUTION_REF}</p>
                </div>
              </motion.div>

              <motion.h1
                variants={fadeUp}
                className="text-2xl sm:text-3xl font-bold tracking-tight text-white [text-wrap:balance]"
              >
                {APP_TITLE}
              </motion.h1>
            </motion.div>

            <div className="pt-5 mt-8">
              <PWAInstallButton compact />
            </div>
          </section>

          <section className="lg:col-span-7 p-6 sm:p-8 lg:p-10 flex flex-col justify-center">
            <motion.div
              className="max-w-lg w-full mx-auto space-y-6"
              variants={staggerContainer}
              initial={reduced ? false : 'hidden'}
              animate="show"
            >
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-app-primary">Connexion à la plateforme</h2>
                  <p className="text-sm text-app-secondary mt-1">
                    {USE_NEON_API
                      ? 'Saisissez vos identifiants professionnels BCECO pour accéder à la plateforme.'
                      : 'Sélectionnez un compte de démonstration préconfiguré pour accéder à la plateforme.'}
                  </p>
                </div>
                <ThemeSwitcher variant="segmented" showLabel className="shrink-0" />
              </div>

              {!isOnline && (
                <div className="border border-amber-300 bg-amber-50 rounded-md p-3 flex items-start gap-2.5 text-xs text-amber-900">
                  <WifiOff className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                  <span>
                    Connexion réseau absente. Si vous avez déjà ouvert une session sur cet appareil,
                    rechargez ou reconnectez-vous pour synchroniser vos fiches locales.
                  </span>
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="border border-red-300 bg-red-50 rounded-md p-3 flex items-start gap-2.5 text-xs text-red-800"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">
                    {USE_NEON_API
                      ? 'Authentification sécurisée'
                      : 'Adaptateur de démonstration isolé (comptes fictifs)'}
                  </span>
                  <span className="text-xs text-slate-500">
                    {USE_NEON_API ? 'Environnement opérationnel' : 'Contrôle RBAC actif'}
                  </span>
                </div>

                <div>
                  <label htmlFor="login-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Adresse e-mail professionnelle
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="login-email"
                      type="email"
                      required
                      autoComplete="username"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder={USE_NEON_API ? 'prenom.nom@bceco.cd' : 'email@example.test'}
                      className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-md bg-white text-slate-900 focus:border-blue-700 focus:ring-1 focus:ring-blue-700"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="login-password" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Mot de passe
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="login-password"
                      type="password"
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-md bg-white text-slate-900 focus:border-blue-700 focus:ring-1 focus:ring-blue-700"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 px-4 bg-[#0F2544] text-white text-sm font-semibold rounded-md hover:bg-[#16325B] disabled:opacity-60 transition-colors min-h-[44px]"
                >
                  {submitting
                    ? 'Authentification en cours…'
                    : USE_NEON_API
                      ? 'Se connecter'
                      : 'Se connecter (Mode Démonstration)'}
                </button>
              </form>

              {!USE_NEON_API && DemoAccountPicker ? (
                <Suspense fallback={null}>
                  <DemoAccountPicker
                    email={email}
                    submitting={submitting}
                    onQuickFill={handleQuickFill}
                    onQuickLogin={handleQuickLogin}
                  />
                </Suspense>
              ) : null}
            </motion.div>
          </section>
        </motion.div>
      </main>
    </div>
  );
};
