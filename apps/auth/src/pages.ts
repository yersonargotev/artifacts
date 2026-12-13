import { createHash } from 'node:crypto';
import { colors } from '@artifacts/palette';
import { isMetadataDocumentUrlAllowed } from './metadata-worker.ts';
import { redirectDestination } from './redirects.ts';

function consentDetails(url: URL): string {
  const clientId = url.searchParams.get('client_id') ?? '';
  const verified = isMetadataDocumentUrlAllowed(clientId);
  const badge = verified ? `Cliente verificado de ${new URL(clientId).host}` : 'Cliente no verificado';
  return `<p id="verification">${escape(badge)}</p><p id="redirect">Si aceptas, el acceso se enviará a <strong>${escape(redirectDestination(url.searchParams.get('redirect_uri')))}</strong>.</p>`;
}

// Dark takes the panel's Grafito tokens; light keeps the sign-in page's own colors.
const grafito = colors.dark;
const style = `
:root{--fg:#132943;--bg:#eaf0f5;--side:#dce6ef;--edge:#c7d5e3;--mark:#3154d9;--danger:#a32035;--field:white;--field-edge:#9baec2;--primary:#3154d9;--on-primary:white;--link:#2546c0;--ring:#6885ff;color-scheme:light;font-family:Optima,Candara,'Segoe UI',sans-serif;color:var(--fg);background:var(--bg)}@media(prefers-color-scheme:dark){:root{--fg:${grafito.text};--bg:${grafito.bg};--side:${grafito.bgChrome};--edge:${grafito.border};--mark:${grafito.accent};--danger:${grafito.danger};--field:${grafito.bgRaised};--field-edge:${grafito.borderStrong};--primary:${grafito.accent};--on-primary:${grafito.onAccent};--link:${grafito.accent};--ring:${grafito.accent};color-scheme:dark}input{color:var(--fg)}}*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;grid-template-columns:minmax(220px,1fr) minmax(320px,1.4fr)}aside{padding:clamp(28px,6vw,90px);display:flex;flex-direction:column;justify-content:space-between;background:var(--side);border-right:1px solid var(--edge)}aside strong{font-size:28px;font-weight:600;letter-spacing:-1px}.mark{font-family:Georgia,serif;font-size:clamp(140px,20vw,300px);line-height:1;color:var(--mark)}aside p{max-width:25ch;line-height:1.5}main{align-self:center;padding:48px clamp(28px,7vw,110px);max-width:690px}h1{font-size:clamp(30px,4vw,44px);font-weight:500;line-height:1.1;letter-spacing:-1px;margin:0 0 24px}p,li{line-height:1.6}[hidden]{display:none!important}fieldset{border:0;padding:0;margin:0;min-width:0;display:grid;gap:12px}#code-email{overflow-wrap:anywhere}#code-status{font-weight:600;margin:0}#code-hint{margin:0}button:disabled{opacity:.55;cursor:default}.field-error{color:var(--danger);margin:0}.field-error:empty{display:none}form{display:grid;gap:12px;margin:28px 0}input{font:inherit;padding:13px;background:var(--field);border:1px solid var(--field-edge);border-radius:4px;width:100%}button{font:inherit;font-weight:600;background:var(--primary);color:var(--on-primary);border:0;border-radius:4px;padding:14px 20px;cursor:pointer;margin-top:8px}.secondary{background:transparent;border:1px solid var(--field-edge);color:var(--fg)}a{color:var(--link)}.link{background:none;border:0;padding:0;margin:0;color:var(--link);font-weight:500;text-decoration:underline}#identity{overflow-wrap:anywhere}input:focus-visible,button:focus-visible,a:focus-visible{outline:3px solid var(--ring);outline-offset:3px}#error{color:var(--danger);min-height:24px}@media(max-width:650px){body{display:block}aside{padding:24px;border-right:0;border-bottom:1px solid var(--edge)}aside .mark,aside p{display:none}main{padding:40px 24px}}`;
const sha256 = (source: string) => `'sha256-${createHash('sha256').update(source).digest('base64')}'`;
const styleHash = sha256(style);

function escape(value: string) { return value.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!); }

export function authPage(url: URL, dashboard: string, name?: string, emailCodeEnabled = false): Response {
  const consent = url.pathname === '/consent';
  const revoke = url.pathname === '/revoke-all';
  const title = revoke ? 'Cerrar todas las sesiones' : consent ? 'Conectar una herramienta' : 'Tu cuenta de Artifacts';
  const content = revoke
    ? `<p>Se cerrarán tus sesiones en el panel y en las herramientas conectadas.</p><form method="post" action="/revoke-all"><button>Cerrar todas las sesiones</button></form><a href="${escape(dashboard)}">Volver al panel</a>`
    : consent
    ? `<p id="client">Revisando la solicitud…</p>${consentDetails(url)}<ul id="scopes"></ul><form id="consent"><button name="accept" value="true">Permitir acceso</button><button name="accept" value="false" class="secondary">Cancelar</button></form>`
    : `<p>Inicia sesión para abrir tu espacio y conectar tus herramientas.</p>${emailCodeEnabled ? `<p id="identity" hidden><span id="identity-email"></span> <button id="change-email" type="button" class="link">Cambiar</button></p>` : ''}<form id="signin" method="post" action="/api/auth/sign-in/email"><label for="email" id="email-label">Correo electrónico</label><input id="email" name="email" type="email" autocomplete="username" required><label for="password" id="password-label">Contraseña</label><input id="password" name="password" type="password" autocomplete="current-password" required><button>Iniciar sesión</button></form>${emailCodeEnabled ? `<form id="email-code" method="post" action="/api/auth/sign-in/email-otp"><button id="request-code" class="secondary">Recibir código</button><fieldset id="code-fields" hidden disabled><p id="code-status" role="status">Revisa tu correo</p><label for="otp">Código de acceso</label><p id="code-hint">Si este correo tiene acceso, te enviamos un código de 6 dígitos.</p><input id="otp" name="otp" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" minlength="6" maxlength="6" aria-describedby="code-hint code-error" required><p id="code-error" class="field-error" role="alert"></p><button>Iniciar sesión</button><button id="resend-code" type="button" class="secondary">Recibir otro código</button><button id="use-password" type="button" class="secondary">Usar contraseña</button></fieldset></form>` : ''}<form id="continuation" method="post" action="/api/auth/oauth2/continue" hidden><button>Continuar</button></form>${name ? `<p>Sesión actual de ${escape(name)}.</p><a href="${escape(dashboard)}">Abrir el panel</a>` : ''}`;
  const script = `
const error = document.querySelector('#error');
const query = location.search.slice(1);
const dashboard = ${JSON.stringify(dashboard).replace(/</g, '\\u003c')};
async function post(path, body) {
  const response = await fetch(path, {method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify(body)});
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const failure = new Error('No se pudo completar la solicitud. Revisa tus datos e inténtalo de nuevo.');
    failure.status = response.status;
    failure.retryAt = ['X-Retry-After', 'Retry-After'].map(name => {
      const retry = response.headers.get(name);
      const seconds = retry && /^\\d+(?:\\.\\d+)?$/.test(retry.trim()) ? Number(retry) : NaN;
      return Number.isFinite(seconds) ? Date.now() + seconds * 1000 : Date.parse(retry || '');
    }).find(Number.isFinite);
    throw failure;
  }
  return result;
}
const signIn = document.querySelector('#signin');
if (signIn) {
  const email = document.querySelector('#email');
  const password = document.querySelector('#password');
  const submit = signIn.querySelector('button');
  const continuation = document.querySelector('#continuation');
  const codeForm = document.querySelector('#email-code');
  const otp = document.querySelector('#otp');
  const codeError = document.querySelector('#code-error');
  const requestCode = document.querySelector('#request-code');
  const resendCode = document.querySelector('#resend-code');
  const usePassword = document.querySelector('#use-password');
  const identity = document.querySelector('#identity');
  const changeEmail = document.querySelector('#change-email');
  // Screens: email, password, code, continuation. Pending: send, signIn, redeem, continue.
  const state = {screen:codeForm ? 'email' : 'password', pending:'', email:'', retryAt:{request:0, redeem:0}};
  let retryTimer;
  function render() {
    clearTimeout(retryTimer);
    const {screen, pending} = state;
    const busy = Boolean(pending);
    const continuing = screen === 'continuation';
    signIn.hidden = screen === 'code' || continuing;
    signIn.setAttribute('aria-busy', String(busy));
    for (const control of signIn.elements) control.disabled = busy || screen === 'code' || continuing;
    continuation.hidden = !continuing || busy;
    continuation.querySelector('button').disabled = !continuing || busy;
    if (!codeForm) return;
    const identified = screen !== 'email';
    identity.hidden = !identified || continuing;
    document.querySelector('#identity-email').textContent = state.email;
    changeEmail.disabled = busy;
    for (const element of [document.querySelector('#email-label'), email]) element.hidden = identified;
    for (const element of [document.querySelector('#password-label'), password]) element.hidden = screen !== 'password';
    if (screen !== 'password') password.disabled = true;
    if (screen === 'email' && Date.now() < state.retryAt.request) submit.disabled = true;
    submit.textContent = screen === 'email' ? (pending === 'send' ? 'Enviando código…' : 'Continuar') : 'Iniciar sesión';
    codeForm.hidden = screen === 'email' || continuing;
    codeForm.setAttribute('aria-busy', String(busy));
    requestCode.hidden = screen !== 'password';
    // The first submit button is the form's default, so Enter in the code field needs this one out of the way.
    requestCode.type = screen === 'password' ? 'submit' : 'button';
    requestCode.disabled = busy || screen !== 'password' || Date.now() < state.retryAt.request;
    requestCode.textContent = pending === 'send' ? 'Solicitando código…' : 'Recibir código';
    const fields = document.querySelector('#code-fields');
    fields.hidden = screen !== 'code';
    fields.disabled = screen !== 'code' || busy;
    otp.disabled = screen !== 'code' || busy;
    fields.querySelector(':scope > button').disabled = screen !== 'code' || busy || Date.now() < state.retryAt.redeem;
    fields.querySelector(':scope > button').textContent = pending === 'redeem' ? 'Verificando…' : 'Iniciar sesión';
    resendCode.disabled = screen !== 'code' || busy || Date.now() < state.retryAt.request;
    usePassword.disabled = screen !== 'code' || busy;
    const deadlines = Object.values(state.retryAt).filter(deadline => deadline > Date.now());
    if (deadlines.length) retryTimer = setTimeout(render, Math.min(...deadlines) - Date.now() + 20);
  }
  function clearSecrets() { password.value = ''; if (otp) otp.value = ''; }
  function clearErrors() {
    error.textContent = '';
    if (!codeError) return;
    codeError.textContent = '';
    otp.removeAttribute('aria-invalid');
  }
  // Only this device remembers that an address last signed in with its password, so the server never says which method an address has.
  const passwordMemory = 'artifacts-sign-in-password';
  function rememberMethod(address, usedPassword) {
    try {
      const key = address.trim().toLowerCase();
      if (usedPassword) localStorage.setItem(passwordMemory, key);
      else if (localStorage.getItem(passwordMemory) === key) localStorage.removeItem(passwordMemory);
    } catch {}
  }
  function prefersPassword(address) {
    try { return localStorage.getItem(passwordMemory) === address.trim().toLowerCase(); } catch { return false; }
  }
  function show(screen, focus) {
    state.screen = screen;
    clearSecrets();
    clearErrors();
    render();
    focus.focus();
  }
  async function continueAfterSignIn() {
    state.screen = 'continuation';
    state.pending = 'continue';
    clearSecrets();
    error.textContent = '';
    render();
    try {
      if (!query) { location.assign(dashboard); return; }
      const result = await post('/api/auth/oauth2/continue', {postLogin:true, oauth_query:query});
      location.assign(result.url || result.redirect_uri);
    } catch {
      state.pending = '';
      error.textContent = 'No se pudo continuar. Inténtalo de nuevo.';
      render();
      continuation.querySelector('button').focus();
    }
  }
  continuation.addEventListener('submit', event => {
    event.preventDefault();
    if (state.screen === 'continuation' && !state.pending) void continueAfterSignIn();
  });
  signIn.addEventListener('submit', async event => {
    event.preventDefault();
    if (state.pending) return;
    if (state.screen === 'email') {
      state.email = email.value.trim();
      if (prefersPassword(state.email)) show('password', password);
      else await sendCode();
      return;
    }
    if (state.screen !== 'password') return;
    state.pending = 'signIn';
    error.textContent = '';
    const body = {email:email.value, password:password.value};
    render();
    try {
      await post('/api/auth/sign-in/email', body);
      if (codeForm) rememberMethod(body.email, true);
      state.pending = '';
      await continueAfterSignIn();
    } catch {
      state.pending = '';
      error.textContent = 'No se pudo completar la solicitud. Revisa tus datos e inténtalo de nuevo.';
      render();
    }
  });
  ${emailCodeEnabled ? `async function sendCode() {
    if (state.pending || state.screen === 'continuation' || Date.now() < state.retryAt.request) return;
    state.pending = 'send';
    clearSecrets();
    clearErrors();
    render();
    try {
      await post('/api/auth/email-otp/send-verification-otp', {email:state.email, type:'sign-in'});
      state.pending = '';
      state.screen = 'code';
      render();
      otp.focus();
    } catch (failure) {
      state.pending = '';
      // A failed send from the first screen still advances, so the password stays one step away.
      if (state.screen === 'email') state.screen = 'code';
      showFailure(failure, 'request');
      render();
      if (state.screen === 'code') otp.focus();
    }
  }
  function showFailure(failure, action) {
    if (failure.status === 429) {
      if (Number.isFinite(failure.retryAt) && failure.retryAt > Date.now()) state.retryAt[action] = failure.retryAt;
      error.textContent = 'Has hecho demasiados intentos. Espera un momento y vuelve a intentarlo.';
    } else if (action === 'redeem' && failure.status === 400) {
      codeError.textContent = 'El código no es válido o ha vencido. Revisa el código o solicita otro.';
      otp.setAttribute('aria-invalid', 'true');
    } else error.textContent = 'No se pudo completar la solicitud. Revisa tus datos e inténtalo de nuevo.';
  }
  codeForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (state.screen === 'password') { await sendCode(); return; }
    if (state.screen !== 'code' || state.pending || Date.now() < state.retryAt.redeem) return;
    const body = {email:state.email, otp:otp.value};
    state.pending = 'redeem';
    clearErrors();
    render();
    try {
      await post('/api/auth/sign-in/email-otp', body);
      rememberMethod(body.email, false);
      state.pending = '';
      await continueAfterSignIn();
    } catch (failure) {
      state.pending = '';
      showFailure(failure, 'redeem');
      render();
      otp.focus();
    }
  });
  resendCode.addEventListener('click', () => void sendCode());
  usePassword.addEventListener('click', () => { if (state.screen === 'code' && !state.pending) show('password', password); });
  changeEmail.addEventListener('click', () => { if (!state.pending) show('email', email); });` : ''}
  render();
}
const consentForm = document.querySelector('#consent');
if (consentForm) {
  const params = new URLSearchParams(query);
  fetch('/api/auth/oauth2/public-client?' + new URLSearchParams({client_id:params.get('client_id')}))
    .then(response => { if(!response.ok) throw new Error(); return response.json(); })
    .then(client => { document.querySelector('#client').textContent = (client.client_name || client.name || 'Esta herramienta') + ' solicita acceso a tu cuenta.'; })
    .catch(() => { document.querySelector('#client').textContent = 'Revisa los permisos de esta herramienta.'; });
  const labels = {openid:'Identificar tu cuenta', profile:'Leer tu nombre', offline_access:'Mantener la conexión', 'artifacts:read':'Leer tus artefactos', 'artifacts:write':'Editar tus artefactos', 'artifacts:publish':'Publicar tus artefactos'};
  for(const scope of (params.get('scope') || '').split(' ').filter(Boolean)) { const li = document.createElement('li'); li.textContent = labels[scope] || scope; document.querySelector('#scopes').append(li); }
  consentForm.addEventListener('submit', async event => { event.preventDefault(); try { const result = await post('/api/auth/oauth2/consent', {accept:event.submitter.value === 'true', oauth_query:query}); location.assign(result.url || result.redirect_uri); } catch(failure) { error.textContent = failure.message; } });
}`;
  return new Response(`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · Artifacts</title><style>${style}</style></head><body><aside><strong>Artifacts</strong><div class="mark" aria-hidden="true">a.</div><p>Un espacio propio para lo que creas.</p></aside><main><h1>${title}</h1>${content}<p id="error" role="alert"></p></main><script>${script}</script></body></html>`, { headers: {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'same-origin',
    // form-action also governs redirects, and the revoke-all form redirects to the panel.
    'content-security-policy': `default-src 'self'; script-src ${sha256(script)}; style-src ${styleHash}; object-src 'none'; base-uri 'none'; form-action 'self' ${new URL(dashboard).origin}; frame-ancestors 'none'`,
  } });
}
