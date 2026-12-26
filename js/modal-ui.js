/**
 * واجهة النافذة المنبثقة الزجاجية لتسجيل الدخول (تعمل عبر file:// و HTTP و GitHub Pages)
 * تُربط تلقائياً بمنطق المصادقة الحقيقي في js/auth.js عند التشغيل عبر خادم ويب أو GitHub Pages.
 */
(function () {
  'use strict';

  // تطبيق فوري للشعار المخزّن مؤقتاً (أيقونة التبويب + شعار الواجهة/الشريط) لمنع وميض أي شعار قديم
  (function hydrateCachedBrandLogo() {
    try {
      var cachedLogo = localStorage.getItem('hail-family-camp-logo-url');
      if (!cachedLogo || !/^https?:\/\//i.test(cachedLogo)) return;

      var iconLink = document.querySelector('link[rel="icon"]');
      if (iconLink) {
        iconLink.removeAttribute('type');
        iconLink.href = cachedLogo;
      }
      var heroLogo = document.getElementById('heroCustomLogo');
      if (heroLogo) {
        heroLogo.src = cachedLogo;
        heroLogo.classList.remove('hidden');
      }
      var navBrand = document.querySelector('#siteNavbar .navbar-brand');
      if (navBrand) {
        var existingNavLogo = navBrand.querySelector('.navbar-logo');
        if (existingNavLogo) {
          existingNavLogo.src = cachedLogo;
        } else {
          var img = document.createElement('img');
          img.src = cachedLogo;
          img.alt = 'شعار مخيم البدر';
          img.className = 'navbar-logo';
          navBrand.appendChild(img);
        }
      }
    } catch (_) {
      // تجاهل أخطاء التخزين
    }
  })();

  function normalizeEmail(raw) {
    return String(raw || '').trim().toLowerCase();
  }

  function isValidEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalizeEmail(email));
  }

  function evaluateStrength(password) {
    var value = String(password || '');
    if (!value) {
      return {
        valid: false,
        level: 'empty',
        label: '6 أحرف على الأقل — يُفضّل المزج بين الحروف والأرقام والرموز.',
      };
    }
    if (value.length < 6) {
      return {
        valid: false,
        level: 'weak',
        label: 'ضعيفة — يجب أن تكون 6 أحرف على الأقل.',
      };
    }
    var score = 1;
    var hasLetters = /[a-zA-Z\u0600-\u06FF]/.test(value);
    var hasDigits = /\d/.test(value);
    var hasSymbols = /[^a-zA-Z0-9\u0600-\u06FF\s]/.test(value);
    if (value.length >= 8 && hasLetters && hasDigits) score += 1;
    if (value.length >= 10 && hasLetters && hasDigits && hasSymbols) score += 1;
    else if (value.length >= 8 && hasSymbols && (hasLetters || hasDigits)) score += 1;

    if (score >= 3) return { valid: true, level: 'strong', label: 'قوية — كلمة مرور ممتازة.' };
    if (score === 2) {
      return { valid: true, level: 'medium', label: 'متوسطة — أضف رموزاً أو أحرفاً لزيادة الأمان.' };
    }
    return {
      valid: true,
      level: 'weak',
      label: 'مقبولة — يُنصح بإضافة أرقام أو رموز (مثل @ أو #) لتقويتها.',
    };
  }

  function createSvg(type) {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.8');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    function addPath(d) {
      var p = document.createElementNS(ns, 'path');
      p.setAttribute('d', d);
      svg.appendChild(p);
    }
    function addCircle(cx, cy, r) {
      var c = document.createElementNS(ns, 'circle');
      c.setAttribute('cx', String(cx));
      c.setAttribute('cy', String(cy));
      c.setAttribute('r', String(r));
      svg.appendChild(c);
    }
    function addRect(x, y, w, h, rx) {
      var r = document.createElementNS(ns, 'rect');
      r.setAttribute('x', String(x));
      r.setAttribute('y', String(y));
      r.setAttribute('width', String(w));
      r.setAttribute('height', String(h));
      r.setAttribute('rx', String(rx));
      svg.appendChild(r);
    }

    if (type === 'user') {
      addCircle(12, 8, 4);
      addPath('M4 20a8 8 0 0 1 16 0');
    } else if (type === 'mail') {
      addRect(3, 5, 18, 14, 2);
      addPath('m3 7 9 6 9-6');
    } else if (type === 'lock') {
      addRect(5, 11, 14, 10, 2);
      addPath('M8 11V7a4 4 0 0 1 8 0v4');
      addCircle(12, 16, 1);
    } else if (type === 'login') {
      addPath('M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4');
      addPath('M10 17l5-5-5-5');
      addPath('M15 12H3');
    } else if (type === 'user-plus') {
      addCircle(9, 7, 4);
      addPath('M2 21v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2');
      addPath('M19 8v6');
      addPath('M16 11h6');
    } else if (type === 'eye-off') {
      addPath('M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94');
      addPath('M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19');
      addPath('M14.12 14.12a3 3 0 1 1-4.24-4.24');
      addPath('M1 1l22 22');
    } else {
      addPath('M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8Z');
      addCircle(12, 12, 3);
    }
    return svg;
  }

  function buildIconInput(cfg) {
    var wrap = document.createElement('div');
    wrap.className = 'auth-icon-field';

    var iconBox = document.createElement('span');
    iconBox.className = 'auth-field-icon';
    iconBox.appendChild(createSvg(cfg.iconType));

    var input = document.createElement('input');
    input.type = cfg.type || 'text';
    input.id = cfg.id;
    input.className = cfg.withEye ? 'auth-glass-input has-eye' : 'auth-glass-input';
    input.placeholder = cfg.placeholder;
    input.setAttribute('aria-label', cfg.ariaLabel || cfg.placeholder);
    input.autocomplete = cfg.autocomplete || 'off';
    input.required = true;
    if (cfg.maxLength) input.maxLength = cfg.maxLength;
    if (cfg.minLength) input.minLength = cfg.minLength;

    wrap.append(iconBox, input);

    var resetVisibility = function () {};
    if (cfg.withEye) {
      var eyeBtn = document.createElement('button');
      eyeBtn.type = 'button';
      eyeBtn.className = 'password-eye-btn';
      eyeBtn.setAttribute('aria-label', 'إظهار كلمة المرور');
      eyeBtn.setAttribute('aria-pressed', 'false');
      eyeBtn.appendChild(createSvg('eye'));

      eyeBtn.addEventListener('click', function () {
        var show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        eyeBtn.setAttribute('aria-label', show ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور');
        eyeBtn.setAttribute('aria-pressed', String(show));
        eyeBtn.replaceChildren(createSvg(show ? 'eye-off' : 'eye'));
      });

      resetVisibility = function () {
        input.type = 'password';
        eyeBtn.setAttribute('aria-label', 'إظهار كلمة المرور');
        eyeBtn.setAttribute('aria-pressed', 'false');
        eyeBtn.replaceChildren(createSvg('eye'));
      };
      wrap.appendChild(eyeBtn);
    }

    return { wrap: wrap, input: input, resetVisibility: resetVisibility };
  }

  function buildStrengthMeter() {
    var wrap = document.createElement('div');
    wrap.className = 'password-strength';
    wrap.dataset.level = 'empty';

    var bars = document.createElement('div');
    bars.className = 'password-strength-bars';
    for (var i = 0; i < 3; i += 1) {
      var bar = document.createElement('span');
      bar.className = 'password-strength-bar';
      bars.appendChild(bar);
    }

    var text = document.createElement('div');
    text.className = 'password-strength-text';
    text.textContent = evaluateStrength('').label;

    wrap.append(bars, text);

    return {
      wrap: wrap,
      update: function (pw) {
        var info = evaluateStrength(pw);
        wrap.dataset.level = info.level;
        text.textContent = info.label;
        return info;
      },
    };
  }

  function buildSubmitButton(label, iconType) {
    var btn = document.createElement('button');
    btn.type = 'submit';
    btn.className = 'auth-submit-btn';
    var span = document.createElement('span');
    span.textContent = label;
    btn.append(createSvg(iconType), span);
    return {
      btn: btn,
      setLoading: function (loading, loadingLabel) {
        btn.disabled = loading;
        span.textContent = loading ? loadingLabel : label;
      },
    };
  }

  var registeredHandlers = null;
  var modalBackdrop = null;
  var modalCardApi = null;
  var fallbackPageApi = null;

  function mountCard(host, opts) {
    if (!host) return null;
    host.replaceChildren();

    var prefix = opts.prefix || 'auth';
    var isModal = Boolean(opts.isModal);

    var card = document.createElement('div');
    card.className = 'auth-glass-card';

    if (isModal && typeof opts.onClose === 'function') {
      var closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'auth-modal-close';
      closeBtn.setAttribute('aria-label', 'إغلاق');
      closeBtn.textContent = '×';
      closeBtn.addEventListener('click', opts.onClose);
      card.appendChild(closeBtn);
    }

    var brand = document.createElement('div');
    brand.className = 'auth-brand';
    var titleEl = document.createElement(isModal ? 'h2' : 'h1');
    titleEl.id = prefix + 'CardTitle';
    titleEl.className = 'auth-card-title';
    titleEl.textContent = 'مخيم البدر';
    var subtitleEl = document.createElement('p');
    subtitleEl.className = 'auth-card-subtitle hidden';
    brand.append(titleEl, subtitleEl);

    var feedbackEl = document.createElement('div');
    feedbackEl.className = 'alert hidden';
    feedbackEl.setAttribute('role', 'alert');

    function showFeedback(message, type) {
      feedbackEl.className = 'alert alert-' + (type || 'info');
      feedbackEl.textContent = message;
      feedbackEl.classList.remove('hidden');
    }

    function clearFeedback() {
      feedbackEl.classList.add('hidden');
      feedbackEl.textContent = '';
    }

    // 1) نموذج تسجيل الدخول
    var signinForm = document.createElement('form');
    signinForm.className = 'auth-form-stack';
    signinForm.noValidate = true;

    var signinEmail = buildIconInput({
      id: prefix + 'SigninEmail',
      type: 'email',
      iconType: 'mail',
      placeholder: 'example@gmail.com',
      ariaLabel: 'البريد الإلكتروني',
      autocomplete: 'email',
    });
    var signinPass = buildIconInput({
      id: prefix + 'SigninPass',
      type: 'password',
      iconType: 'lock',
      placeholder: 'أدخل كلمة المرور',
      ariaLabel: 'كلمة المرور',
      autocomplete: 'current-password',
      withEye: true,
    });
    var forgotRow = document.createElement('div');
    forgotRow.className = 'auth-forgot-row';
    var forgotBtn = document.createElement('button');
    forgotBtn.type = 'button';
    forgotBtn.className = 'auth-inline-link';
    forgotBtn.textContent = 'نسيت كلمة المرور؟';
    forgotRow.appendChild(forgotBtn);

    var signinSubmit = buildSubmitButton('تسجيل الدخول', 'login');
    var signinDivider = document.createElement('div');
    signinDivider.className = 'auth-divider';
    var signinFooter = document.createElement('div');
    signinFooter.className = 'auth-footer-switch';
    var goSignupBtn = document.createElement('button');
    goSignupBtn.type = 'button';
    goSignupBtn.className = 'auth-inline-link';
    goSignupBtn.textContent = 'إنشاء حساب';
    signinFooter.append(document.createTextNode('ليس لديك حساب؟'), goSignupBtn);

    signinForm.append(
      signinEmail.wrap,
      signinPass.wrap,
      forgotRow,
      signinSubmit.btn,
      signinDivider,
      signinFooter
    );

    // 2) نموذج إنشاء حساب
    var signupForm = document.createElement('form');
    signupForm.className = 'auth-form-stack hidden';
    signupForm.noValidate = true;

    var signupName = buildIconInput({
      id: prefix + 'SignupName',
      type: 'text',
      iconType: 'user',
      placeholder: 'الاسم الكامل',
      ariaLabel: 'الاسم الكامل',
      maxLength: 100,
    });
    var signupEmail = buildIconInput({
      id: prefix + 'SignupEmail',
      type: 'email',
      iconType: 'mail',
      placeholder: 'example@gmail.com',
      ariaLabel: 'البريد الإلكتروني',
      autocomplete: 'email',
    });
    var signupPass = buildIconInput({
      id: prefix + 'SignupPass',
      type: 'password',
      iconType: 'lock',
      placeholder: 'أدخل كلمة المرور',
      ariaLabel: 'كلمة المرور',
      autocomplete: 'new-password',
      minLength: 6,
      withEye: true,
    });
    var signupStrength = buildStrengthMeter();
    signupPass.input.addEventListener('input', function () {
      signupStrength.update(signupPass.input.value);
    });
    var signupConfirm = buildIconInput({
      id: prefix + 'SignupConfirm',
      type: 'password',
      iconType: 'lock',
      placeholder: 'تأكيد كلمة المرور',
      ariaLabel: 'تأكيد كلمة المرور',
      autocomplete: 'new-password',
      minLength: 6,
      withEye: true,
    });

    var signupSubmit = buildSubmitButton('إنشاء حساب', 'user-plus');
    var signupDivider = document.createElement('div');
    signupDivider.className = 'auth-divider';
    var signupFooter = document.createElement('div');
    signupFooter.className = 'auth-footer-switch';
    var backToSigninBtn = document.createElement('button');
    backToSigninBtn.type = 'button';
    backToSigninBtn.className = 'auth-inline-link';
    backToSigninBtn.textContent = 'تسجيل الدخول';
    signupFooter.append(document.createTextNode('لديك حساب بالفعل؟'), backToSigninBtn);

    signupForm.append(
      signupName.wrap,
      signupEmail.wrap,
      signupPass.wrap,
      signupStrength.wrap,
      signupConfirm.wrap,
      signupSubmit.btn,
      signupDivider,
      signupFooter
    );

    // 3) نموذج استعادة كلمة المرور
    var resetForm = document.createElement('form');
    resetForm.className = 'auth-form-stack hidden';
    resetForm.noValidate = true;

    var resetEmail = buildIconInput({
      id: prefix + 'ResetEmail',
      type: 'email',
      iconType: 'mail',
      placeholder: 'example@gmail.com',
      ariaLabel: 'البريد الإلكتروني',
      autocomplete: 'email',
    });
    var resetSubmit = buildSubmitButton('إرسال رابط الاستعادة', 'mail');
    var resetDivider = document.createElement('div');
    resetDivider.className = 'auth-divider';
    var resetFooter = document.createElement('div');
    resetFooter.className = 'auth-footer-switch';
    var backFromResetBtn = document.createElement('button');
    backFromResetBtn.type = 'button';
    backFromResetBtn.className = 'auth-inline-link';
    backFromResetBtn.textContent = 'العودة إلى تسجيل الدخول';
    resetFooter.appendChild(backFromResetBtn);

    resetForm.append(resetEmail.wrap, resetSubmit.btn, resetDivider, resetFooter);

    // 4) نموذج تعيين كلمة مرور جديدة
    var recoveryForm = document.createElement('form');
    recoveryForm.className = 'auth-form-stack hidden';
    recoveryForm.noValidate = true;

    var recoveryPass = buildIconInput({
      id: prefix + 'RecoveryPass',
      type: 'password',
      iconType: 'lock',
      placeholder: 'كلمة المرور الجديدة',
      ariaLabel: 'كلمة المرور الجديدة',
      autocomplete: 'new-password',
      minLength: 6,
      withEye: true,
    });
    var recoveryStrength = buildStrengthMeter();
    recoveryPass.input.addEventListener('input', function () {
      recoveryStrength.update(recoveryPass.input.value);
    });
    var recoveryConfirm = buildIconInput({
      id: prefix + 'RecoveryConfirm',
      type: 'password',
      iconType: 'lock',
      placeholder: 'تأكيد كلمة المرور الجديدة',
      ariaLabel: 'تأكيد كلمة المرور الجديدة',
      autocomplete: 'new-password',
      minLength: 6,
      withEye: true,
    });
    var recoverySubmit = buildSubmitButton('حفظ كلمة المرور الجديدة', 'lock');

    recoveryForm.append(
      recoveryPass.wrap,
      recoveryStrength.wrap,
      recoveryConfirm.wrap,
      recoverySubmit.btn
    );

    card.append(brand, feedbackEl, signinForm, signupForm, resetForm, recoveryForm);
    host.appendChild(card);

    var subtitles = {
      signin: '',
      signup: 'إنشاء حساب جديد — يُفعّل بعد موافقة الإدارة',
      reset: 'استعادة كلمة المرور عبر البريد الإلكتروني',
      recovery: 'تعيين كلمة مرور جديدة لحسابك',
    };

    function clearPasswords() {
      signinPass.input.value = '';
      signinPass.resetVisibility();
      signupPass.input.value = '';
      signupPass.resetVisibility();
      signupConfirm.input.value = '';
      signupConfirm.resetVisibility();
      signupStrength.update('');
      recoveryPass.input.value = '';
      recoveryPass.resetVisibility();
      recoveryConfirm.input.value = '';
      recoveryConfirm.resetVisibility();
      recoveryStrength.update('');
    }

    function setMode(mode) {
      var safeMode = Object.prototype.hasOwnProperty.call(subtitles, mode) ? mode : 'signin';
      clearFeedback();
      var sub = subtitles[safeMode];
      subtitleEl.textContent = sub;
      subtitleEl.classList.toggle('hidden', !sub);

      signinForm.classList.toggle('hidden', safeMode !== 'signin');
      signupForm.classList.toggle('hidden', safeMode !== 'signup');
      resetForm.classList.toggle('hidden', safeMode !== 'reset');
      recoveryForm.classList.toggle('hidden', safeMode !== 'recovery');

      setTimeout(function () {
        if (safeMode === 'signin') signinEmail.input.focus();
        else if (safeMode === 'signup') signupName.input.focus();
        else if (safeMode === 'reset') resetEmail.input.focus();
        else if (safeMode === 'recovery') recoveryPass.input.focus();
      }, 30);
    }

    goSignupBtn.addEventListener('click', function () { setMode('signup'); });
    backToSigninBtn.addEventListener('click', function () { setMode('signin'); });
    forgotBtn.addEventListener('click', function () {
      resetEmail.input.value = normalizeEmail(signinEmail.input.value);
      setMode('reset');
    });
    backFromResetBtn.addEventListener('click', function () { setMode('signin'); });

    function getHandler(name) {
      return registeredHandlers && typeof registeredHandlers[name] === 'function'
        ? registeredHandlers[name]
        : null;
    }

    var fileProtocolMsg =
      'أنت تستعرض الموقع مباشرة من الملف (file://). لتفعيل الدخول والربط مع Supabase، افتح الموقع عبر خادم محلي (مثل Live Server) أو عبر GitHub Pages.';

    signinForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      clearFeedback();
      var email = normalizeEmail(signinEmail.input.value);
      var password = signinPass.input.value;

      if (!isValidEmail(email)) {
        showFeedback('يرجى إدخال بريد إلكتروني صحيح.', 'danger');
        return;
      }
      if (!password || password.length < 6) {
        showFeedback('يرجى إدخال كلمة المرور (6 أحرف على الأقل).', 'danger');
        return;
      }

      var fn = getHandler('signIn');
      if (!fn) {
        showFeedback(fileProtocolMsg, 'warning');
        return;
      }

      signinSubmit.setLoading(true, 'جارٍ تسجيل الدخول...');
      try {
        var res = await fn({ email: email, password: password, isModal: isModal });
        signinPass.input.value = '';
        signinPass.resetVisibility();
        if (res && res.error) {
          showFeedback(res.error, res.type || 'danger');
        } else if (res && res.message) {
          showFeedback(res.message, res.type || 'warning');
        } else if (isModal && typeof opts.onClose === 'function') {
          opts.onClose();
        }
      } finally {
        signinSubmit.setLoading(false);
      }
    });

    signupForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      clearFeedback();
      var fullName = signupName.input.value.trim();
      var email = normalizeEmail(signupEmail.input.value);
      var password = signupPass.input.value;
      var confirmPass = signupConfirm.input.value;

      if (fullName.length < 2) {
        showFeedback('يرجى إدخال الاسم الكامل (حرفين على الأقل).', 'danger');
        return;
      }
      if (!isValidEmail(email)) {
        showFeedback('يرجى إدخال بريد إلكتروني صحيح.', 'danger');
        return;
      }
      if (password.length < 6) {
        showFeedback('يجب أن تتكون كلمة المرور من 6 أحرف على الأقل.', 'danger');
        return;
      }
      if (password !== confirmPass) {
        showFeedback('كلمتا المرور غير متطابقتين.', 'danger');
        return;
      }

      var fn = getHandler('signUp');
      if (!fn) {
        showFeedback(fileProtocolMsg, 'warning');
        return;
      }

      signupSubmit.setLoading(true, 'جارٍ إنشاء الحساب...');
      try {
        var res = await fn({ fullName: fullName, email: email, password: password });
        if (res && res.error) {
          showFeedback(res.error, 'danger');
        } else {
          signupForm.reset();
          clearPasswords();
          showFeedback(
            (res && res.message) ||
              'تم استلام طلب تسجيلك بنجاح. حسابك بانتظار التفعيل من إدارة المخيم.',
            'success'
          );
        }
      } finally {
        signupSubmit.setLoading(false);
      }
    });

    resetForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      clearFeedback();
      var email = normalizeEmail(resetEmail.input.value);
      if (!isValidEmail(email)) {
        showFeedback('يرجى إدخال بريد إلكتروني صحيح.', 'danger');
        return;
      }

      var fn = getHandler('resetPassword');
      if (!fn) {
        showFeedback(fileProtocolMsg, 'warning');
        return;
      }

      resetSubmit.setLoading(true, 'جارٍ الإرسال...');
      try {
        var res = await fn({ email: email });
        if (res && res.error) {
          showFeedback(res.error, 'danger');
        } else {
          resetForm.reset();
          showFeedback(
            'إذا كان هذا البريد مسجلاً لدينا، فستصلك رسالة تحتوي على رابط استعادة كلمة المرور.',
            'success'
          );
        }
      } finally {
        resetSubmit.setLoading(false);
      }
    });

    recoveryForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      clearFeedback();
      var newPassword = recoveryPass.input.value;
      var confirmPassword = recoveryConfirm.input.value;

      if (newPassword.length < 6) {
        showFeedback('يجب أن تتكون كلمة المرور الجديدة من 6 أحرف على الأقل.', 'danger');
        return;
      }
      if (newPassword !== confirmPassword) {
        showFeedback('كلمتا المرور غير متطابقتين.', 'danger');
        return;
      }

      var fn = getHandler('updatePassword');
      if (!fn) {
        showFeedback(fileProtocolMsg, 'warning');
        return;
      }

      recoverySubmit.setLoading(true, 'جارٍ الحفظ...');
      try {
        var res = await fn({ newPassword: newPassword });
        if (res && res.error) {
          showFeedback(res.error, 'danger');
        } else {
          clearPasswords();
          showFeedback('تم تحديث كلمة المرور بنجاح. جارٍ تحويلك للرئيسية...', 'success');
        }
      } finally {
        recoverySubmit.setLoading(false);
      }
    });

    setMode(opts.initialMode || 'signin');

    return {
      setMode: setMode,
      showFeedback: showFeedback,
      clearFeedback: clearFeedback,
      clearPasswords: clearPasswords,
    };
  }

  function closeModal() {
    if (!modalBackdrop) return;
    modalBackdrop.classList.remove('is-open');
    modalBackdrop.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    if (modalCardApi) {
      modalCardApi.clearPasswords();
      modalCardApi.clearFeedback();
    }
  }

  function openModal(mode) {
    if (document.body.dataset.page === 'login' && fallbackPageApi) {
      fallbackPageApi.setMode(mode || 'signin');
      return;
    }

    if (!modalBackdrop) {
      modalBackdrop = document.createElement('div');
      modalBackdrop.id = 'authGlassModal';
      modalBackdrop.className = 'auth-modal-backdrop';
      modalBackdrop.setAttribute('role', 'dialog');
      modalBackdrop.setAttribute('aria-modal', 'true');
      modalBackdrop.setAttribute('aria-labelledby', 'modalAuthCardTitle');
      modalBackdrop.setAttribute('aria-hidden', 'true');

      modalBackdrop.addEventListener('click', function (e) {
        if (e.target === modalBackdrop) closeModal();
      });

      document.body.appendChild(modalBackdrop);
      modalCardApi = mountCard(modalBackdrop, {
        prefix: 'modalAuth',
        isModal: true,
        initialMode: mode || 'signin',
        onClose: closeModal,
      });
    }

    modalBackdrop.classList.add('is-open');
    modalBackdrop.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    if (modalCardApi) modalCardApi.setMode(mode || 'signin');
  }

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && modalBackdrop && modalBackdrop.classList.contains('is-open')) {
      closeModal();
    }
  });

  // اعتراض أزرار "دخول" و "تسجيل" و "تسجيل الدخول" لفتح النافذة المنبثقة فوق الصفحة نفسها
  document.addEventListener('click', function (e) {
    var trigger = e.target.closest ? e.target.closest('[data-open-auth]') : null;
    if (!trigger) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;

    e.preventDefault();
    var drawer = document.getElementById('mobileDrawer');
    var drawerBackdrop = document.getElementById('mobileDrawerBackdrop');
    if (drawer && drawer.classList.contains('is-open')) {
      drawer.classList.remove('is-open');
      if (drawerBackdrop) drawerBackdrop.classList.remove('is-open');
      var toggle = document.getElementById('mobileMenuToggle');
      if (toggle) toggle.setAttribute('aria-expanded', 'false');
    }
    openModal(trigger.dataset.openAuth || 'signin');
  });

  // عند تحميل الصفحة: تفعيل تظليل الشريط العلوي عند التمرير + تركيب بطاقة login.html الاحتياطية
  function onDomReady() {
    var navbar = document.getElementById('siteNavbar');
    if (navbar && document.body.classList.contains('has-hero')) {
      var updateScroll = function () {
        navbar.classList.toggle('is-scrolled', window.scrollY > 40);
      };
      window.addEventListener('scroll', updateScroll, { passive: true });
      updateScroll();
    }

    if (document.body.dataset.page === 'login') {
      var host = document.getElementById('loginFallbackHost');
      if (host && !fallbackPageApi) {
        var params = new URLSearchParams(window.location.search);
        var hash = window.location.hash || '';
        var mode = 'signin';
        if (params.get('mode') === 'recovery' || hash.indexOf('type=recovery') !== -1) {
          mode = 'recovery';
        } else if (params.get('tab') === 'signup') {
          mode = 'signup';
        } else if (params.get('tab') === 'reset') {
          mode = 'reset';
        }
        fallbackPageApi = mountCard(host, {
          prefix: 'pageAuth',
          isModal: false,
          initialMode: mode,
        });
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', onDomReady);
  } else {
    onDomReady();
  }

  window.CampAuthUI = {
    openModal: openModal,
    closeModal: closeModal,
    registerHandlers: function (handlers) {
      registeredHandlers = handlers;
    },
    getPageApi: function () {
      return fallbackPageApi;
    },
  };
})();
