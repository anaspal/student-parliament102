/* البرلمان الطلابي — منطق PWA
 * تسجيل الـ Service Worker، بانر التثبيت الذكي، تعليمات iOS، نافذة المساعدة،
 * وإشعارات (انقطاع الاتصال / عودته / إصدار جديد). لا يستخدم Push ولا يطلب أي صلاحيات.
 * المسارات كلها نسبية لمكان هذا الملف، فتعمل داخل مجلد المستودع على GitHub Pages.
 */
(function () {
  'use strict';

  var SCRIPT_SRC = (document.currentScript && document.currentScript.src) || new URL('pwa.js', location.href).href;
  var BASE = new URL('./', SCRIPT_SRC).href;
  var asset = function (p) { return new URL(p, BASE).href; };
  var noop = function () {};

  /* ============ تخزين محلي آمن (لا تتبّع: تاريخ الإغلاق فقط) ============ */
  var KEY_DISMISS = 'pwa:install-dismissed';
  var DAY = 864e5;
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function dismissInfo() { try { return JSON.parse(lsGet(KEY_DISMISS) || 'null'); } catch (e) { return null; } }
  // سياسة الظهور: بعد أول إغلاق يختفي 7 أيام، وبعد ذلك 30 يومًا. الضغط على «كيفية التثبيت» في الفوتر متاح دائمًا.
  function isSnoozed() {
    var d = dismissInfo();
    if (!d || !d.t) return false;
    return Date.now() - d.t < (d.n > 1 ? 30 : 7) * DAY;
  }
  function snooze() {
    var d = dismissInfo() || { n: 0 };
    lsSet(KEY_DISMISS, JSON.stringify({ t: Date.now(), n: (d.n || 0) + 1 }));
  }

  /* ============ كشف البيئة ============ */
  var UA = navigator.userAgent || '';
  var IS_IOS = /iPad|iPhone|iPod/.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var IS_ANDROID = /Android/i.test(UA);
  var IS_WIN = /Windows/i.test(UA);
  var IS_MAC = !IS_IOS && /Macintosh|Mac OS X/i.test(UA);
  var IN_APP = /FBAN|FBAV|Instagram|Line\/|MicroMessenger|Snapchat|TikTok|; wv\)/i.test(UA);
  var BR = (function () {
    if (/EdgA|EdgiOS|Edg\//.test(UA)) return 'edge';
    if (/SamsungBrowser/i.test(UA)) return 'samsung';
    if (/OPR\/|OPiOS|Opera/i.test(UA)) return 'opera';
    if (/FxiOS|Firefox/i.test(UA)) return 'firefox';
    if (/CriOS|Chrome|Chromium/i.test(UA)) return 'chrome';
    if (/Safari/i.test(UA)) return 'safari';
    return 'other';
  })();
  var MAC_SAFARI = IS_MAC && BR === 'safari';

  function isStandalone() {
    try {
      return matchMedia('(display-mode: standalone)').matches ||
        matchMedia('(display-mode: minimal-ui)').matches ||
        matchMedia('(display-mode: window-controls-overlay)').matches ||
        navigator.standalone === true;
    } catch (e) { return navigator.standalone === true; }
  }

  /* ============ عناصر مساعدة ============ */
  var SVG = {
    download: '<path d="M12 3v12m0 0l-4-4m4 4l4-4M5 21h14"/>',
    check: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.7 2.7L16 9.5"/>',
    wifiOff: '<path d="M2 8.8a15 15 0 0 1 4.2-2.6M22 8.8A15 15 0 0 0 10.5 5.1M5.5 12.6a10 10 0 0 1 3.1-1.9M18.5 12.6a10 10 0 0 0-3-1.9M8.8 16.2a5 5 0 0 1 6.4 0M12 20h.01M3 3l18 18"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.9-3M4 5v4h4M4 13a8 8 0 0 0 14.9 3M20 19v-4h-4"/>',
    share: '<path d="M12 15V3m0 0L8 7m4-4l4 4M7 11H6a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2h-1"/>',
    plus: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M12 8v8M8 12h8"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>'
  };
  function icon(name) {
    return '<svg class="pwa-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + SVG[name] + '</svg>';
  }
  function h(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }
  function btn(cls, html, onClick, label) {
    var b = h('button', cls, html);
    b.type = 'button';
    if (label) b.setAttribute('aria-label', label);
    b.addEventListener('click', onClick);
    return b;
  }
  var reduceMotion = function () { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };
  function show(el) { // يُظهر العنصر بحركة ناعمة
    requestAnimationFrame(function () { requestAnimationFrame(function () { el.classList.add('pwa-in'); }); });
  }

  /* ============ الإشعارات (مكوّن واحد موحّد) ============ */
  var toastBox = null, toasts = {};
  function ensureToastBox() {
    if (toastBox) return toastBox;
    toastBox = h('div', 'pwa-toasts');
    toastBox.setAttribute('role', 'region');
    toastBox.setAttribute('aria-label', 'إشعارات الموقع');
    toastBox.setAttribute('aria-live', 'polite');
    document.body.appendChild(toastBox);
    return toastBox;
  }
  function removeToast(key) {
    var t = toasts[key];
    if (!t) return;
    delete toasts[key];
    clearTimeout(t.timer);
    t.el.classList.remove('pwa-in');
    setTimeout(function () { if (t.el.parentNode) t.el.parentNode.removeChild(t.el); }, reduceMotion() ? 0 : 320);
  }
  // opts: key, type(info|success|warn), icon, msg, timeout(ms) | persist, actions:[{label,primary,onClick}]
  function toast(opts) {
    removeToast(opts.key); // منع التكرار
    var el = h('div', 'pwa-toast pwa-' + (opts.type || 'info'));
    el.setAttribute('role', 'status');
    el.insertAdjacentHTML('beforeend', icon(opts.icon || 'check'));
    el.appendChild(h('p', 'pwa-t-msg')).textContent = opts.msg;
    el.appendChild(btn('pwa-t-x', icon('x'), function () { if (opts.onClose) opts.onClose(); removeToast(opts.key); }, 'إغلاق الإشعار'));
    if (opts.actions && opts.actions.length) {
      var row = h('div', 'pwa-t-act');
      opts.actions.forEach(function (a) {
        row.appendChild(btn('pwa-btn' + (a.primary ? '' : ' alt'), a.label, function () { a.onClick(); }));
      });
      el.appendChild(row);
    }
    var rec = { el: el, timer: null };
    toasts[opts.key] = rec;
    ensureToastBox().appendChild(el);
    show(el);
    if (!opts.persist) {
      var arm = function () { clearTimeout(rec.timer); rec.timer = setTimeout(function () { removeToast(opts.key); }, opts.timeout || 5000); };
      arm();
      el.addEventListener('mouseenter', function () { clearTimeout(rec.timer); });
      el.addEventListener('focusin', function () { clearTimeout(rec.timer); });
      el.addEventListener('mouseleave', arm);
      el.addEventListener('focusout', arm);
    }
    return el;
  }

  /* ============ حماية بيانات الزائر قبل أي إعادة تحميل ============ */
  function isBusy() {
    var ap = document.getElementById('ap');
    if (ap && ap.classList.contains('on')) return true; // لوحة التحكم مفتوحة
    var els = document.querySelectorAll('textarea,input:not([type]),input[type="text"],input[type="email"],input[type="tel"],input[type="url"],input[type="password"]');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (el.id === 'tCode' || el.closest('#sq,.pwa-modal,[data-pwa-ignore]')) continue;
      if (el.value && el.value.trim()) return true;
    }
    return false;
  }
  function safeReload() {
    if (isBusy() && !confirm('قد توجد بيانات لم تُحفظ بعد في هذه الصفحة (نموذج أو لوحة التحكم)، وستُفقد عند إعادة التحميل. هل تريد المتابعة؟')) return false;
    location.reload();
    return true;
  }

  /* ============ التثبيت ============ */
  var deferred = null;       // حدث beforeinstallprompt المحفوظ
  var promptUsed = false;    // استُخدمت نافذة التثبيت الأصلية ولم يكتمل التثبيت
  var installed = false;
  var delayDone = false;
  var banner = null, footWrap = null, footBtn = null;
  var iosEligible = IS_IOS; // داخل متصفحات التطبيقات (فيسبوك/إنستغرام...) نعرض نصيحة فتح الصفحة في Safari

  function canShowInstallUI() { return !installed && !isStandalone(); }

  function installNow() {
    if (!deferred) { openHelp(); return; }
    var p = deferred;
    deferred = null;
    promptUsed = true;
    hideBanner();
    updateFooter();
    try {
      var r = p.prompt();
      if (r && r.catch) r.catch(noop);
      p.userChoice.then(function (c) {
        if (c && c.outcome !== 'accepted') snooze();
      }).catch(noop);
    } catch (e) { openHelp(); }
  }

  function buildBanner() {
    var b = h('section', 'pwa-banner');
    b.setAttribute('role', 'region');
    b.setAttribute('aria-label', 'تثبيت التطبيق');
    var img = h('img', 'pwa-b-img');
    img.src = asset('icons/icon-192.png');
    img.alt = '';
    img.width = 52; img.height = 52;
    var txt = h('div', 'pwa-b-txt');
    var title = h('b'); title.textContent = 'ثبّت تطبيق البرلمان الطلابي';
    var p = h('p');
    p.textContent = 'ثبّت هذا الموقع على جهازك لتجربة أفضل وأسهل.' + (deferred ? '' : IS_IOS && IN_APP ? ' للتثبيت افتح الصفحة أولًا في متصفح Safari.' : ' اضغط «طريقة التثبيت» لمعرفة الخطوات.');
    txt.appendChild(title); txt.appendChild(p);
    var act = h('div', 'pwa-b-act');
    if (deferred) {
      act.appendChild(btn('pwa-btn', icon('download') + '<span>تثبيت التطبيق</span>', installNow));
    } else {
      act.appendChild(btn('pwa-btn', icon('share') + '<span>طريقة التثبيت</span>', openHelp));
    }
    act.appendChild(btn('pwa-btn alt', 'لاحقًا', dismissBanner));
    var x = btn('pwa-x', icon('x'), dismissBanner, 'إغلاق إشعار التثبيت');
    b.appendChild(img); b.appendChild(txt); b.appendChild(act); b.appendChild(x);
    return b;
  }
  function placeBannerOffset() {
    if (!banner) return;
    document.documentElement.style.setProperty('--pwa-bh', (banner.offsetHeight + 16) + 'px');
  }
  function maybeShowBanner() {
    if (banner || !delayDone || !canShowInstallUI() || isSnoozed()) return;
    if (!deferred && !iosEligible) return; // لا نعرض ما لا تدعمه البيئة
    banner = buildBanner();
    document.body.appendChild(banner);
    document.documentElement.classList.add('pwa-bn-on');
    placeBannerOffset();
    show(banner);
  }
  function hideBanner() {
    if (!banner) return;
    var b = banner; banner = null;
    b.classList.remove('pwa-in');
    document.documentElement.classList.remove('pwa-bn-on');
    document.documentElement.style.removeProperty('--pwa-bh');
    setTimeout(function () { if (b.parentNode) b.parentNode.removeChild(b); }, reduceMotion() ? 0 : 450);
  }
  function dismissBanner() { snooze(); hideBanner(); }

  // زر دائم في الفوتر: يتيح طلب التثبيت صراحةً حتى بعد إغلاق البانر
  function updateFooter() {
    var want = canShowInstallUI() && (deferred || iosEligible || MAC_SAFARI || promptUsed);
    if (!want) {
      if (footWrap && footWrap.parentNode) footWrap.parentNode.removeChild(footWrap);
      footWrap = footBtn = null;
      return;
    }
    var footer = document.querySelector('footer');
    if (!footer) return;
    if (footWrap) { footWrap.parentNode && footWrap.parentNode.removeChild(footWrap); } // نعيد بناءه ليطابق الحالة الحالية
    footWrap = h('div', 'wrap pwa-foot');
    footBtn = btn('pwa-foot-btn', icon('download') + '<span>' + (deferred ? 'ثبّت التطبيق على جهازك' : 'كيف أثبّت التطبيق؟') + '</span>', function () {
      if (deferred) installNow(); else openHelp();
    });
    footWrap.appendChild(footBtn);
    if (deferred) footWrap.appendChild(btn('pwa-foot-btn', '<span>تعليمات التثبيت</span>', openHelp));
    footer.appendChild(footWrap);
  }

  function onInstalled() {
    installed = true;
    deferred = null;
    hideBanner();
    closeHelp();
    updateFooter();
    toast({ key: 'install', type: 'success', icon: 'check', msg: 'تم تثبيت التطبيق بنجاح. يمكنك فتحه من الشاشة الرئيسية أو قائمة التطبيقات.', timeout: 7000 });
  }

  /* ============ نافذة المساعدة: تعليمات خاصة بجهاز الزائر فقط ============ */
  var modal = null, dlg = null, lastFocus = null;

  function helpContent() {
    var s = { title: 'تثبيت التطبيق على جهازك', lead: '', steps: [], note: '' };
    if (IS_IOS) {
      s.lead = 'على iPhone و iPad يتم التثبيت من قائمة المشاركة في المتصفح.';
      if (IN_APP) {
        s.note = 'أنت تتصفح من داخل تطبيق آخر. افتح هذه الصفحة أولًا في متصفح Safari (من قائمة ⋯ اختر «فتح في المتصفح»)، ثم اتبع الخطوات.';
      }
      s.steps = [
        'اضغط زر المشاركة ' + icon('share') + ' (يظهر أسفل الشاشة في iPhone، وأعلاها في iPad).',
        'مرّر للأسفل واختر «إضافة إلى الشاشة الرئيسية» ' + icon('plus') + '.',
        'اضغط «إضافة» في الأعلى. ستجد أيقونة البرلمان الطلابي على شاشتك الرئيسية.'
      ];
    } else if (IS_ANDROID) {
      s.lead = 'على هاتف Android يمكنك تثبيت الموقع من قائمة المتصفح.';
      if (BR === 'samsung') {
        s.steps = ['اضغط قائمة المتصفح (≡) أسفل الشاشة.', 'اختر «إضافة الصفحة إلى» ثم «الشاشة الرئيسية»، أو «تثبيت» إن ظهر.', 'أكّد بالضغط على «إضافة» أو «تثبيت».'];
      } else if (BR === 'firefox') {
        s.steps = ['اضغط قائمة المتصفح (⋮).', 'اختر «تثبيت».', 'أكّد بالضغط على «إضافة».'];
      } else if (BR === 'edge') {
        s.steps = ['اضغط قائمة المتصفح (⋯) أسفل الشاشة.', 'اختر «إضافة إلى الهاتف».', 'أكّد بالضغط على «تثبيت».'];
      } else {
        s.steps = ['اضغط قائمة المتصفح (⋮) أعلى الشاشة.', 'اختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».', 'أكّد بالضغط على «تثبيت».'];
      }
    } else if (MAC_SAFARI) {
      s.lead = 'في Safari على Mac (macOS Sonoma 14 أو أحدث) يمكن إضافة الموقع إلى Dock.';
      s.steps = ['من شريط القوائم اختر «ملف».', 'اختر «إضافة إلى Dock».', 'اضغط «إضافة».'];
    } else if (BR === 'firefox') {
      s.lead = 'قد لا يدعم Firefox على الحاسوب تثبيت المواقع كتطبيقات.';
      s.steps = ['للتثبيت افتح هذا الموقع في متصفح Chrome أو Edge.', 'ابحث عن أيقونة التثبيت في شريط العنوان، أو من قائمة المتصفح اختر «تثبيت».'];
    } else if (BR === 'edge') {
      s.lead = (IS_WIN ? 'على Windows' : 'على الحاسوب') + ' يمكنك تثبيت الموقع من متصفح Edge.';
      s.steps = ['اضغط أيقونة التثبيت ' + icon('download') + ' في شريط العنوان، أو القائمة (⋯).', 'اختر «التطبيقات» ثم «تثبيت هذا الموقع كتطبيق».', 'اضغط «تثبيت».'];
    } else if (BR === 'chrome' || BR === 'opera') {
      s.lead = (IS_WIN ? 'على Windows' : 'على الحاسوب') + ' يمكنك تثبيت الموقع من المتصفح.';
      s.steps = ['اضغط أيقونة التثبيت ' + icon('download') + ' في شريط العنوان، أو القائمة (⋮) ثم «حفظ ومشاركة».', 'اختر «تثبيت البرلمان الطلابي».', 'اضغط «تثبيت».'];
    } else {
      s.lead = 'لم نتمكن من تحديد متصفحك بدقة.';
      s.steps = ['ابحث في قائمة المتصفح عن خيار «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».'];
    }
    return s;
  }

  function openHelp() {
    if (modal) return;
    var c = helpContent();
    lastFocus = document.activeElement;
    modal = h('div', 'pwa-modal');
    dlg = h('div', 'pwa-dialog');
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-modal', 'true');
    dlg.setAttribute('aria-labelledby', 'pwa-dlg-t');
    dlg.tabIndex = -1;
    var t = h('h2'); t.id = 'pwa-dlg-t'; t.textContent = c.title;
    dlg.appendChild(btn('pwa-x', icon('x'), closeHelp, 'إغلاق'));
    dlg.appendChild(t);
    var lead = h('p', 'pwa-dlg-lead'); lead.textContent = c.lead; dlg.appendChild(lead);
    if (c.note) { var n = h('p', 'pwa-dlg-note'); n.textContent = c.note; dlg.appendChild(n); }
    var ol = h('ol', 'pwa-steps');
    c.steps.forEach(function (st) { ol.appendChild(h('li', null, st)); });
    dlg.appendChild(ol);
    var act = h('div', 'pwa-dlg-act');
    if (deferred) act.appendChild(btn('pwa-btn', icon('download') + '<span>تثبيت الآن</span>', function () { closeHelp(); installNow(); }));
    act.appendChild(btn('pwa-btn alt', 'إغلاق', closeHelp));
    dlg.appendChild(act);
    modal.appendChild(dlg);
    modal.addEventListener('mousedown', function (e) { if (e.target === modal) closeHelp(); });
    dlg.addEventListener('keydown', onDlgKey);
    document.body.appendChild(modal);
    document.documentElement.classList.add('pwa-lock');
    show(modal);
    dlg.focus();
  }
  function closeHelp() {
    if (!modal) return;
    var m = modal; modal = dlg = null;
    m.classList.remove('pwa-in');
    document.documentElement.classList.remove('pwa-lock');
    setTimeout(function () { if (m.parentNode) m.parentNode.removeChild(m); }, reduceMotion() ? 0 : 280);
    if (lastFocus && lastFocus.focus) { try { lastFocus.focus(); } catch (e) {} }
  }
  function onDlgKey(e) {
    if (e.key === 'Escape') { e.stopPropagation(); closeHelp(); return; }
    if (e.key !== 'Tab') return;
    var f = dlg.querySelectorAll('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])');
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === dlg)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  /* ============ حالة الاتصال ============ */
  var wasOffline = false;
  function goOffline() {
    wasOffline = true;
    toast({
      key: 'conn', type: 'warn', icon: 'wifiOff', persist: true,
      msg: 'أنت غير متصل بالإنترنت حاليًا. قد يبقى المحتوى الذي فتحته سابقًا متاحًا، أما الأخبار والاقتراحات والدردشة وتحديث البيانات فتحتاج اتصالًا.'
    });
  }
  function goOnline() {
    if (!wasOffline) return;
    wasOffline = false;
    var dataMissing = !window.FB; // لم تُحمَّل بيانات الموقع أصلًا بسبب انقطاع سابق
    var o = {
      key: 'conn', type: 'success', icon: 'check',
      msg: dataMissing ? 'عاد الاتصال بالإنترنت. اضغط «تحميل البيانات» لجلب أحدث محتوى.' : 'عاد الاتصال بالإنترنت. تتم مزامنة البيانات تلقائيًا.',
      timeout: dataMissing ? 12000 : 4500
    };
    if (dataMissing) o.actions = [{ label: 'تحميل البيانات', primary: true, onClick: safeReload }];
    toast(o);
    try { window.dispatchEvent(new CustomEvent('pwa:online')); } catch (e) {}
  }

  /* ============ Service Worker والتحديثات ============ */
  var swReg = null, userUpdating = false, refreshing = false;
  function notifyUpdate() {
    toast({
      key: 'update', type: 'info', icon: 'refresh', persist: true,
      msg: 'يتوفر إصدار جديد من التطبيق.',
      actions: [
        { label: 'حدّث الآن', primary: true, onClick: applyUpdate },
        { label: 'لاحقًا', onClick: function () { removeToast('update'); } }
      ]
    });
  }
  function applyUpdate() {
    if (isBusy() && !confirm('قد توجد بيانات لم تُحفظ بعد في هذه الصفحة (نموذج أو لوحة التحكم)، وستُفقد عند التحديث. هل تريد المتابعة؟')) return;
    userUpdating = true;
    var w = swReg && swReg.waiting;
    if (w) {
      w.postMessage({ type: 'SKIP_WAITING' });
      setTimeout(function () { if (!refreshing) { refreshing = true; location.reload(); } }, 4000);
    } else {
      refreshing = true; location.reload();
    }
  }
  function registerSW() {
    if (!('serviceWorker' in navigator)) return;
    var secure = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (!secure) return;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (userUpdating && !refreshing) { refreshing = true; location.reload(); }
    });
    navigator.serviceWorker.register(asset('service-worker.js'), { scope: BASE }).then(function (reg) {
      swReg = reg;
      if (reg.waiting && navigator.serviceWorker.controller) notifyUpdate();
      reg.addEventListener('updatefound', function () {
        var w = reg.installing;
        if (!w) return;
        w.addEventListener('statechange', function () {
          if (w.state === 'installed' && navigator.serviceWorker.controller) notifyUpdate();
        });
      });
      setInterval(function () { reg.update().catch(noop); }, 60 * 60 * 1000);
      document.addEventListener('visibilitychange', function () { if (!document.hidden) reg.update().catch(noop); });
    }).catch(function (err) { console.warn('[PWA] فشل تسجيل الـ Service Worker', err); });
  }

  /* ============ التشغيل ============ */
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault(); // نمنع الشريط الافتراضي ونعرض واجهتنا؛ النافذة الأصلية لا تُفتح إلا بنقرة الزائر
    deferred = e;
    promptUsed = false;
    updateFooter();
    maybeShowBanner();
  });
  window.addEventListener('appinstalled', onInstalled);
  window.addEventListener('offline', goOffline);
  window.addEventListener('online', goOnline);
  window.addEventListener('resize', placeBannerOffset);
  try {
    var mq = matchMedia('(display-mode: standalone)');
    var onMode = function () { if (isStandalone()) { hideBanner(); closeHelp(); updateFooter(); } };
    if (mq.addEventListener) mq.addEventListener('change', onMode); else if (mq.addListener) mq.addListener(onMode);
  } catch (e) {}

  function start() {
    registerSW();
    updateFooter();
    if (!navigator.onLine) goOffline();
    setTimeout(function () { delayDone = true; maybeShowBanner(); }, 4500);
  }
  if (document.readyState === 'complete') start(); else window.addEventListener('load', start);
})();
