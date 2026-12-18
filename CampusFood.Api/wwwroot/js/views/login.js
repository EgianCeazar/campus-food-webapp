// Log in and create an account. POST /api/auth/login, POST /api/auth/register.
import { get, post } from '../api.js';
import { html, toast, withBusy, validateForm, required, isEmail, pattern } from '../ui.js';

export const title = 'Log in';

export async function render(root, ctx) {
  if (ctx.state.user) {
    ctx.go(ctx.homeFor(ctx.state.user));
    return;
  }

  root.innerHTML = html`
    <section class="auth">
      <div class="card auth-card">
        <h1>Welcome to Campus Food</h1>
        <p class="muted">Order ahead from PUP campus stalls, then pick it up without the line.</p>

        <div class="tabs" role="tablist" aria-label="Log in or sign up">
          <button type="button" role="tab" id="tab-login" aria-controls="login-form" aria-selected="true">Log in</button>
          <button type="button" role="tab" id="tab-register" aria-controls="register-form" aria-selected="false">Create account</button>
        </div>

        <form id="login-form" class="form" novalidate aria-labelledby="tab-login">
          <div class="field">
            <label for="login-email">Email</label>
            <input id="login-email" name="email" type="email" autocomplete="username" maxlength="100" required>
          </div>
          <div class="field">
            <label for="login-password">Password</label>
            <input id="login-password" name="password" type="password" autocomplete="current-password" maxlength="200" required>
          </div>
          <p class="form-error" role="alert" hidden></p>
          <button class="btn btn-primary btn-block" type="submit">Log in</button>
        </form>

        <form id="register-form" class="form" novalidate hidden aria-labelledby="tab-register">
          <div class="field">
            <label for="reg-name">Full name</label>
            <input id="reg-name" name="fullName" autocomplete="name" maxlength="100" required>
          </div>
          <div class="field">
            <label for="reg-email">Email</label>
            <input id="reg-email" name="email" type="email" autocomplete="email" maxlength="100" required>
          </div>
          <div class="field-row">
            <div class="field">
              <label for="reg-student">Student number <span class="muted">(optional)</span></label>
              <input id="reg-student" name="studentNo" placeholder="2023-00123-MN-0" maxlength="15">
            </div>
            <div class="field">
              <label for="reg-mobile">Mobile <span class="muted">(optional)</span></label>
              <input id="reg-mobile" name="mobileNo" inputmode="numeric" placeholder="09XXXXXXXXX" maxlength="11">
            </div>
          </div>
          <div class="field">
            <label for="reg-password">Password</label>
            <input id="reg-password" name="password" type="password" autocomplete="new-password" minlength="8" maxlength="72" required>
            <p class="hint">At least 8 characters.</p>
          </div>
          <div class="field">
            <label for="reg-confirm">Confirm password</label>
            <input id="reg-confirm" name="confirm" type="password" autocomplete="new-password" required>
          </div>
          <p class="form-error" role="alert" hidden></p>
          <button class="btn btn-primary btn-block" type="submit">Create account</button>
        </form>
      </div>

      <aside class="card demo-card" id="demo" hidden aria-labelledby="demo-title">
        <h2 id="demo-title">Sample accounts</h2>
        <p class="muted small">For the class demo. Click one to log in with it.</p>
        <div class="demo-list"></div>
      </aside>
    </section>`;

  const loginForm = root.querySelector('#login-form');
  const registerForm = root.querySelector('#register-form');
  const tabs = root.querySelectorAll('[role=tab]');

  function showTab(which) {
    tabs.forEach((t) => t.setAttribute('aria-selected', String(t.id === `tab-${which}`)));
    loginForm.hidden = which !== 'login';
    registerForm.hidden = which !== 'register';
    (which === 'login' ? loginForm : registerForm).querySelector('input').focus();
  }
  tabs.forEach((t) => t.addEventListener('click', () => showTab(t.id.replace('tab-', ''))));

  const showFormError = (form, message) => {
    const box = form.querySelector('.form-error');
    box.textContent = message ?? '';
    box.hidden = !message;
  };

  async function logIn(email, password) {
    const button = loginForm.querySelector('button[type=submit]');
    showFormError(loginForm, '');
    try {
      const user = await withBusy(button, 'Logging in…', () => post('/auth/login', { email, password }));
      if (user.role === 'admin') {
        await post('/auth/logout');
        showFormError(loginForm, 'Cafeteria admin tools are on the office site. This app is for customers and stall owners.');
        return;
      }
      await ctx.signedIn(user);
      toast(`Welcome, ${user.fullName.split(' ')[0]}!`);
      const next = ctx.query.get('next');
      ctx.go(next && next.startsWith('/') ? next : ctx.homeFor(user));
    } catch (error) {
      showFormError(loginForm, error.message);
      loginForm.elements.password.select();
    }
  }

  loginForm.addEventListener('submit', (event) => {
    event.preventDefault();          // no page reload: we send it with fetch()
    const values = validateForm(loginForm, {
      email: [required('Enter your email.'), isEmail],
      password: [required('Enter your password.')],
    });
    if (values) logIn(values.email.trim(), values.password);
  });

  registerForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const values = validateForm(registerForm, {
      fullName: [required('Enter your full name.')],
      email: [required('Enter your email.'), isEmail],
      studentNo: [pattern(/^\d{4}-\d{5}-[A-Z]{2}-\d$/, 'Student number looks like 2023-00123-MN-0.')],
      mobileNo: [pattern(/^09\d{9}$/, 'Mobile number is 11 digits and starts with 09.')],
      password: [required('Choose a password.'), (v) => (v.length < 8 ? 'Password needs at least 8 characters.' : '')],
      confirm: [(v, all) => (v !== all.password ? 'The passwords do not match.' : '')],
    });
    if (!values) return;
    showFormError(registerForm, '');
    const button = registerForm.querySelector('button[type=submit]');
    try {
      const body = {
        fullName: values.fullName.trim(),
        email: values.email.trim(),
        studentNo: values.studentNo.trim() || null,
        mobileNo: values.mobileNo.trim() || null,
        password: values.password,
      };
      const result = await withBusy(button, 'Creating…', () => post('/auth/register', body));
      toast(result.message);
      registerForm.reset();
      showTab('login');
      loginForm.elements.email.value = body.email;
      loginForm.elements.password.focus();
    } catch (error) {
      showFormError(registerForm, error.message);
    }
  });

  // Sample accounts (only when the server's demo mode is on; 404 otherwise).
  try {
    const demo = await get('/auth/demo-accounts');
    if (!ctx.alive()) return;
    const box = root.querySelector('#demo');
    box.querySelector('.demo-list').innerHTML = html`${demo.accounts.map((a) => html`
      <button type="button" class="demo-account" data-email="${a.email}">
        <span class="avatar">${a.name.split(' ').map((p) => p[0]).slice(0, 2).join('')}</span>
        <span><strong>${a.name}</strong><small>${a.label}</small></span>
        <span class="badge ${a.role === 'vendor' ? 'badge-blue' : 'badge-amber'}">${a.role}</span>
      </button>`)}`;
    box.hidden = false;
    box.addEventListener('click', (event) => {
      const button = event.target.closest('[data-email]');
      if (!button) return;
      showTab('login');
      loginForm.elements.email.value = button.dataset.email;
      loginForm.elements.password.value = demo.password;
      logIn(button.dataset.email, demo.password);
    });
  } catch {
    /* demo mode off */
  }

}

