import {
  isSupabaseConfigured, createSupabaseClient, registerMerchant, verifySignupOtp,
  submitStoreApplication, signIn, signOut, currentProfile, merchantStore,
  merchantOffers, listApprovedStores, listActiveOffers, listPendingStores,
  reviewStoreApplication, updateOfferQuantity, saveOfferRecord, resendSignupOtp, updateMerchantStore,
  listBanners, saveBannerRecord, deleteBannerRecord
} from './supabase.js';
import logoUrl from './logo.png';
import { locations, locationOptions, findDistrict, distanceKm } from './locations.js';

export async function installEnhancements(ui) {
  const { state, stores, app, showToast, openModal, categories, categoryIcons } = ui;
  let offers = ui.getOffers();
  let auth = { role: null, user: null, profile: null, storeId: null, demo: false };
  let signupDraft = null;
  let demoCode = '';
  let pendingApplications = [];
  let remoteReady = false;
  let promoIndex = -1;
  let storeDetailContext = null;
  let storeDetailFilter = 'all';
  let searchMode = 'stores';
  let accountVersionTaps = 0;
  let accountVersionTimer = null;
  let merchantLocked = false;
  let currentPosition = (() => { try { return JSON.parse(localStorage.getItem('oroud-location-coordinates') || 'null'); } catch { return null; } })();
  const offerFavorites = new Set((() => { try { return JSON.parse(localStorage.getItem('oroud-offer-favorites') || '[]'); } catch { return []; } })());
  const realAuth = isSupabaseConfigured();
  const savedTheme = localStorage.getItem('oroud-theme');
  applyTheme(savedTheme === 'dark' ? 'dark' : 'light', false);
  const savedLocation = localStorage.getItem('oroud-location');
  if (/\/admin-portal-secret\/?$/.test(location.pathname)) state.view = 'admin-login';
  if(!currentPosition){const fallback=findDistrict('فوه القديمة');if(fallback)currentPosition={lat:fallback.lat,lng:fallback.lng,approximate:true,regionId:fallback.regionId,districtName:fallback.name};}
  const locationButton = document.querySelector('#locationButton');
  if (savedLocation && locationButton) locationButton.innerHTML = `${escapeHtml(savedLocation)} <span>⌄</span>`;

  const asStore = row => ({
    id: row.id, dbId: row.id, name: row.name, category: row.category_name || row.category || 'عام',
    area: row.address_text || row.area || '', description: row.description || '',
    latitude: row.latitude, longitude: row.longitude, phone: row.phone_or_whatsapp || row.phone || '',
    openTime: String(row.open_time || '08:00').slice(0,5), closeTime: String(row.close_time || '23:00').slice(0,5),
    approvalStatus: row.approval_status || 'approved', isActive: row.is_active !== false, km: Number(row.km || 0.18), rating: Number(row.rating || 0),
    isOpen: Boolean(row.is_open), color: '#123b32', logo: '🏪', offers: 0,
    hours: hoursText(row.open_time || '08:00', row.close_time || '23:00')
  });
  const asOffer = row => ({
    id: row.id, dbId: row.id, storeId: row.store_id || row.storeId, title: row.title,
    description: row.description || '', imageUrl: row.image_url || row.imageUrl || '',
    old: Number(row.old_price ?? row.old), price: Number(row.new_price ?? row.price),
    qty: Number(row.quantity_available ?? row.qty), active: row.is_active ?? row.active,
    expiresAt: row.expires_at || row.expiresAt || '', emoji: row.emoji || '🏷️'
  });
  const asBanner = row => ({ id:row.id, dbId:row.id, title:row.title || '', target:row.store?.name || '',
    storeId:row.target_store_id || '', description:row.description || '', category:row.category_name || '',
    imageUrl:row.image_url || '', emoji:row.emoji || '🛍️', discount:Number(row.discount_percent || 0),
    active:Boolean(row.is_active), order:Number(row.sort_order || 0) });
  const approved = s => !s?.approvalStatus || (s.approvalStatus === 'approved' && s.isActive !== false);
  const expired = o => o.expiresAt && new Date(o.expiresAt).getTime() <= Date.now();
  const replaceOffers = next => { offers = next; ui.setOffers(next); };
  const replaceStores = next => { stores.splice(0, stores.length, ...next); };
  const clockLabel = value => {
    const [rawHour='08', minute='00'] = String(value || '08:00').slice(0,5).split(':');
    const hour = Number(rawHour), suffix = hour < 12 ? 'ص' : 'م';
    return `${hour % 12 || 12}:${minute} ${suffix}`;
  };
  const hoursText = (openTime, closeTime) => `يفتح ${clockLabel(openTime)} · يغلق ${clockLabel(closeTime)}`;
  const ensureStoreHours = store => {
    if (!store) return store;
    store.openTime ||= '08:00'; store.closeTime ||= '23:00';
    store.hours = hoursText(store.openTime, store.closeTime);
    return store;
  };
  const demoStoreTimes = [['08:00','23:00'],['06:00','22:00'],['10:00','22:00'],['09:00','23:00'],['09:00','21:00'],['00:00','23:59']];
  stores.forEach((store,index) => { const defaults=demoStoreTimes[index]||['08:00','23:00']; store.openTime ||= defaults[0]; store.closeTime ||= defaults[1]; ensureStoreHours(store); });
  const getStore = id => ensureStoreHours(stores.find(s => String(s.id) === String(id)));
  const getMerchantLockKey = () => `oroud-merchant-pin:${auth.user?.id || auth.storeId || state.merchantStoreId || 'device'}`;
  function enterMerchantState() { merchantLocked=Boolean(localStorage.getItem(getMerchantLockKey())); state.view=merchantLocked?'merchant-locked':'merchant'; }
  function fillDistrictSelect(select, regionId, query = '', selectedName = '') {
    if (!select) return;
    const region = locations.find(item => item.id === regionId) || locations[0];
    const matches = region.districts.filter(district => district.name.includes(query.trim()));
    select.innerHTML = matches.map(district => `<option value="${escapeHtml(district.name)}" ${district.name === selectedName ? 'selected' : ''}>${escapeHtml(district.name)}</option>`).join('');
    if (!matches.length) select.innerHTML = '<option value="">لا توجد نتائج</option>';
  }
  function setCurrentLocation(locationData, label, regionId = '', districtName = '') {
    if (!locationData) return;
    currentPosition = { lat:Number(locationData.lat), lng:Number(locationData.lng), approximate:Boolean(locationData.approximate), regionId, districtName };
    localStorage.setItem('oroud-location-coordinates',JSON.stringify(currentPosition));
    localStorage.setItem('oroud-location',label);
    stores.forEach(store=>{const km=distanceKm(currentPosition,{lat:store.latitude,lng:store.longitude});if(km!==null)store.km=km;});
    const button=document.querySelector('#locationButton');
    if (button) button.innerHTML=`${escapeHtml(label)} <span>⌄</span>`;
  }
  async function getDeviceCoordinates() {
    if (window.Capacitor?.isNativePlatform?.()) {
      const {Geolocation}=await import('@capacitor/geolocation');
      const position=await Geolocation.getCurrentPosition({enableHighAccuracy:true,timeout:15000});
      return {lat:position.coords.latitude,lng:position.coords.longitude,approximate:false};
    }
    const position=await new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,reject,{enableHighAccuracy:true,timeout:15000}));
    return {lat:position.coords.latitude,lng:position.coords.longitude,approximate:false};
  }
  function applyTheme(theme, persist = true) {
    document.documentElement.dataset.theme = theme;
    if (persist) localStorage.setItem('oroud-theme', theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = theme === 'dark' ? '#0B0D10' : '#FFFFFF';
    document.querySelectorAll('[data-theme-choice]').forEach(button => button.classList.toggle('active', button.dataset.themeChoice === theme));
  }
  function isOpenNow(store) {
    if (!store?.isOpen) return false;
    const open = String(store.openTime || '08:00').slice(0,5), close = String(store.closeTime || '23:00').slice(0,5);
    if (open === close) return true;
    const time = new Intl.DateTimeFormat('en-GB', { timeZone:'Asia/Aden', hour:'2-digit', minute:'2-digit', hourCycle:'h23' }).format(new Date());
    return open < close ? time >= open && time < close : time >= open || time < close;
  }
  const syncStoreOfferCount = storeId => {
    const store = getStore(storeId);
    if (store) store.offers = offers.filter(o => String(o.storeId) === String(storeId) && o.active && o.qty > 0 && !expired(o)).length;
  };
  const pendingMock = () => stores.filter(s => s.approvalStatus === 'pending_review');
  const errorText = error => error?.message || 'حدث خطأ. حاول مرة أخرى.';
  const setNotice = (form, message, bad = true) => {
    const el = form?.querySelector('[data-auth-notice]');
    if (el) { el.textContent = message; el.classList.toggle('error', bad); el.hidden = !message; }
    else if (message) showToast(message);
  };

  async function loadPublicData() {
    if (!realAuth) return;
    try {
      const [{ data: storeRows, error: storesError }, { data: offerRows, error: offersError }, { data: bannerRows, error: bannersError }] = await Promise.all([listApprovedStores(), listActiveOffers(), listBanners(auth.role === 'admin')]);
      if (storesError) throw storesError;
      if (offersError) throw offersError;
      if (bannersError) throw bannersError;
      replaceStores((storeRows || []).map(asStore));
      replaceOffers((offerRows || []).map(asOffer));
      if (bannerRows) ui.setBanners(bannerRows.map(asBanner));
      remoteReady = true;
      if (state.view === 'customer') ui.render();
    } catch (error) { console.warn('Could not load public deals:', error); }
  }

  async function loadMerchantWorkspace() {
    const { data: storeRow, error: storeError } = await merchantStore(auth.user.id);
    if (storeError || !storeRow) throw storeError || new Error('لم نعثر على ملف متجر لهذا الحساب.');
    const store = asStore(storeRow);
    stores.unshift(store);
    auth.storeId = store.id;
    state.merchantStoreId = store.id;
    const { data: offerRows, error: offersError } = await merchantOffers(store.id);
    if (offersError) throw offersError;
    replaceOffers([...offers.filter(o => o.storeId !== store.id), ...(offerRows || []).map(asOffer)]);
  }

  async function fetchProfile(expectedRole) {
    const { data: profile, error } = await currentProfile();
    if (error || !profile || !profile.is_active || (expectedRole && profile.role !== expectedRole)) {
      await signOut();
      throw new Error('الحساب غير نشط أو لا يملك صلاحية الدخول لهذه اللوحة.');
    }
    auth = { ...auth, role: profile.role, user: { id: profile.id, email: profile.email }, profile, demo: false };
    return profile;
  }

  async function completeMockApplication(application) {
    const store = { id: `mock-${Date.now()}`, name: application.name, category: application.category,
      area: application.area, description: application.description, latitude: Number(application.latitude),
      longitude: Number(application.longitude), phone: application.phone, email: application.email,
      approvalStatus: 'pending_review', km: 0.45, rating: 0, isOpen: false, openTime:'08:00', closeTime:'23:00', color: '#123b32',
      logo: '🏪', offers: 0, hours: hoursText('08:00','23:00') };
    stores.unshift(store);
    auth = { role: 'merchant', user: { id: store.id, email: application.email }, profile: { name: store.name, role: 'merchant', is_active: true }, storeId: store.id, demo: true };
    state.merchantStoreId = store.id;
    enterMerchantState();
    ui.render();
    showToast('تأكد بريدك التجريبي. طلب المتجر قيد مراجعة الإدارة.');
  }

  function localInputDate(value) {
    if (!value) return '';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 16);
  }

  function formatRemaining(value) {
    const ms = new Date(value).getTime() - Date.now();
    if (!Number.isFinite(ms) || ms <= 0) return 'انتهى العرض';
    const total = Math.floor(ms / 1000), days = Math.floor(total / 86400), hours = Math.floor(total % 86400 / 3600), mins = Math.floor(total % 3600 / 60), secs = total % 60;
    return days ? `ينتهي خلال ${days} يوم و${hours} ساعة` : `ينتهي خلال ${hours}س ${mins}د ${secs}ث`;
  }

  function secureSetView(view) {
    if (view === 'merchant') {
      if (auth.role !== 'merchant') view = 'merchant-entry';
      else if (localStorage.getItem(getMerchantLockKey())) view = 'merchant-locked';
    } else if (view === 'admin') {
      if (auth.role !== 'admin') view = 'admin-login';
    }
    state.view = view;
    state.showAllOffers = false;
    if (view === 'customer') { localStorage.setItem('wafra-started', '1'); if (realAuth) void loadPublicData(); }
    if (view === 'merchant') localStorage.setItem('wafra-started', '1');
    ui.render();
  }

  ui.setSetView(secureSetView);
  ui.setRender(function securedRender() {
    if (state.view === 'merchant' && auth.role !== 'merchant') state.view = 'merchant-entry';
    if (state.view === 'admin' && auth.role !== 'admin') state.view = 'admin-login';
    const privateViews = ['welcome','merchant-entry','merchant-login','merchant-signup','merchant-otp','admin-login','merchant-locked'];
    document.querySelector('.app-shell').classList.toggle('onboarding', privateViews.includes(state.view));
    if (state.view === 'welcome') ui.renderWelcome();
    else if (state.view === 'merchant-entry') ui.renderMerchantEntry();
    else if (state.view === 'merchant-login') ui.renderMerchantLogin();
    else if (state.view === 'merchant-signup') ui.renderMerchantSignup();
    else if (state.view === 'merchant-otp') renderOtp();
    else if (state.view === 'admin-login') renderAdminLogin();
    else if (state.view === 'customer') ui.renderCustomer();
    else if (state.view === 'merchant') ui.renderMerchant();
    else if (state.view === 'merchant-locked') renderMerchantLock();
    else if (state.view === 'admin') ui.renderAdmin();
    ui.renderMobileNav();
  });

  ui.setRenderWelcome(function securedWelcome() {
    const old = ui.renderWelcomeBase;
    old();
    const brand = app.querySelector('.welcome-brand');
    if (brand) brand.innerHTML = `<img class="welcome-logo" src="${logoUrl}" alt="عروض" />`;
    app.querySelector('[data-view="admin"]')?.remove();
  });
  ui.setRenderMerchantLogin(renderMerchantLogin);
  ui.setRenderMerchantSignup(renderMerchantSignup);
  ui.setRenderMobileNav(renderMobileNav);
  ui.setRenderCustomer(renderCustomer);
  ui.setOfferCard(offerCard);
  ui.setStoreCard(storeCard);
  ui.setRenderMerchant(renderMerchant);
  ui.setRenderAdmin(renderAdmin);

  function renderMerchantLogin() {
    app.innerHTML = `<section class="access-screen"><button class="back-link" data-view="merchant-entry">→ الرجوع</button><form id="merchantLoginForm" class="access-card"><div class="access-icon">♙</div><span class="welcome-kicker">بوابة التجار</span><h1>دخول التاجر</h1><p>سجّل بالبريد الإلكتروني وكلمة المرور.</p><div class="field"><label>البريد الإلكتروني</label><input name="email" type="email" required autocomplete="username" placeholder="name@example.com"/></div><div class="field"><label>كلمة المرور</label><input name="password" type="password" required autocomplete="current-password" placeholder="••••••••"/></div><p data-auth-notice hidden></p><button class="primary-button wide-button" type="submit">دخول إلى لوحة التاجر ←</button>${realAuth?'':'<button type="button" class="outline-button wide-button" data-demo-login="merchant">دخول تجريبي كـ تاجر</button><small class="access-note">حساب المعاينة: merchant@wafra.demo / DemoMerchant!2026</small>'}<button type="button" class="text-link" data-view="merchant-signup">إنشاء ملف متجر جديد</button></form></section>`;
  }

  function renderMerchantSignup() {
    const regions = locations.map(region => `<option value="${region.id}">${escapeHtml(region.name)}</option>`).join('');
    const districts = locations[0].districts.map(district => `<option value="${escapeHtml(district.name)}">${escapeHtml(district.name)}</option>`).join('');
    app.innerHTML = `<section class="access-screen"><button class="back-link" data-view="merchant-entry">→ الرجوع</button><form id="merchantSignupForm" class="access-card signup-card"><div class="access-icon">＋</div><span class="welcome-kicker">طلب انضمام متجر</span><h1>أنشئ ملف متجرك</h1><p>تحقق من بريدك أولاً، ثم يراجع المدير طلب الانضمام قبل ظهور المتجر للزبائن.</p><div class="form-grid"><div class="field"><label>اسم المتجر *</label><input name="name" required/></div><div class="field"><label>الفئة *</label><select name="category" id="signupCategory" required>${categories.slice(1).map(c=>`<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('')}<option value="__custom__">أخرى / كتابة تصنيف مخصص</option></select></div><div class="field full" data-custom-category hidden><label>النشاط التجاري المخصص *</label><input name="customCategory" maxlength="60" placeholder="مثال: محل عصائر أو ورشة"/></div><div class="field"><label>البريد الإلكتروني *</label><input name="email" type="email" required autocomplete="email"/></div><div class="field"><label>كلمة المرور *</label><input name="password" type="password" minlength="8" required autocomplete="new-password"/></div><div class="field full"><label>رقم الجوال / واتساب *</label><input name="phone" type="tel" required placeholder="+967…"/></div><div class="field"><label>المنطقة الرئيسية</label><select name="region" id="signupRegion">${regions}</select></div><div class="field"><label>ابحث في الأحياء</label><input name="districtSearch" id="signupDistrictSearch" placeholder="ابحث عن الحي"/></div><div class="field"><label>الحي *</label><select name="district" id="signupDistrict" required>${districts}</select></div><div class="field full"><label>المعلم أو العنوان الدقيق *</label><input name="areaDetail" required placeholder="بجانب جولة كذا · شارع الستين"/></div><input name="latitude" type="hidden"/><input name="longitude" type="hidden"/><div class="field full"><p class="field-hint">إحداثيات الحي تقديرية؛ حدّد GPS للحصول على موقع دقيق.</p></div><div class="field full"><label>وصف المتجر</label><textarea name="description"></textarea></div></div><button type="button" class="outline-button gps-button" id="signupGps">⌖ تحديد موقع المتجر بدقة عبر GPS</button><p data-auth-notice hidden></p><button class="primary-button wide-button" type="submit">إرسال رمز التحقق إلى بريدي ←</button><small class="access-note">لن يُنشر المتجر قبل إدخال الرمز وموافقة المدير.</small></form></section>`;
  }

  function renderOtp() {
    app.innerHTML = `<section class="access-screen"><button class="back-link" data-view="merchant-signup">→ تعديل البيانات</button><form id="merchantOtpForm" class="access-card"><div class="access-icon">✉</div><span class="welcome-kicker">تأكيد البريد الإلكتروني</span><h1>أدخل رمز التحقق</h1><p>أرسلنا رمزاً من 6 أرقام إلى <strong>${escapeHtml(signupDraft?.email || state.pendingEmail || '')}</strong>.</p>${realAuth?'':'<div class="otp-demo">رمز التحقق التجريبي الخاص بك هو: <strong class="demo-otp-value">123456</strong><small>وضع محلي — لم يُرسل هذا الرمز عبر البريد.</small></div>'}<div class="field"><label>رمز OTP</label><input name="token" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required placeholder="000000"/></div><p data-auth-notice hidden></p>${realAuth?'<button class="primary-button wide-button" type="submit">تحقق وأنشئ طلب المتجر</button><button type="button" class="text-link" id="resendSignupOtp">إعادة إرسال الرمز</button>':'<button type="button" class="outline-button wide-button" id="fillDemoOtp">تعبئة الرمز تلقائياً</button><button class="primary-button wide-button" type="submit">تحقق وأنشئ طلب المتجر</button>'}</form></section>`;
    if (!realAuth) {
      const input = app.querySelector('#merchantOtpForm [name="token"]');
      if (input && demoCode) input.dataset.demoToken = demoCode;
    }
  }

  function renderAdminLogin() {
    app.innerHTML = `<section class="access-screen"><button class="back-link" data-view="welcome">→ الرجوع</button><form id="adminLoginForm" class="access-card"><div class="access-icon">⚙</div><span class="welcome-kicker">وصول مقيّد</span><h1>دخول الإدارة</h1><p>تسجّل هذه الصفحة الدخول وتتحقق من دور admin للملف قبل فتح لوحة الإدارة.</p><div class="field"><label>البريد الإلكتروني</label><input name="email" type="email" required autocomplete="username"/></div><div class="field"><label>كلمة المرور</label><input name="password" type="password" required autocomplete="current-password"/></div><p data-auth-notice hidden></p><button class="primary-button wide-button" type="submit">تحقق وافتح لوحة الإدارة</button>${realAuth?'':'<button type="button" class="outline-button wide-button" data-demo-login="admin">دخول تجريبي كـ إدارة</button><small class="access-note">حساب المعاينة: admin@wafra.demo / DemoAdmin!2026</small>'}</form></section>`;
  }

  function renderMobileNav() {
    let nav = document.querySelector('.mobile-nav');
    if (!nav) { nav = document.createElement('nav'); nav.className = 'mobile-nav'; document.body.append(nav); }
    nav.hidden = state.view !== 'customer';
    if (nav.hidden) return;
    const links = [
      ['⌂','الرئيسية','home'],
      ['⌖','الأقرب','nearest'],
      ['♡','المفضلة','favorites'],
      ['♙','حسابي','account']
    ];
    nav.innerHTML = links.map(([icon,label,action]) => `<button data-customer-nav="${action}"><b>${icon}</b>${label}</button>`).join('');
  }

  function storeCard(store) {
    if (!approved(store)) return '';
    const km=distanceKm(currentPosition,{lat:store.latitude,lng:store.longitude}); if(km!==null)store.km=km;
    const visibleStore = { ...ensureStoreHours({...store}), isOpen:isOpenNow(store) };
    const base = ui.storeCardBase(visibleStore);
    return base.replace('</div><div class="store-bottom">', `</div><div class="store-hours">◷ ${escapeHtml(visibleStore.hours)}</div><div class="store-bottom">`);
  }

  function offerCard(offer) {
    const store = getStore(offer.storeId);
    if (!offer.active || offer.qty <= 0 || expired(offer) || (store && !approved(store))) return '';
    const base = ui.offerCardBase(offer);
    if (!base) return '';
    const countdown = offer.expiresAt ? `<small class="offer-countdown" data-countdown data-expiry="${escapeHtml(offer.expiresAt)}">${formatRemaining(offer.expiresAt)}</small>` : '';
    const share = `<button type="button" class="offer-share" data-share-offer="${escapeHtml(String(offer.id))}" aria-label="مشاركة العرض">↗ مشاركة</button>`;
    return base.replace('</div></article>', `${countdown}${share}</div></article>`);
  }

  function renderCustomer() {
    ui.renderCustomerBase();
    app.querySelector('.categories')?.setAttribute('id','customerCategories');
    app.querySelector('.hero')?.setAttribute('aria-roledescription','carousel');
    if (promoIndex < 0) rotatePromo(false);
    if (remoteReady) {
      const oldLabel = app.querySelector('.welcome-row p');
      if (oldLabel) oldLabel.textContent = 'العروض والمتاجر المعتمدة القريبة منك.';
    }
  }

  function renderMerchant() {
    ui.renderMerchantBase();
    const store = getStore(auth.storeId || state.merchantStoreId);
    const hoursField = app.querySelector('#hoursInput')?.closest('.field');
    if (hoursField && store) {
      hoursField.className = 'merchant-hours-summary';
      hoursField.innerHTML = `<div><small>وقت الفتح</small><strong>${escapeHtml(clockLabel(store.openTime))}</strong></div><div><small>وقت الإغلاق</small><strong>${escapeHtml(clockLabel(store.closeTime))}</strong></div>`;
    }
    if (store?.approvalStatus === 'pending_review') {
      app.insertAdjacentHTML('afterbegin', '<div class="approval-status pending">طلب متجرك قيد المراجعة. لن يظهر للزبائن قبل موافقة الإدارة.</div>');
    } else if (store?.approvalStatus === 'rejected') {
      app.insertAdjacentHTML('afterbegin', '<div class="approval-status rejected">لم تتم الموافقة على طلب المتجر. تواصل مع الإدارة لتحديث البيانات.</div>');
    }
    app.querySelectorAll('.data-table tbody tr').forEach(row => {
      const id = row.querySelector('[data-edit]')?.dataset.edit;
      const offer = offers.find(o => String(o.id) === String(id));
      const quantity = row.children[2];
      if (!offer || !quantity) return;
      quantity.innerHTML = `<div class="quantity-controls"><button type="button" data-qty-offer="${offer.id}" data-delta="-1" aria-label="إنقاص الكمية" ${offer.qty<=0?'disabled':''}>−</button><strong>${new Intl.NumberFormat('en-US').format(offer.qty)}</strong><button type="button" data-qty-offer="${offer.id}" data-delta="1" aria-label="زيادة الكمية">＋</button><small>قطعة</small></div>`;
      const status = row.querySelector('.table-status');
      if (status) { status.classList.toggle('ended', offer.qty === 0 || !offer.active); status.textContent = offer.qty === 0 ? 'نفدت الكمية' : offer.active ? 'نشط' : 'موقوف'; }
    });
  }

  function bannerForm(banner = {}) {
    const storeId = banner.storeId || stores.find(store => store.name === banner.target)?.id || '';
    const storeOptions = stores.map(store => `<option value="${escapeHtml(String(store.id))}" ${String(store.id) === String(storeId) ? 'selected' : ''}>${escapeHtml(store.name)}</option>`).join('');
    return `<div class="form-grid"><div class="field full"><label>العنوان الرئيسي</label><input name="bannerTitle" required maxlength="70" value="${escapeHtml(banner.title || '')}" placeholder="تخفيضات نهاية الأسبوع"/></div><div class="field"><label>المتجر المرتبط</label><select name="bannerStore" required>${storeOptions}</select></div><div class="field"><label>نسبة الخصم %</label><input name="bannerDiscount" type="number" min="0" max="100" step="1" value="${Number(banner.discount || 0)}"/></div><div class="field"><label>الفئة</label><input name="bannerCategory" maxlength="40" value="${escapeHtml(banner.category||'')}" placeholder="إلكترونيات"/></div><div class="field"><label>الأيقونة</label><select name="bannerEmoji">${['🛍️','🛒','👗','📱','🍔','✨','🎉','🏷️'].map(icon=>`<option ${icon===(banner.emoji||'🛍️')?'selected':''}>${icon}</option>`).join('')}</select></div><div class="field full"><label>الوصف المختصر</label><textarea name="bannerDescription" maxlength="110" placeholder="وفّر أكثر على اختياراتك المفضلة">${escapeHtml(banner.description || '')}</textarea></div></div>`;
  }

  function persistBanners() {
    ui.setBanners([...ui.getBanners()]);
    ui.render();
  }

  function saveBanner(form, existing) {
    const field = name => form.querySelector(`[name="${name}"]`);
    const title = field('bannerTitle').value.trim();
    const store = getStore(field('bannerStore').value);
    const discount = Number(field('bannerDiscount').value || 0);
    if (!title || !store || !Number.isInteger(discount) || discount < 0 || discount > 100) { showToast('أكمل العنوان والمتجر وأدخل خصماً بين 0 و100%.'); return false; }
    const banner = existing || { id:`banner-${Date.now()}`, active:true, order:ui.getBanners().length };
    Object.assign(banner,{ title, target:store.name, storeName:store.name, storeId:store.id, category:field('bannerCategory').value.trim(), emoji:field('bannerEmoji').value, description:field('bannerDescription').value.trim(), discount });
    if (!existing) ui.setBanners([...ui.getBanners(), banner]); else persistBanners();
    if (!existing) ui.render();
    showToast(existing ? 'تم تحديث البانر.' : 'تمت إضافة البانر إلى الشريط المتحرك.');
    if (realAuth && auth.role === 'admin') void saveBannerRecord(banner).then(({data,error})=>{
      if (error) throw error;
      if (data) { banner.dbId=data.id; banner.id=data.id; ui.setBanners([...ui.getBanners()]); }
    }).catch(error=>showToast(`تعذّر حفظ البانر في Supabase: ${errorText(error)}`));
    return true;
  }

  function renderAdminBanners() {
    app.querySelector('#addBanner')?.closest('.panel')?.remove();
    const banners = ui.getBanners();
    const panel = `<section class="panel promo-admin-panel"><div class="panel-heading"><div><h2>إدارة البانرات الترويجية المتحركة</h2><p>أنشئ بانرات نصية تظهر تلقائياً أعلى الصفحة الرئيسية.</p></div><button type="button" class="primary-button" id="addPromoBanner">＋ إضافة بانر</button></div><div class="promo-banner-list">${banners.map((banner,index)=>`<article class="promo-banner-row"><div class="promo-banner-copy"><strong>${escapeHtml(banner.title)}</strong><span>${escapeHtml(banner.target || banner.storeName || 'بدون متجر')} · ${escapeHtml(banner.description || '—')}</span></div><b class="promo-banner-discount">${banner.discount ? `${Number(banner.discount)}%` : '—'}</b><label class="promo-banner-toggle"><input type="checkbox" data-toggle-banner="${index}" ${banner.active ? 'checked' : ''}/> نشط</label><div class="promo-banner-actions"><button type="button" class="mini-action" data-edit-banner="${index}">تعديل</button><button type="button" class="mini-action reject-button" data-delete-banner="${index}">حذف</button></div></article>`).join('') || '<div class="empty-state">لا توجد بانرات. أضف أول بانر ليظهر في الصفحة الرئيسية.</div>'}</div></section>`;
    app.insertAdjacentHTML('beforeend',panel);
  }

  function renderAdmin() {
    ui.renderAdminBase();
    renderAdminBanners();
    const pending = realAuth ? pendingApplications : pendingMock();
    const panel = `<section class="panel approval-panel"><div class="panel-heading"><div><h2>طلبات المتاجر</h2><p>مراجعة الطلبات قبل إظهار المتجر وعروضه للزبائن.</p></div><span class="category-badge">🔔 ${pending.length} قيد المراجعة</span></div>${pending.length ? pending.map(s=>`<article class="application-row"><div class="application-info"><strong>${escapeHtml(s.name)}</strong><small>${escapeHtml(s.category||'')} · ${escapeHtml(s.area||'')}</small><small>${escapeHtml(s.email||'')} · ${escapeHtml(s.phone||'')}</small></div><div class="application-actions"><button class="primary-button" data-review-store="${escapeHtml(String(s.id))}" data-decision="approved">موافقة</button><button class="mini-action reject-button" data-review-store="${escapeHtml(String(s.id))}" data-decision="rejected">رفض</button></div></article>`).join('') : '<div class="empty-state">لا توجد طلبات جديدة. ستظهر الطلبات هنا بعد تأكيد البريد.</div>'}</section>`;
    app.insertAdjacentHTML('afterbegin', panel);
    const suspended=stores.filter(store=>store.approvalStatus==='suspended');
    if(suspended.length) app.insertAdjacentHTML('afterbegin',`<section class="panel approval-panel"><div class="panel-heading"><div><h2>المتاجر الموقوفة</h2><p>يمكن إعادة تفعيل المتجر بعد المراجعة.</p></div></div>${suspended.map(store=>`<article class="application-row"><div class="application-info"><strong>${escapeHtml(store.name)}</strong><small>${escapeHtml(store.area)}</small></div><button class="primary-button" data-review-store="${escapeHtml(String(store.id))}" data-decision="approved">إعادة التفعيل</button></article>`).join('')}</section>`);
    const activeStores=stores.filter(store=>store.approvalStatus==='approved'&&store.isActive!==false);
    if(activeStores.length) app.insertAdjacentHTML('beforeend',`<section class="panel approval-panel"><div class="panel-heading"><div><h2>إدارة المتاجر المعتمدة</h2><p>إيقاف متجر يخفيه مع عروضه فوراً.</p></div></div>${activeStores.map(store=>`<article class="application-row"><div class="application-info"><strong>${escapeHtml(store.name)}</strong><small>${escapeHtml(store.area)}</small></div><button class="mini-action reject-button" data-review-store="${escapeHtml(String(store.id))}" data-decision="suspended">إيقاف المتجر</button></article>`).join('')}</section>`);
  }

  function offerForm(offer = {}) {
    return `<div class="form-grid"><div class="field full"><label>اسم المنتج</label><input name="title" required value="${escapeHtml(offer.title||'')}"/></div><div class="field full"><label>وصف مختصر</label><textarea name="description">${escapeHtml(offer.description||'')}</textarea></div><div class="field"><label>السعر قبل الخصم (ريال)</label><input name="old" type="number" min="1" required value="${offer.old||''}"/></div><div class="field"><label>السعر بعد الخصم (ريال)</label><input name="price" type="number" min="0" required value="${offer.price||''}"/></div><div class="field"><label>الكمية المتاحة</label><input name="qty" type="number" min="0" required value="${offer.qty??''}"/></div><div class="field"><label>تاريخ انتهاء العرض (اختياري)</label><input name="expires_at" type="datetime-local" min="${localInputDate(new Date().toISOString())}" value="${localInputDate(offer.expiresAt)}"/></div><div class="field full"><label>صورة المنتج</label><input name="image" type="file" accept="image/*" capture="environment"/><input name="imageUrl" type="hidden" value="${escapeHtml(offer.imageUrl||'')}"/></div></div>`;
  }

  function renderAccountMenu() {
    const themeControl = auth.role === 'admin' ? '' : `<section class="theme-setting"><div><strong>مظهر التطبيق</strong><small>يتوفر اختيارك للزبون والتاجر</small></div><div class="theme-toggle" role="group" aria-label="مظهر التطبيق"><button type="button" data-theme-choice="light">فاتح</button><button type="button" data-theme-choice="dark">داكن</button></div></section>`;
    const versionEntry = auth.role === 'admin' ? '' : '<button type="button" class="account-version" data-secret-entry aria-label="الإصدار 1.0.0">الإصدار 1.0.0</button>';
    let content;
    if (auth.role === 'merchant') content = `${themeControl}<p class="table-muted">${escapeHtml(auth.profile?.name || 'حساب التاجر')}</p><button type="button" class="outline-button wide-button" id="setupMerchantPin">🔒 قفل لوحة المتجر برمز PIN</button><button class="role-card" data-view="merchant"><span class="role-icon">▤</span><span><strong>لوحة المتجر</strong><small>إدارة المنتجات والعروض</small></span></button><button class="role-card" data-view="customer"><span class="role-icon">⌕</span><span><strong>وضع الزبون</strong><small>العودة لتصفح العروض</small></span></button><button class="outline-button wide-button" data-action="logout">تسجيل الخروج</button>${versionEntry}`;
    else if (auth.role === 'admin') content = `<p class="table-muted">حساب الإدارة</p><button class="role-card" data-view="admin"><span class="role-icon">⚙</span><span><strong>لوحة الإدارة</strong><small>إدارة المتاجر والبانرات</small></span></button><button class="outline-button wide-button" data-action="logout">تسجيل الخروج</button>`;
    else content = `${themeControl}<p class="table-muted">تصفح العروض متاح للجميع.</p><button class="role-card" data-view="merchant-entry"><span class="role-icon">▤</span><span><strong>بوابة التجار</strong><small>تسجيل دخول أو إنشاء ملف متجر</small></span></button>${versionEntry}`;
    openModal('حسابي', `<div class="account-options">${content}</div>`, () => true);
    applyTheme(document.documentElement.dataset.theme || 'light', false);
  }

  function renderMerchantLock() {
    app.innerHTML=`<section class="access-screen"><form id="merchantPinUnlockForm" class="access-card"><div class="access-icon">🔒</div><span class="welcome-kicker">حماية لوحة المتجر</span><h1>أدخل رمز القفل</h1><p>الرمز محمي على هذا الجهاز.</p><div class="field"><label>رمز PIN من 4 أرقام</label><input name="pin" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off" required/></div><p data-auth-notice hidden></p><button class="primary-button wide-button" type="submit">فتح لوحة المتجر</button><button type="button" class="outline-button wide-button" data-action="logout">تسجيل الخروج</button></form></section>`;
  }

  async function hashPin(pin, saltText) {
    const salt=saltText?Uint8Array.from(atob(saltText),c=>c.charCodeAt(0)):crypto.getRandomValues(new Uint8Array(16));
    const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(pin),'PBKDF2',false,['deriveBits']);
    const bits=await crypto.subtle.deriveBits({name:'PBKDF2',salt,iterations:150000,hash:'SHA-256'},key,256);
    return {hash:Array.from(new Uint8Array(bits),b=>b.toString(16).padStart(2,'0')).join(''),salt:btoa(String.fromCharCode(...salt))};
  }

  function openPinSetup() {
    openModal('قفل لوحة المتجر',`<form id="merchantPinForm"><p class="table-muted">أنشئ رمزاً من 4 أرقام لقفل لوحة المتجر على هذا الجهاز.</p><div class="field"><label>رمز PIN</label><input name="pin" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" required/></div><div class="field"><label>تأكيد PIN</label><input name="confirmPin" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" required/></div><p data-auth-notice hidden></p><button type="submit" class="primary-button wide-button">تفعيل القفل</button></form>`,()=>true);
  }

  function renderGlobalSearchResults(query) {
    const target=document.querySelector('#globalSearchResults'); if(!target)return;
    const value=String(query||'').trim().toLocaleLowerCase('ar');
    if(!value){target.textContent='اكتب اسم متجر أو منتج للبحث.';return;}
    if(searchMode==='stores'){
      const found=stores.filter(store=>approved(store)&&`${store.name} ${store.area} ${store.category}`.toLocaleLowerCase('ar').includes(value));
      target.innerHTML=found.map(store=>`<button type="button" class="global-search-result" data-store="${escapeHtml(String(store.id))}"><strong>${escapeHtml(store.name)}</strong><small>${escapeHtml(store.category)} · ${escapeHtml(store.area)}</small></button>`).join('')||'<p class="table-muted">لا توجد متاجر مطابقة.</p>';
    }else{
      const found=offers.filter(offer=>offer.active&&offer.qty>0&&!expired(offer)&&approved(getStore(offer.storeId))&&`${offer.title} ${offer.description} ${getStore(offer.storeId)?.name||''}`.toLocaleLowerCase('ar').includes(value));
      target.innerHTML=found.map(offerCard).join('')||'<p class="table-muted">لا توجد عروض مطابقة.</p>';
    }
  }

  function onInput(event) {
    if(event.target.id==='globalSearchInput') renderGlobalSearchResults(event.target.value);
    if(event.target.id==='customerDistrictSearch') fillDistrictSelect(document.querySelector('#customerDistrict'),document.querySelector('#customerRegion')?.value||locations[0].id,event.target.value);
    if(event.target.id==='signupDistrictSearch') fillDistrictSelect(document.querySelector('#signupDistrict'),document.querySelector('#signupRegion')?.value||locations[0].id,event.target.value);
  }

  function saveStoreSettings(store, changes) {
    Object.assign(store, changes);
    store.hours = hoursText(store.openTime, store.closeTime);
    ui.render();
    showToast('تم تحديث إعدادات المتجر.');
    if (realAuth && !auth.demo) {
      void updateMerchantStore(store.dbId || store.id, changes).then(({error}) => { if (error) throw error; })
        .catch(error => showToast(`تعذّر حفظ الإعدادات: ${errorText(error)}`));
    }
  }

  function renderStoreDetails(store) {
    ensureStoreHours(store);
    const storeOffers = offers.filter(o=>String(o.storeId)===String(store.id)&&o.active&&o.qty>0&&!expired(o));
    const mapQuery = store.latitude && store.longitude ? `${store.latitude},${store.longitude}` : store.area;
    const phone = String(store.phone||'').replace(/\D/g,'').replace(/^0/,'');
    const waPhone = phone ? (phone.length===9 ? `967${phone}` : phone) : '';
    const actions = `<div class="store-contact-actions"><a class="outline-button" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}">⌖ الاتجاهات عبر الخريطة</a>${waPhone?`<a class="primary-button" target="_blank" rel="noopener" href="https://wa.me/${waPhone}?text=${encodeURIComponent(`مرحباً ${store.name}، لدي استفسار عن عروضكم.`)}">◉ تواصل واتساب</a>`:'<button class="outline-button" disabled>رقم واتساب غير متوفر</button>'}</div>`;
    storeDetailContext=store; storeDetailFilter='all';
    const tabs=['الكل','الأكثر شعبية',store.category,'المفضلة'];
    openModal(store.name, `<p class="table-muted">⌖ ${escapeHtml(store.area)} · ${Number(store.km||0).toFixed(2)} كيلو</p><p class="store-hours-detail">◷ ${escapeHtml(store.hours)}</p><p><span class="status ${isOpenNow(store)?'':'closed'}">● ${isOpenNow(store)?'مفتوح الآن':'مغلق الآن'}</span></p><p>★ ${store.rating||'—'} · <span class="category-badge">الأسعار مطابقة للمتجر</span></p><button type="button" class="outline-button" data-share-store="${escapeHtml(String(store.id))}">↗ مشاركة المتجر</button>${actions}<div class="tabs store-offer-tabs">${tabs.map((tab,index)=>`<button type="button" class="tab ${index===0?'active':''}" data-store-offers-filter="${index}">${escapeHtml(tab)}</button>`).join('')}</div><h3>العروض المتاحة</h3><div class="offer-grid store-product-list">${storeOffers.map(offerCard).join('')||'<p class="table-muted">لا توجد عروض نشطة حالياً.</p>'}</div>`, () => true);
  }

  function renderQuickView(offer) {
    const store=getStore(offer.storeId); if(!offer||!store)return;
    const image=offer.imageUrl?`<img class="quick-offer-image" src="${escapeHtml(offer.imageUrl)}" alt="${escapeHtml(offer.title)}"/>`:`<div class="quick-offer-image quick-offer-emoji">${escapeHtml(offer.emoji||'🏷️')}</div>`;
    const countdown=offer.expiresAt?`<p class="offer-countdown">${escapeHtml(formatRemaining(offer.expiresAt))}</p>`:'';
    const phone=String(store.phone||'').replace(/\D/g,'').replace(/^0/,'');
    openModal(offer.title,`${image}<p>${escapeHtml(offer.description||'')}</p><p class="offer-store">${escapeHtml(store.name)} · ${escapeHtml(store.area)}</p><div class="prices"><strong class="current-price">${new Intl.NumberFormat('en-US').format(offer.price)} ريال</strong><span class="old-price">${new Intl.NumberFormat('en-US').format(offer.old)} ريال</span></div><p class="stock">الكمية المتبقية: ${new Intl.NumberFormat('en-US').format(offer.qty)}</p>${countdown}<div class="store-contact-actions"><button type="button" class="primary-button" data-share-offer="${escapeHtml(String(offer.id))}">↗ مشاركة العرض</button>${phone?`<a class="outline-button" target="_blank" rel="noopener" href="https://wa.me/${phone.length===9?`967${phone}`:phone}">تواصل واتساب</a>`:''}</div>`,()=>true);
  }

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }

  function rotatePromo(advance = true) {
    const active = (ui.getBanners?.() || []).filter(b => b.active);
    const hero = app.querySelector('.hero');
    if (!hero || !active.length) return;
    promoIndex = advance ? (promoIndex + 1) % active.length : Math.max(0, promoIndex) % active.length;
    const banner = active[promoIndex];
    const kicker = hero.querySelector('.hero-kicker');
    const heading = hero.querySelector('h2');
    const dots = hero.querySelector('.hero-dots');
    if (dots && dots.children.length !== active.length) dots.innerHTML = active.map((_, index) => `<i aria-label="الشريحة ${index + 1}"></i>`).join('');
    if (kicker) kicker.textContent = `✦ ${banner.target || banner.storeName || 'عروض مختارة لك'}`;
    if (heading) heading.innerHTML = `${escapeHtml(banner.title)}<br><em>${escapeHtml(banner.description || (banner.target ? `من ${banner.target}` : 'وفر أكثر'))}</em>`;
    const sticker = hero.querySelector('.hero-sticker');
    if (sticker && Number(banner.discount) > 0) sticker.innerHTML = `خصم<br>${escapeHtml(String(Number(banner.discount)))}%`;
    const art=hero.querySelector('.hero-art');
    if(art){const bag=art.querySelector('.hero-bag');if(bag)bag.innerHTML=banner.imageUrl?`<img src="${escapeHtml(banner.imageUrl)}" alt=""/>`:escapeHtml(banner.emoji||'🛍️');}
    hero.querySelectorAll('.hero-dots i').forEach((dot, index) => dot.classList.toggle('active', index === promoIndex));
  }

  async function beginRegistration(form) {
    const fields = form.elements;
    const region=locations.find(item=>item.id===fields.namedItem('region').value)||locations[0];
    const district=region.districts.find(item=>item.name===fields.namedItem('district').value);
    const areaDetail=fields.namedItem('areaDetail').value.trim();
    const categoryValue=fields.namedItem('category').value;
    const category=categoryValue==='__custom__'?fields.namedItem('customCategory').value.trim():categoryValue;
    const latitude=Number(fields.namedItem('latitude').value)||district?.lat;
    const longitude=Number(fields.namedItem('longitude').value)||district?.lng;
    const application = {
      name: fields.namedItem('name').value.trim(), category,
      email: fields.namedItem('email').value.trim().toLowerCase(), password: fields.namedItem('password').value,
      phone: fields.namedItem('phone').value.trim(), area:`المكلا - ${district?.name || ''} · ${areaDetail}`,
      region:region.name, district:district?.name || '', addressDetail:areaDetail,
      description: fields.namedItem('description').value.trim(), latitude, longitude
    };
    if (!application.name || !application.category || !application.email || application.password.length < 8 || !application.phone || !application.district || !areaDetail || !Number.isFinite(application.latitude) || !Number.isFinite(application.longitude)) throw new Error('أكمل الحقول المطلوبة، واكتب نشاطاً مخصصاً إن اخترت «أخرى».');
    signupDraft = { ...application }; delete signupDraft.password;
    state.pendingEmail = application.email;
    if (realAuth) {
      const { data, error } = await registerMerchant(application);
      if (error) throw error;
      if (data.session) { await signOut(); throw new Error('فعّل Confirm email في إعدادات Supabase حتى لا يتجاوز التسجيل خطوة OTP.'); }
      sessionStorage.setItem('wafra-signup-draft', JSON.stringify(signupDraft));
    } else {
      demoCode = '123456';
    }
    state.view = 'merchant-otp';
    ui.render();
  }

  async function finishOtp(form) {
    const token = form.elements.namedItem('token').value.trim();
    if (!/^\d{6}$/.test(token)) throw new Error('أدخل رمزاً من 6 أرقام.');
    if (!signupDraft) throw new Error('انتهت بيانات التسجيل. ابدأ طلب المتجر من جديد.');
    if (!realAuth) {
      if (token !== demoCode) throw new Error('رمز التحقق غير صحيح.');
      const app = { ...signupDraft };
      await completeMockApplication(app);
      return;
    }
    const { data, error } = await verifySignupOtp(signupDraft.email, token);
    if (error) throw error;
    if (!data.session) throw new Error('لم تُنشأ جلسة بعد التحقق. راجع إعداد تأكيد البريد في Supabase.');
    const { data: storeId, error: applicationError } = await submitStoreApplication(signupDraft);
    if (applicationError) throw applicationError;
    sessionStorage.removeItem('wafra-signup-draft');
    auth = { role: 'merchant', user: data.user, profile: { id: data.user.id, name: signupDraft.name, role: 'merchant', is_active: true }, storeId, demo: false };
    state.merchantStoreId = storeId;
    await loadPublicData();
    try { await loadMerchantWorkspace(); } catch (err) { console.warn(err); }
    state.view = 'merchant';
    ui.render();
    showToast('تم تأكيد البريد. طلب متجرك قيد مراجعة الإدارة.');
  }

  async function loginMerchant(form) {
    const email = form.elements.namedItem('email').value.trim().toLowerCase();
    const password = form.elements.namedItem('password').value;
    if (!realAuth) {
      const mockStore = stores.find(s => s.email?.toLowerCase() === email);
      if (email !== 'merchant@wafra.demo' || password !== 'DemoMerchant!2026') {
        throw new Error(mockStore ? 'حسابات التسجيل التجريبي متاحة في الجلسة الحالية فقط.' : 'بيانات المعاينة: merchant@wafra.demo / DemoMerchant!2026');
      }
      const approvedDemoStore = [...stores].reverse().find(s => s.email && s.approvalStatus === 'approved');
      const store = approvedDemoStore || stores.find(s => String(s.id) === 's1') || stores[0];
      auth = { role:'merchant', user:{id:store.id,email}, profile:{name:store.name,role:'merchant',is_active:true}, storeId:store.id, demo:true };
      state.merchantStoreId = store.id; enterMerchantState(); ui.render(); return;
    }
    const { data, error } = await signIn(email, password);
    if (error) throw error;
    const profile = await fetchProfile('merchant');
    auth.user = data.user; auth.profile = profile;
    await loadMerchantWorkspace();
    enterMerchantState(); ui.render();
  }

  async function loginAdmin(form) {
    const email = form.elements.namedItem('email').value.trim().toLowerCase();
    const password = form.elements.namedItem('password').value;
    if (!realAuth) {
      if (email !== 'admin@wafra.demo' || password !== 'DemoAdmin!2026') throw new Error('بيانات المعاينة: admin@wafra.demo / DemoAdmin!2026');
      auth = { role:'admin', user:{id:'demo-admin',email}, profile:{name:'مدير المعاينة',role:'admin',is_active:true}, demo:true };
      state.view='admin'; renderAdmin(); ui.render(); return;
    }
    const { data, error } = await signIn(email, password);
    if (error) throw error;
    const profile = await fetchProfile('admin');
    auth.user = data.user; auth.profile = profile;
    state.view = 'admin';
    await loadPublicData();
    await refreshPending();
    ui.render();
  }

  async function refreshPending() {
    if (!realAuth) { pendingApplications = pendingMock(); return; }
    const { data, error } = await listPendingStores();
    if (error) throw error;
    pendingApplications = (data || []).map(row => ({...asStore(row), email: row.merchant?.email || '', phone: row.phone_or_whatsapp || row.merchant?.phone_or_username || ''}));
  }

  async function reviewApplication(storeId, decision) {
    const store = getStore(storeId) || pendingApplications.find(s=>String(s.id)===String(storeId));
    if (realAuth) {
      const { error } = await reviewStoreApplication(storeId, decision);
      if (error) throw error;
      pendingApplications = pendingApplications.filter(s=>String(s.id)!==String(storeId));
      if (store) {store.approvalStatus=decision;store.isActive=decision==='approved';}
      await loadPublicData();
    } else {
      if (store) {store.approvalStatus = decision;store.isActive=decision==='approved';}
      pendingApplications = pendingMock();
    }
    ui.render();
    showToast(decision === 'approved' ? 'تمت الموافقة على المتجر.' : decision==='suspended' ? 'تم إيقاف المتجر وإخفاء عروضه.' : 'تم رفض طلب المتجر.');
  }

  async function changeQuantity(id, delta) {
    if (auth.role !== 'merchant') return;
    const offer = offers.find(o=>String(o.id)===String(id));
    if (!offer) return;
    const oldQty = offer.qty, nextQty = Math.max(0, oldQty + Number(delta));
    if (nextQty === oldQty) return;
    offer.qty = nextQty; offer.active = nextQty > 0; syncStoreOfferCount(offer.storeId); ui.render();
    try {
      if (realAuth) {
        const { error } = await updateOfferQuantity(offer.dbId || offer.id, nextQty);
        if (error) throw error;
      }
      showToast(nextQty === 0 ? 'نفدت الكمية، وأُخفي العرض عن الزبائن.' : `الكمية المتبقية: ${nextQty}`);
    } catch (error) { offer.qty=oldQty; offer.active=oldQty>0; ui.render(); showToast(errorText(error)); }
  }

  async function saveOffer(form, existing) {
    const field = name => form.querySelector(`[name="${name}"]`);
    const title = field('title').value.trim();
    const oldPrice = Number(field('old').value), price = Number(field('price').value), qty = Number(field('qty').value);
    if (!title || !oldPrice || !Number.isFinite(price) || oldPrice <= price || qty < 0) { showToast('تأكد من الاسم والأسعار والكمية، ويجب أن يكون سعر العرض أقل من السابق.'); return false; }
    const rawExpiry = field('expires_at').value;
    const offer = existing || { id:`mock-offer-${Date.now()}`, storeId:auth.storeId || state.merchantStoreId, active:true, emoji:'🏷️' };
    Object.assign(offer, { title, description:field('description').value.trim(), old:oldPrice, price, qty,
      expiresAt:rawExpiry ? new Date(rawExpiry).toISOString() : '', imageUrl:field('imageUrl').value, active:qty>0 });
    if (!existing) offers.unshift(offer);
    syncStoreOfferCount(offer.storeId);
    ui.setOffers(offers); ui.render();
    if (realAuth) {
      void saveOfferRecord(auth.storeId, offer).then(({data,error})=>{
        if (error) throw error;
        if (data) { offer.dbId=data.id; offer.id=data.id; }
      }).catch(error=>showToast(`تعذّر حفظ العرض في Supabase: ${errorText(error)}`));
    }
    showToast(existing ? 'تم تحديث العرض' : 'تم نشر العرض مباشرة.');
    return true;
  }

  async function shareOffer(id) {
    const offer = offers.find(o=>String(o.id)===String(id));
    if (!offer) return;
    const store = getStore(offer.storeId);
    const text = `${offer.title} — خصم ${Math.round((1-offer.price/offer.old)*100)}٪\nالسعر الآن ${offer.price} ريال بدلاً من ${offer.old} ريال${store?`\n${store.name} · ${store.area}`:''}`;
    try {
      if (navigator.share) await navigator.share({title:offer.title,text,url:location.href});
      else window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
    } catch (error) { if (error?.name !== 'AbortError') window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener'); }
  }

  async function locateStore(form) {
    try {
      let pos;
      if (window.Capacitor?.isNativePlatform?.()) {
        const { Geolocation } = await import('@capacitor/geolocation');
        pos = await Geolocation.getCurrentPosition({enableHighAccuracy:true,timeout:12000});
      } else {
        pos = await new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,reject,{enableHighAccuracy:true,timeout:12000}));
      }
      form.elements.namedItem('latitude').value = pos.coords.latitude.toFixed(6);
      form.elements.namedItem('longitude').value = pos.coords.longitude.toFixed(6);
      showToast('تم تحديد موقع المتجر.');
    } catch { showToast('تعذّر تحديد الموقع. أدخل الإحداثيات يدوياً.'); }
  }

  async function onSubmit(event) {
    const form = event.target;
    if (form.id === 'merchantPinForm') {
      event.preventDefault(); event.stopImmediatePropagation();
      const pin=form.elements.namedItem('pin').value, confirmPin=form.elements.namedItem('confirmPin').value;
      if (!/^\d{4}$/.test(pin) || pin!==confirmPin) { setNotice(form,'يجب أن يتطابق رمزا PIN وأن يتكونا من 4 أرقام.'); return; }
      const record=await hashPin(pin);
      localStorage.setItem(getMerchantLockKey(),JSON.stringify(record));
      document.querySelector('#modalRoot').innerHTML=''; merchantLocked=true;state.view='merchant-locked';ui.render();showToast('تم تفعيل القفل. أدخل PIN لفتح لوحة المتجر.'); return;
    }
    if (form.id === 'merchantPinUnlockForm') {
      event.preventDefault(); event.stopImmediatePropagation();
      const record=JSON.parse(localStorage.getItem(getMerchantLockKey())||'null');
      const candidate=await hashPin(form.elements.namedItem('pin').value,record?.salt);
      if (!record || candidate.hash!==record.hash) { setNotice(form,'رمز PIN غير صحيح.'); return; }
      merchantLocked=false; state.view='merchant'; ui.render(); return;
    }
    if (!['merchantLoginForm','merchantSignupForm','merchantOtpForm','adminLoginForm'].includes(form.id)) return;
    event.preventDefault(); event.stopImmediatePropagation();
    try {
      if (form.id === 'merchantLoginForm') await loginMerchant(form);
      else if (form.id === 'merchantSignupForm') await beginRegistration(form);
      else if (form.id === 'merchantOtpForm') await finishOtp(form);
      else if (form.id === 'adminLoginForm') await loginAdmin(form);
    } catch (error) { setNotice(form, errorText(error), true); }
  }

  async function onClick(event) {
    const quickCard=event.target.closest('[data-quick-view]');
    if (quickCard && !event.target.closest('button,a')) { const offer=offers.find(item=>String(item.id)===String(quickCard.dataset.quickView)); if(offer){event.preventDefault();event.stopImmediatePropagation();renderQuickView(offer);} return; }
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.secretEntry !== undefined) {
      event.preventDefault(); event.stopImmediatePropagation(); accountVersionTaps++;
      clearTimeout(accountVersionTimer); accountVersionTimer=setTimeout(()=>{accountVersionTaps=0;},4500);
      if (accountVersionTaps >= 7) { accountVersionTaps=0; secureSetView('admin-login'); }
      return;
    }
    if (button.id === 'themeSwitch') {
      event.preventDefault(); event.stopImmediatePropagation();
      applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
      showToast(document.documentElement.dataset.theme === 'dark' ? 'المظهر الداكن' : 'المظهر الفاتح'); return;
    }
    if (button.id === 'setupMerchantPin') {
      event.preventDefault(); event.stopImmediatePropagation(); openPinSetup(); return;
    }
    if (button.dataset.themeChoice) {
      event.preventDefault(); event.stopImmediatePropagation();
      applyTheme(button.dataset.themeChoice);
      showToast(button.dataset.themeChoice === 'dark' ? 'تم تفعيل المظهر الداكن.' : 'تم تفعيل المظهر الفاتح.');
      return;
    }
    if (button.id === 'mobilePreviewToggle') {
      event.preventDefault(); event.stopImmediatePropagation();
      const enabled = document.body.classList.toggle('phone-preview');
      button.setAttribute('aria-pressed', String(enabled));
      button.innerHTML = enabled ? '× <span>إنهاء معاينة الجوال</span>' : '▯ <span>معاينة بحجم الجوال</span>';
      return;
    }
    if (button.id === 'addPromoBanner') {
      event.preventDefault(); event.stopImmediatePropagation();
      openModal('إضافة بانر ترويجي',bannerForm(),()=>saveBanner(document.querySelector('#modalRoot .modal-content'),null));
      return;
    }
    if (button.dataset.editBanner !== undefined) {
      event.preventDefault(); event.stopImmediatePropagation();
      const banner=ui.getBanners()[Number(button.dataset.editBanner)];
      if (banner) openModal('تعديل البانر الترويجي',bannerForm(banner),()=>saveBanner(document.querySelector('#modalRoot .modal-content'),banner));
      return;
    }
    if (button.dataset.deleteBanner !== undefined) {
      event.preventDefault(); event.stopImmediatePropagation();
      const banners=ui.getBanners(), index=Number(button.dataset.deleteBanner), [removed]=banners.splice(index,1);
      if (!removed) return;
      persistBanners(); showToast('تم حذف البانر.');
      if (removed.dbId && realAuth && auth.role==='admin') void deleteBannerRecord(removed.dbId).then(({error})=>{if(error)throw error;}).catch(error=>showToast(`تعذّر حذف البانر: ${errorText(error)}`));
      return;
    }
    if (button.id === 'locationButton') {
      event.preventDefault(); event.stopImmediatePropagation();
      const selectedRegion=currentPosition?.regionId || locations[0].id;
      const selectedDistrict=currentPosition?.districtName || locations[0].districts[0].name;
      const regionOptions=locations.map(region=>`<option value="${region.id}" ${region.id===selectedRegion?'selected':''}>${escapeHtml(region.name)}</option>`).join('');
      const currentRegion=locations.find(region=>region.id===selectedRegion)||locations[0];
      const districtOptions=currentRegion.districts.map(district=>`<option value="${escapeHtml(district.name)}" ${district.name===selectedDistrict?'selected':''}>${escapeHtml(district.name)}</option>`).join('');
      openModal('اختر موقعك', `<div class="location-picker"><div class="field"><label>1. المنطقة الرئيسية</label><select id="customerRegion">${regionOptions}</select></div><div class="field"><label>ابحث عن الحي</label><input id="customerDistrictSearch" placeholder="اكتب اسم الحي"/></div><div class="field"><label>2. الحي</label><select id="customerDistrict">${districtOptions}</select></div><p class="field-hint">مراكز الأحياء تقريبية. استخدم GPS لتحديد موقعك بدقة.</p><button type="button" class="outline-button wide-button" id="customerLocationGps">⌖ استخدم موقعي الحالي بدقة</button></div>`, () => {
        const root=document.querySelector('#modalRoot'), region=locations.find(item=>item.id===root.querySelector('#customerRegion').value)||locations[0], district=region.districts.find(item=>item.name===root.querySelector('#customerDistrict').value);
        if (!district) { showToast('اختر حياً من القائمة.'); return false; }
        setCurrentLocation(district,`المكلا - ${district.name}`,region.id,district.name); ui.render(); showToast('تم تحديث موقعك.'); return true;
      });
      return;
    }
    if (button.id === 'customerLocationGps') {
      event.preventDefault(); event.stopImmediatePropagation();
      try { const gps=await getDeviceCoordinates(); currentPosition=gps; localStorage.setItem('oroud-location-coordinates',JSON.stringify(gps)); localStorage.setItem('oroud-location','موقعي الحالي · GPS'); const locationButton=document.querySelector('#locationButton'); if(locationButton) locationButton.innerHTML='موقعي الحالي · GPS <span>⌄</span>'; document.querySelector('#modalRoot').innerHTML=''; ui.render(); showToast('تم تحديد موقعك بدقة.'); }
      catch { showToast('تعذر تحديد الموقع. اختر المنطقة والحي يدوياً.'); }
      return;
    }
    if (button.id === 'profileSettings') {
      event.preventDefault(); event.stopImmediatePropagation();
      const store=getStore(auth.storeId || state.merchantStoreId);
      if (!store) return;
      openModal('إعدادات المتجر', `<div class="form-grid"><div class="field full"><label>اسم المتجر</label><input name="storeName" required value="${escapeHtml(store.name)}"/></div><div class="field full"><label>العنوان / الحي</label><input name="storeArea" required value="${escapeHtml(store.area)}"/></div><div class="field"><label>وقت الفتح</label><input type="time" name="openTime" required value="${store.openTime}"/></div><div class="field"><label>وقت الإغلاق</label><input type="time" name="closeTime" required value="${store.closeTime}"/></div><p class="field-hint full">تُحسب حالة المتجر وفق هذه الأوقات والمنطقة الزمنية لليمن.</p></div>`, () => {
        const root=document.querySelector('#modalRoot .modal-content'), name=root.querySelector('[name="storeName"]').value.trim(), area=root.querySelector('[name="storeArea"]').value.trim(), openTime=root.querySelector('[name="openTime"]').value, closeTime=root.querySelector('[name="closeTime"]').value;
        if (!name || !area || !openTime || !closeTime) { showToast('أكمل اسم المتجر والعنوان ووقتي الفتح والإغلاق.'); return false; }
        saveStoreSettings(store,{name,area,openTime,closeTime}); return true;
      });
      return;
    }
    if (button.dataset.customerNav) {
      event.preventDefault(); event.stopImmediatePropagation();
      const action=button.dataset.customerNav;
      document.querySelectorAll('.main-nav .nav-item').forEach(item=>item.classList.toggle('active',item.dataset.customerNav===action));
      if (action==='account') {renderAccountMenu();return;}
      if (action==='home') secureSetView('customer');
      else {
        if (state.view!=='customer') secureSetView('customer');
        if (action==='nearest') { state.sort='الأقرب'; ui.render(); }
        if (action==='favorites') { state.sort='المفضلة'; ui.render(); }
        if (action==='categories') app.querySelector('#customerCategories')?.scrollIntoView({behavior:'smooth',block:'center'});
        if (action==='search') document.querySelector('#storeSearch')?.focus();
      }
      return;
    }
    if (button.dataset.demoLogin) {
      event.preventDefault(); event.stopImmediatePropagation();
      if (realAuth) return;
      const form = document.querySelector(button.dataset.demoLogin === 'admin' ? '#adminLoginForm' : '#merchantLoginForm');
      if (!form) return;
      form.elements.namedItem('email').value = button.dataset.demoLogin === 'admin' ? 'admin@wafra.demo' : 'merchant@wafra.demo';
      form.elements.namedItem('password').value = button.dataset.demoLogin === 'admin' ? 'DemoAdmin!2026' : 'DemoMerchant!2026';
      try { if (button.dataset.demoLogin === 'admin') await loginAdmin(form); else await loginMerchant(form); }
      catch (error) { showToast(errorText(error)); }
      return;
    }
    if (button.id === 'fillDemoOtp') {
      event.preventDefault(); event.stopImmediatePropagation();
      const input = document.querySelector('#merchantOtpForm [name="token"]');
      if (input && !realAuth) { input.value = demoCode || '123456'; showToast('تم تعبئة رمز التحقق التجريبي.'); }
      return;
    }
    if (button.dataset.view) {
      event.preventDefault(); event.stopImmediatePropagation();
      const route = button.dataset.view === 'admin' ? 'admin-login'
        : button.dataset.view === 'merchant' ? 'merchant-entry' : button.dataset.view;
      if (document.querySelector('#modalRoot .modal-backdrop')) document.querySelector('#modalRoot').innerHTML = '';
      secureSetView(route);
      return;
    }
    if (button.id === 'accountButton') {
      event.preventDefault(); event.stopImmediatePropagation(); renderAccountMenu(); return;
    }
    if (button.id === 'quickSearch') {
      event.preventDefault(); event.stopImmediatePropagation();
      openModal('البحث عن المتاجر والعروض',`<div class="search-mode"><button type="button" class="tab ${searchMode==='stores'?'active':''}" data-search-mode="stores">المتاجر</button><button type="button" class="tab ${searchMode==='offers'?'active':''}" data-search-mode="offers">العروض</button></div><label class="search-box"><span>⌕</span><input id="globalSearchInput" placeholder="ابحث عن متجر أو منتج..." autocomplete="off"/></label><div id="globalSearchResults" class="global-search-results">اكتب اسم متجر أو منتج للبحث.</div>`,()=>true);
      setTimeout(()=>document.querySelector('#globalSearchInput')?.focus(),30); return;
    }
    if(button.dataset.searchMode){event.preventDefault();event.stopImmediatePropagation();searchMode=button.dataset.searchMode;document.querySelectorAll('[data-search-mode]').forEach(item=>item.classList.toggle('active',item===button));renderGlobalSearchResults(document.querySelector('#globalSearchInput')?.value||'');return;}
    if(button.dataset.storeOffersFilter!==undefined){event.preventDefault();event.stopImmediatePropagation();storeDetailFilter=button.dataset.storeOffersFilter;document.querySelectorAll('[data-store-offers-filter]').forEach(item=>item.classList.toggle('active',item===button));const all=offers.filter(o=>String(o.storeId)===String(storeDetailContext?.id)&&o.active&&o.qty>0&&!expired(o));const visible=storeDetailFilter==='3'?all.filter(o=>offerFavorites.has(String(o.id))):storeDetailFilter==='2'?all.filter(o=>getStore(o.storeId)?.category===storeDetailContext?.category):storeDetailFilter==='1'?[...all].sort((a,b)=>b.qty-a.qty):all;document.querySelector('.store-product-list').innerHTML=visible.map(offerCard).join('')||'<p class="table-muted">لا توجد عروض في هذا القسم.</p>';return;}
    if(button.dataset.shareStore){event.preventDefault();event.stopImmediatePropagation();const store=getStore(button.dataset.shareStore);if(store){const shareText=`${store.name} · ${store.area} — ${location.href}`;if(navigator.share)void navigator.share({title:store.name,text:shareText,url:location.href}).catch(()=>{});else window.open(`https://wa.me/?text=${encodeURIComponent(shareText)}`,'_blank','noopener');}return;}
    if (button.dataset.action === 'logout') {
      event.preventDefault(); event.stopImmediatePropagation();
      if (realAuth && !auth.demo) { try { await signOut(); } catch {} }
      auth={role:null,user:null,profile:null,storeId:null,demo:false};
      localStorage.removeItem('wafra-role'); localStorage.removeItem('wafra-merchant-store');
      state.view='welcome'; ui.render(); return;
    }
    if (button.dataset.store) {
      event.preventDefault(); event.stopImmediatePropagation();
      const store=getStore(button.dataset.store); if (store && approved(store)) renderStoreDetails(store); return;
    }
    if (button.dataset.shareOffer) {
      event.preventDefault(); event.stopImmediatePropagation(); void shareOffer(button.dataset.shareOffer); return;
    }
    if (button.dataset.qtyOffer) {
      event.preventDefault(); event.stopImmediatePropagation(); void changeQuantity(button.dataset.qtyOffer,button.dataset.delta); return;
    }
    if (button.dataset.reviewStore) {
      event.preventDefault(); event.stopImmediatePropagation();
      try { await reviewApplication(button.dataset.reviewStore,button.dataset.decision); }
      catch(error) { showToast(errorText(error)); }
      return;
    }
    if (button.id === 'signupGps') {
      event.preventDefault(); event.stopImmediatePropagation();
      const form=document.querySelector('#merchantSignupForm'); if(form) await locateStore(form); return;
    }
    if (button.id === 'resendSignupOtp') {
      event.preventDefault(); event.stopImmediatePropagation();
      try { const {error}=await resendSignupOtp(signupDraft.email); if(error) throw error; showToast('أُعيد إرسال رمز التحقق.'); }
      catch(error) { showToast(errorText(error)); }
      return;
    }
    if (button.id === 'addOffer' || button.dataset.edit) {
      event.preventDefault(); event.stopImmediatePropagation();
      const existing=button.dataset.edit ? offers.find(o=>String(o.id)===String(button.dataset.edit)) : null;
      openModal(existing?'تعديل العرض':'إضافة عرض جديد',offerForm(existing),()=>saveOffer(document.querySelector('#modalRoot .modal-content'),existing));
    }
  }

  function onChange(event) {
    if (event.target.id === 'signupCategory') {
      const custom = event.target.form?.querySelector('[data-custom-category]');
      if (custom) { custom.hidden=event.target.value!=='__custom__'; custom.querySelector('input').required=event.target.value==='__custom__'; }
      return;
    }
    if (event.target.id === 'signupRegion') {
      fillDistrictSelect(document.querySelector('#signupDistrict'),event.target.value,document.querySelector('#signupDistrictSearch')?.value||'');
      return;
    }
    if (event.target.id === 'customerRegion') {
      fillDistrictSelect(document.querySelector('#customerDistrict'),event.target.value,document.querySelector('#customerDistrictSearch')?.value||'');
      return;
    }
    if (event.target.dataset.toggleBanner !== undefined) {
      event.preventDefault(); event.stopImmediatePropagation();
      const banner=ui.getBanners()[Number(event.target.dataset.toggleBanner)];
      if (!banner) return;
      banner.active=event.target.checked; persistBanners();
      showToast(banner.active ? 'تم تفعيل البانر.' : 'تم إيقاف البانر.');
      if (banner.dbId && realAuth && auth.role==='admin') void saveBannerRecord(banner).then(({error})=>{if(error)throw error;}).catch(error=>showToast(`تعذّر تحديث البانر: ${errorText(error)}`));
      return;
    }
    if (event.target.id !== 'storeOpenToggle') return;
    event.preventDefault(); event.stopImmediatePropagation();
    const store=getStore(auth.storeId || state.merchantStoreId);
    if (!store) return;
    const wasOpen=store.isOpen;
    store.isOpen=event.target.checked;
    ui.render();
    showToast(store.isOpen ? 'المتجر متاح ضمن أوقات الدوام.' : 'تم إيقاف ظهور حالة المتجر كمفتوح.');
    if (realAuth && !auth.demo) void updateMerchantStore(store.dbId || store.id,{isOpen:store.isOpen}).then(({error})=>{
      if (error) throw error;
    }).catch(error=>{store.isOpen=wasOpen;ui.render();showToast(errorText(error));});
  }

  function onImageChange(event) {
    if (event.target.name === 'image' && event.target.files?.[0]) {
      const hidden=event.target.form?.elements.namedItem('imageUrl');
      if (hidden) hidden.value=URL.createObjectURL(event.target.files[0]);
    }
  }

  async function bootstrap() {
    const draft = sessionStorage.getItem('wafra-signup-draft');
    if (draft) { try { signupDraft=JSON.parse(draft); state.pendingEmail=signupDraft.email; state.view='merchant-otp'; } catch { sessionStorage.removeItem('wafra-signup-draft'); } }
    if (!realAuth) return;
    try {
      const client=await createSupabaseClient();
      const {data:{session}}=await client.auth.getSession();
      if (session) {
        const profile=await fetchProfile();
        auth.user=session.user; auth.profile=profile;
        if (profile.role==='merchant') { await loadPublicData(); await loadMerchantWorkspace(); enterMerchantState(); }
        else if (profile.role==='admin') { await loadPublicData(); await refreshPending(); state.view='admin'; }
        else { state.view='customer'; }
      } else if (!draft) { state.view='welcome'; }
      if (state.view === 'customer') await loadPublicData();
    } catch (error) {
      console.warn('Supabase session setup failed:',error);
      if (!draft) state.view='welcome';
    }
    if(/\/admin-portal-secret\/?$/.test(location.pathname)&&auth.role!=='admin') state.view='admin-login';
  }

  document.addEventListener('submit',onSubmit,true);
  document.addEventListener('click',onClick,true);
  document.addEventListener('change',onChange,true);
  document.addEventListener('input',onInput,true);
  document.addEventListener('change',onImageChange,true);
  setInterval(()=>document.querySelectorAll('[data-countdown]').forEach(el=>{el.textContent=formatRemaining(el.dataset.expiry)}),1000);
  setInterval(()=>{ if (state.view === 'customer') rotatePromo(true); },5000);
  await bootstrap();
}

