import React, { useState } from 'react';
import {
  Eye,
  EyeOff,
  Lock,
  User,
  ArrowRight,
  AlertCircle,
  CheckCircle2,
  Factory,
  ChevronDown,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import { BrandMark } from './BrandMark';
import { usePortalConfig, DEFAULT_PORTAL_CONFIG } from '../lib/portalConfig';

const FACILITY_IMAGE = '/src/assets/images/forteflex_industrial_facility_1795090606698.jpg';

export function LoginScreen() {
  const { login, redeemLink } = useAuth();
  const [useLink, chooseLink] = useState(false);
  const [link, setLink] = useState('');
  const config = usePortalConfig();
  const portalConfig = config || DEFAULT_PORTAL_CONFIG;
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(() =>
    window.location.search.includes('recovery=expired') ||
    window.location.hash.includes('error_code=otp_expired')
      ? 'Link inválido ou expirado. Solicite outro em Esqueci minha senha.'
      : null,
  );
  const [imgFailed, setImgFailed] = useState(false);

  const [recoveryMode, setRecoveryMode] = useState(
    () => new URLSearchParams(window.location.search).has('recuperar'),
  );
  const [recoveryIdentifier, setRecoveryIdentifier] = useState('');
  const [recoveryMessage, setRecoveryMessage] = useState<string | null>(null);
  const [recoverySubmitting, setRecoverySubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!identifier.trim() || !password) {
      setError('Preencha usuário ou e-mail e senha para entrar.');
      return;
    }

    setSubmitting(true);
    try {
      await login(identifier.trim(), password);
    } catch (err: any) {
      setError(err.message || 'Não foi possível realizar o acesso.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setRecoveryMessage(null);
    if (!recoveryIdentifier.trim()) {
      setError('Informe seu usuário ou e-mail para solicitar a recuperação de senha.');
      return;
    }

    setRecoverySubmitting(true);
    try {
      if (useLink) {
        setLink('');
        await redeemLink(link, recoveryIdentifier);
        return;
      }
      const res = await api.recoverPassword(recoveryIdentifier.trim());
      setRecoveryMessage(res.message);
      chooseLink(true);
    } catch (err: any) {
      setError(err.message || 'Erro ao solicitar recuperação.');
    } finally {
      setRecoverySubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Left Institutional Visual Column */}
      <div
        className="relative lg:w-[46%] min-h-[240px] lg:min-h-screen overflow-hidden flex flex-col justify-between p-8 lg:p-12"
        style={{ backgroundColor: portalConfig.accentColor }}
      >
        {!imgFailed ? (
          <img
            src={FACILITY_IMAGE}
            alt="Linha de produção industrial novo.forteflex"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover opacity-55"
          />
        ) : (
          <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-40">
            <Factory className="w-32 h-32 text-teal-300/30" />
          </div>
        )}
        <div
          className="absolute inset-0"
          style={{
            background: `linear-gradient(to top, ${portalConfig.accentColor}f5, ${portalConfig.accentColor}cc, ${portalConfig.accentColor}99)`,
          }}
        />

        <div className="relative z-10">
          <BrandMark variant="light" size="lg" />
        </div>

        <div className="relative z-10 max-w-lg mt-12 lg:mt-0">
          <p className="text-xs font-medium tracking-wide text-teal-300 mb-3">{portalConfig.tagline}</p>
          <h1
            className="text-2xl sm:text-3xl lg:text-4xl font-display font-bold text-white leading-tight mb-4"
            style={{ textWrap: 'balance' }}
          >
            {portalConfig.heading}
          </h1>
          <p className="text-sm sm:text-base text-slate-200/90 leading-relaxed mb-8">
            {portalConfig.description}
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-6 border-t border-white/15 text-slate-100">
            {(portalConfig.pillars || DEFAULT_PORTAL_CONFIG.pillars).map((pillar, idx) => (
              <div key={idx}>
                <div className="text-xs text-teal-300 mb-1">{pillar.title}</div>
                <div className="text-sm font-medium">{pillar.subtitle}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Right Authentication Form Column */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-10 lg:p-16 bg-slate-50">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-7 sm:p-9">
          <div className="mb-7">
            <div className="lg:hidden mb-5">
              <BrandMark variant="dark" size="md" />
            </div>
            <h2 className="text-2xl font-display font-bold text-[#0a3832]">
              {recoveryMode ? 'Recuperar acesso' : 'Acesso ao sistema'}
            </h2>
            <p className="text-sm text-slate-500 mt-1.5">
              {recoveryMode
                ? useLink
                  ? 'Volte ao e-mail e copie o link sem abrir. Cole abaixo para validar neste portal.'
                  : 'Informe o e-mail cadastrado. Mantenha esta página aberta e não clique no botão do e-mail.'
                : 'Entre com seu usuário ou e-mail individual para acessar sua área de trabalho.'}
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-5 p-3.5 rounded-lg bg-red-50 border border-red-200 flex items-start gap-2.5 text-sm text-red-800"
            >
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {recoveryMessage && (
            <div
              role="status"
              className="mb-5 p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 flex items-start gap-2.5 text-sm text-emerald-800"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>{recoveryMessage}</span>
            </div>
          )}

          {!recoveryMode ? (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="login-identifier" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Usuário ou e-mail
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="login-identifier"
                    type="text"
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="ex.: carlos.silva ou nome@forteflex.com.br"
                    className="w-full min-h-[44px] pl-10 pr-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600 transition-colors"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="login-password" className="block text-sm font-medium text-slate-700">
                    Senha
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setRecoveryMessage(null);
                      setRecoveryIdentifier(identifier.includes('@') ? identifier.trim() : '');
                      setRecoveryMode(true);
                    }}
                    className="text-xs font-medium text-teal-700 hover:text-teal-800 focus-visible:outline-none focus-visible:underline"
                  >
                    Esqueci minha senha
                  </button>
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Digite sua senha"
                    className="w-full min-h-[44px] pl-10 pr-11 py-2.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600 transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Ocultar senha' : 'Visualizar senha'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-slate-400 hover:text-slate-700 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                style={{ backgroundColor: submitting ? undefined : portalConfig.accentColor }}
                className="w-full min-h-[46px] mt-2 px-4 py-2.5 bg-teal-700 hover:opacity-95 disabled:bg-teal-400 text-white font-medium text-sm rounded-lg flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-sm"
              >
                <span>{submitting ? 'Autenticando...' : 'Entrar no sistema'}</span>
                {!submitting && <ArrowRight className="w-4 h-4" />}
              </button>
            </form>
          ) : (
            <form onSubmit={handleRecovery} className="space-y-4">
              <button
                type="button"
                disabled={recoverySubmitting}
                className="font-semibold text-sm text-teal-800 underline"
                onClick={() => {
                  chooseLink(!useLink);
                  setLink('');
                  setError(null);
                  setRecoveryMessage(null);
                }}
              >
                {useLink ? 'Solicitar novo e-mail' : 'Já tenho o link do e-mail'}
              </button>
              <div>
                <label
                  htmlFor="recover-identifier"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  E-mail corporativo cadastrado
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="recover-identifier"
                    required
                    type="email"
                    value={recoveryIdentifier}
                    onChange={(e) => setRecoveryIdentifier(e.target.value)}
                    placeholder="nome@forteflex.com.br"
                    className="w-full min-h-[44px] pl-10 pr-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                  />
                </div>
              </div>

              {useLink && (
                <label className="block text-sm font-medium text-slate-800">
                  Link original de recuperação
                  <span className="block text-xs mt-1 mb-2">
                    No e-mail mais recente, clique com o botão direito em Reset Password e selecione Copiar endereço do link. No celular, pressione e segure para copiar. Não cole endereços localhost.
                  </span>
                  <input
                    type="password"
                    required
                    autoComplete="off"
                    value={link}
                    onChange={(e) => setLink(e.target.value)}
                    placeholder="Cole o link aqui"
                    className="w-full border rounded-lg p-3 bg-white"
                  />
                </label>
              )}
              <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                <button
                  type="submit"
                  disabled={recoverySubmitting}
                  className="flex-1 min-h-[44px] px-4 py-2.5 bg-teal-700 hover:bg-teal-800 text-white font-medium text-sm rounded-lg transition-colors cursor-pointer"
                >
                  {recoverySubmitting ? 'Aguarde…' : useLink ? 'Validar link' : 'Solicitar redefinição'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLink('');
                    chooseLink(false);
                    window.history.replaceState(null, '', window.location.pathname);
                    setRecoveryMode(false);
                    setError(null);
                    setRecoveryMessage(null);
                  }}
                  className="min-h-[44px] px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium text-sm rounded-lg transition-colors cursor-pointer"
                >
                  Voltar ao login
                </button>
              </div>
            </form>
          )}

          <p className="mt-5 text-xs text-slate-500">
            Use seu usuário e senha. Para redefinir uma senha sem e-mail, procure o administrador.
          </p>
        </div>
      </div>
    </div>
  );
}
