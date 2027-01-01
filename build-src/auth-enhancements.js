import {
  isSupabaseConfigured, createSupabaseClient, oauthRedirectUrl, registerMerchant, verifySignupOtp,
  submitStoreApplication, signIn, signOut, currentProfile, isCurrentUserAdmin, merchantStore,
  merchantOffers, listApprovedStores, listAllStores, listActiveOffers, listPendingStores,
  reviewStoreApplication, updateOfferQuantity, saveOfferRecord, deleteOfferRecord, resendSignupOtp, updateMerchantStore,
  listBanners, saveBannerRecord, deleteBannerRecord, uploadMedia, updateAdminStore, deleteStoreRecord, listCategories, saveCategory, listRatings, saveRating, markNotificationRead, listAppSettings, saveAppSetting, moderateRating
} from './supabase.js';
import logoUrl from './logo-transparent.png';
import { registerPlugin } from '@capacitor/core';
import { locations, locationOptions, findDistrict, distanceKm } from './locations.js';
const splashLogoUrl = logoUrl;

const NativeNotificationPermission=registerPlugin('NotificationPermission');

export async function installEnhancements(ui) {
  const { state, stores, app, showToast, openModal, categories, categoryIcons } = ui;
  let offers = Array.isArray(ui.getOffers?.()) ? ui.getOffers() : [];
  const realAuth = isSupabaseConfigured();
  let persistedUserRole=localStorage.getItem('orood_user_role')||localStorage.getItem('wafra-role')||'';
  let customerProfile=(()=>{try{return JSON.parse(localStorage.getItem('orood_customer_profile')||localStorage.getItem('oroud-customer-profile')||'null')}catch{return null}})();
  let merchantSession=(()=>{try{return JSON.parse(localStorage.getItem('orood_merchant_session')||'null')}catch{return null}})();
  let merchantOAuthPending=localStorage.getItem('orood_merchant_oauth_pending')==='1';
  let adminOAuthPending=localStorage.getItem('orood_admin_oauth_pending')==='1';
  let auth = { role: null, user: null, profile: null, storeId: null, demo: false };
  let signupDraft = null;
  let pendingApplications = [];
  let pendingListReady = false;
  let remoteReady = false;
  let remoteCategories = [];
  let publicRatings = [];
  let appSettings = {};
  let promoIndex = -1;
  let splashNextView = 'welcome';
  let bannerPointerX=null, suppressBannerClick=false;
  let chatDragMoved=false, chatDragOrigin=null;
  let storeDetailContext = null;
  let storeDetailFilter = 'all';
  let searchMode = 'stores';
  let merchantLocked = false;
  const explicitView=new URLSearchParams(location.search).get('view');
  const validExplicitView=['customer','merchant'].includes(explicitView)?explicitView:'';
  const signupDraftKey=()=>`orood-store-application-draft:${auth.user?.id||'guest'}`;
  function restoreSignupDraft(form){try{const draft=JSON.parse(localStorage.getItem(signupDraftKey())||'null');if(!draft)return;for(const [name,value] of Object.entries(draft)){const field=form.elements.namedItem(name);if(field&&field.type!=='file')field.value=value;}}catch{}}
  function persistSignupDraft(form){try{const draft={};for(const field of form.elements){if(field.name&&field.type!=='file'&&field.type!=='password')draft[field.name]=field.value;}localStorage.setItem(signupDraftKey(),JSON.stringify(draft));}catch{}}

  // Keep old local drafts intact; remote data is authoritative but must not erase user work.

  let inbox=[];
  let lastChatResults=[];
  let onboardingGpsLabel='';
  let locationPickerChanged=false;
  const saveInbox=()=>{};
  const notify=(audience,title,message,storeId='',id='')=>({id,audience,storeId:String(storeId||''),title,message,createdAt:new Date().toISOString(),read:false});
  let currentPosition = (() => { try { const point=JSON.parse(localStorage.getItem('oroud-location-coordinates') || 'null');return point?.approximate?null:point; } catch { return null; } })();
  if(!currentPosition)localStorage.removeItem('oroud-location-coordinates');
  const offerFavorites = new Set((() => { try { return JSON.parse(localStorage.getItem('oroud-offer-favorites') || '[]'); } catch { return []; } })());
  let favoriteView = 'offers';
  const requestedOfferId = new URLSearchParams(location.search).get('offer');
  const isAdminRoute=()=>location.pathname.endsWith('/admin-95.html')||location.pathname.endsWith('admin-95.html');
  const cleanOAuthUrl=()=>{if(location.hash||location.search.includes('code=')||location.search.includes('access_token=')){const clean=new URL(location.href);for(const key of ['code','access_token','refresh_token','token_type','expires_in','expires_at','type','error','error_code','error_description'])clean.searchParams.delete(key);clean.hash='';history.replaceState({},document.title,clean.pathname+clean.search);}};
  let otpCooldownTimer=null;
  let requestedOfferHandled = false;
  const savedTheme = localStorage.getItem('oroud-theme');
  applyTheme(savedTheme === 'dark' ? 'dark' : 'light', false);
  const savedLocation = localStorage.getItem('oroud-location');
  if(persistedUserRole==='customer'&&customerProfile){state.view='customer';localStorage.setItem('orood_customer_profile',JSON.stringify(customerProfile));}
  else if(persistedUserRole==='merchant'&&merchantSession?.mode==='demo'){localStorage.removeItem('orood_merchant_session');localStorage.removeItem('orood_user_role');persistedUserRole='';state.view='welcome';}
  if (isAdminRoute()) state.view = 'admin-login';
  if (requestedOfferId) state.view = customerProfile ? 'customer' : 'customer-profile';
  else if(validExplicitView==='customer')state.view=customerProfile?'customer':'customer-profile';
  else if(validExplicitView==='merchant')state.view='merchant-entry';
  else if (state.view === 'customer' && !customerProfile) state.view = 'customer-profile';
  const returningUser=(persistedUserRole==='customer'&&Boolean(customerProfile))||(persistedUserRole==='merchant'&&auth.role==='merchant');
  const shouldShowSplash=!returningUser&&!sessionStorage.getItem('oroud-splash-shown')&&!requestedOfferId&&!isAdminRoute()&&!['merchant-otp','merchant-login','merchant-signup'].includes(state.view);
  const locationButton = document.querySelector('#locationButton');
  if (locationButton) locationButton.innerHTML = `${escapeHtml(currentPosition?savedLocation||'موقعك الحالي':'حدد موقعك')} <span>⌄</span>`;

  const asStore = row => !row || typeof row !== 'object' ? null : ({
    id: row.id, dbId: row.id, name: row.name, category: row.category_name || row.category || 'عام',
    area: row.address_text || row.area || '', description: row.description || '',
    coverImage: row.cover_image || row.coverImage || '',
    latitude: row.latitude, longitude: row.longitude, phone: row.phone_or_whatsapp || row.phone || '',
    openTime: String(row.open_time || '08:00').slice(0,5), closeTime: String(row.close_time || '23:00').slice(0,5),
    approvalStatus: row.approval_status || 'approved', isActive: row.is_active !== false, activatedAt: row.activated_at||row.approved_at||'', km: Number(row.km || 0), rating: Number(row.rating || 0),
    isOpen: Boolean(row.is_open), color: '#123b32', logo: '', logoUrl: row.logo_url || row.logo || row.store_logo || '', offers: 0,
    hours: hoursText(row.open_time || '08:00', row.close_time || '23:00')
  });
  const asOffer = row => !row || typeof row !== 'object' ? null : ({
    id: row.id, dbId: row.id, storeId: row.store_id || row.storeId, title: row.title,
    description: row.description || '', category:row.category_name||'', imageUrl: row.image || row.image_url || row.imageUrl || '',
    old: Number(row.old_price ?? row.old), price: Number(row.new_price ?? row.price), discountPercent:Number(row.discount_percent)||0,
    qty: Number(row.quantity_available ?? row.qty), active: row.is_active ?? row.active,
    expiresAt: row.expires_at || row.expiresAt || '', emoji: row.emoji || '🏷️'
  });
  const asBanner = row => !row || typeof row !== 'object' ? null : ({ id:row.id, dbId:row.id, title:row.title || '', target:row.store?.name || '',
    storeId:row.store_id || row.target_store_id || '', offerId:row.offer_id||'', description:row.description || row.subtitle || '', category:row.category_name || '',
    imageUrl:row.image || row.image_url || '', emoji:row.emoji || '🛍️', oldPrice:Number(row.old_price||0)||null,newPrice:Number(row.new_price||0)||null,discount:Number(row.discount_percent || 0),displayMode:row.display_mode||'image_only',placement:row.placement||'large',startsAt:row.starts_at||'',endsAt:row.ends_at||'',showPrice:row.show_price===true,showDiscount:row.show_discount!==false,pricePosition:row.price_position||'bottom_start',discountPosition:row.discount_position||'top_end',textColor:row.text_color||'#ffffff',imageFit:row.image_fit||'contain',
    active:Boolean(row.is_active), order:Number(row.sort_order || 0) });
  const approved = s => !s?.approvalStatus || (s.approvalStatus === 'approved' && s.isActive !== false);
  const expired = o => o.expiresAt && new Date(o.expiresAt).getTime() <= Date.now();
  const replaceOffers = next => { offers = Array.isArray(next) ? next.filter(Boolean) : []; ui.setOffers(offers); };
  const persistStores = () => {};
  const replaceStores = next => { stores.splice(0, stores.length, ...(Array.isArray(next) ? next.filter(Boolean) : [])); };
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
  stores.forEach(store => { store.openTime ||= '08:00'; store.closeTime ||= '23:00'; ensureStoreHours(store); });
  const getStore = id => ensureStoreHours(stores.find(s => String(s.id) === String(id)));
  function getMerchantLockKey() { return `oroud-merchant-pin:${auth.user?.id || auth.storeId || state.merchantStoreId || 'device'}`; }
  function enterMerchantState() {
    const store=getStore(auth.storeId||state.merchantStoreId);
    if(store&&store.approvalStatus!=='approved'){state.view=['rejected','suspended'].includes(store.approvalStatus)?'merchant-rejected':'merchant-pending';return;}
    merchantLocked=Boolean(localStorage.getItem(getMerchantLockKey()));state.view=merchantLocked?'merchant-locked':'merchant';
  }
  function persistMerchantSession(){if(auth.role==='merchant'&&auth.storeId){merchantSession={mode:'supabase',storeId:String(auth.storeId),email:auth.user?.email||'',userId:auth.user?.id||''};localStorage.setItem('orood_merchant_session',JSON.stringify(merchantSession));localStorage.setItem('orood_user_role','merchant');}}
  function fillDistrictSelect(select, regionId, query = '', selectedName = '') {
    if (!select) return;
    const region = locations.find(item => item.id === regionId) || locations[0];
    const matches = region.districts.filter(district => district.name.includes(query.trim()));
    select.innerHTML = matches.map(district => `<option value="${escapeHtml(district.name)}" ${district.name === selectedName ? 'selected' : ''}>${escapeHtml(district.name)}</option>`).join('');
    if (!matches.length) select.innerHTML = '<option value="">لا توجد نتائج</option>';
  }
  function setCurrentLocation(locationData, label, regionId = '', districtName = '') {
    if (locationData) {
      currentPosition = { lat:Number(locationData.lat), lng:Number(locationData.lng), approximate:Boolean(locationData.approximate), regionId, districtName };
      localStorage.setItem('oroud-location-coordinates',JSON.stringify(currentPosition));
    } else { currentPosition=null;localStorage.removeItem('oroud-location-coordinates'); }
    localStorage.setItem('oroud-location',label);
    if(currentPosition){stores.forEach(store=>{const km=distanceKm(currentPosition,{lat:store.latitude,lng:store.longitude});store.km=km;});state.sort='الأقرب';}
    const button=document.querySelector('#locationButton');
    if (button) button.innerHTML=`${escapeHtml(label)} <span>⌄</span>`;
  }
  async function getDeviceCoordinates() {
    if (window.Capacitor?.isNativePlatform?.()) {
      const {Geolocation}=await import('@capacitor/geolocation');
      const permission=await Geolocation.checkPermissions();
      if(permission.location!=='granted'&&permission.coarseLocation!=='granted'){
        const requested=await Geolocation.requestPermissions({permissions:['location','coarseLocation']});
        if(requested.location!=='granted'&&requested.coarseLocation!=='granted')throw new Error('location permission denied');
      }
      const position=await Geolocation.getCurrentPosition({enableHighAccuracy:true,timeout:15000,maximumAge:0});
      return {lat:position.coords.latitude,lng:position.coords.longitude,approximate:false};
    }
    if(!navigator.geolocation)throw new Error('Geolocation unavailable');
    const position=await new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,reject,{enableHighAccuracy:true,timeout:15000,maximumAge:0}));
    return {lat:position.coords.latitude,lng:position.coords.longitude,approximate:false};
  }
  async function reverseGeocode(position){const params=new URLSearchParams({format:'json',lat:String(position.lat),lon:String(position.lng),'accept-language':'ar'});const response=await fetch(`https://nominatim.openstreetmap.org/reverse?${params}`,{headers:{Accept:'application/json'}});if(!response.ok)throw new Error(`خدمة تحديد اسم المنطقة غير متاحة (HTTP ${response.status}).`);const data=await response.json(),address=data.address||{},city=address.city||address.town||address.village||address.municipality||address.state||'',district=address.suburb||address.neighbourhood||address.quarter||address.county||'';return [city,district].filter(Boolean).join(' · ')||data.display_name?.split(',').slice(0,3).join(' · ')||'';}
  function gpsErrorMessage(error){const message=String(error?.message||'').toLowerCase();if(error?.code===1||/permission|denied/.test(message))return 'تم رفض إذن الموقع. اسمح بالوصول إلى الموقع من إعدادات المتصفح ثم أعد المحاولة.';if(error?.code===2||/unavailable|position unavailable/.test(message))return 'تعذر تحديد الموقع الحالي. تحقق من تشغيل GPS واتصال الجهاز ثم أعد المحاولة.';if(error?.code===3||/timeout|timed out/.test(message))return 'انتهت مهلة تحديد الموقع بعد 15 ثانية. تحقق من تشغيل GPS ثم أعد المحاولة.';return error?.message||'تعذر تحديد الموقع. تحقق من إذن GPS واتصال الإنترنت ثم أعد المحاولة.';}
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
    const currentlyOpen = open < close ? time >= open && time < close : time >= open || time < close;
    return currentlyOpen;
  }
  const syncStoreOfferCount = storeId => {
    const store = getStore(storeId);
    if (store) store.offers = offers.filter(o => String(o.storeId) === String(storeId) && o.active && o.qty > 0 && !expired(o)).length;
  };
  const syncAllStoreOfferCounts = () => stores.forEach(store => syncStoreOfferCount(store.id));
  const favoritesForStore = id => { try { return new Set(JSON.parse(localStorage.getItem('orood_store_favorites') || localStorage.getItem('wafra-favorites') || '[]')).has(String(id)); } catch { return false; } };
  const pendingMock = () => [];
  const errorText = error => error?.message || 'حدث خطأ. حاول مرة أخرى.';
  const setNotice = (form, message, bad = true) => {
    const el = form?.querySelector('[data-auth-notice]');
    if (el) { el.textContent = message; el.classList.toggle('error', bad); el.hidden = !message; }
    else if (message) showToast(message);
  };
  function startOtpCooldown(seconds=60){localStorage.setItem('orood_otp_resend_after',String(Date.now()+seconds*1000));}
  async function requestNotificationPermission(){
    try{
      if(window.Capacitor?.isNativePlatform?.()){
        const status=await NativeNotificationPermission.request();
        const granted=Boolean(status.granted);localStorage.setItem('orood_notifications_permission',granted?'granted':'denied');
        showToast(granted?'تم تفعيل إذن إشعارات الجهاز.':'لم يتم منح إذن الإشعارات. يمكنك تفعيله من إعدادات الجهاز.');return;
      }
      if(!('Notification' in window)){showToast('إشعارات النظام غير مدعومة في هذا المتصفح.');return;}
      const status=Notification.permission==='default'?await Notification.requestPermission():Notification.permission;
      localStorage.setItem('orood_notifications_permission',status);
      showToast(status==='granted'?'تم تفعيل إذن الإشعارات.':'لم يتم منح إذن الإشعارات.');
    }catch(error){showToast(`تعذّر طلب إذن الإشعارات: ${errorText(error)}`);}
  }
  async function beginGoogleMerchantAuth(){
    if(!realAuth)throw new Error('تسجيل Google متاح بعد ربط Supabase.');
    localStorage.setItem('orood_merchant_oauth_pending','1');
    try{const client=await createSupabaseClient();const {error}=await client.auth.signInWithOAuth({provider:'google',options:{redirectTo:oauthRedirectUrl(),scopes:'email profile',queryParams:{prompt:'select_account'}}});if(error)throw error;}
    catch(error){localStorage.removeItem('orood_merchant_oauth_pending');throw error;}
  }
  async function beginGoogleAdminAuth(){
    if(!realAuth)throw new Error('تسجيل Google متاح بعد ربط Supabase.');
    localStorage.setItem('orood_admin_oauth_pending','1');
    try{const client=await createSupabaseClient();const {error}=await client.auth.signInWithOAuth({provider:'google',options:{redirectTo:oauthRedirectUrl(),scopes:'email profile',queryParams:{prompt:'select_account'}}});if(error)throw error;}
    catch(error){localStorage.removeItem('orood_admin_oauth_pending');adminOAuthPending=false;throw error;}
  }

  async function loadV6Metadata(){if(!realAuth)return;try{const [catResult,settingsResult,ratingResult]=await Promise.all([listCategories(),listAppSettings(),listRatings()]);if(catResult.error)throw catResult.error;if(settingsResult.error)throw settingsResult.error;if(ratingResult.error)throw ratingResult.error;remoteCategories=catResult.data||[];appSettings=Object.fromEntries((settingsResult.data||[]).map(row=>[row.setting_key,row.setting_value]));publicRatings=ratingResult.data||[];if(remoteCategories.length)ui.setCategories?.(remoteCategories.map(row=>row.name_ar));}catch(error){console.warn('v6 metadata unavailable:',error);}}
  async function loadPublicData() {
    if (!realAuth) { replaceStores([]); replaceOffers([]); ui.setBanners([]); remoteReady = false; return; }
    try {
      const [{ data: storeRows, error: storesError }, { data: offerRows, error: offersError }, { data: bannerRows, error: bannersError }] = await Promise.all([auth.role==='admin'?listAllStores():listApprovedStores(), listActiveOffers(auth.role === 'admin'), listBanners(auth.role === 'admin')]);
      if (storesError) throw storesError;
      if (offersError) throw offersError;
      if (bannersError) throw bannersError;
      replaceStores((storeRows || []).map(asStore));
      replaceOffers((offerRows || []).map(asOffer));
      syncAllStoreOfferCounts();
      if (bannerRows) ui.setBanners(bannerRows.map(asBanner));
      await loadV6Metadata();
      remoteReady = true;
      if (state.view === 'customer') ui.render();
    } catch (error) { replaceStores([]); replaceOffers([]); ui.setBanners([]); remoteReady = false; console.warn('Could not load public deals:', error); if(state.view==='customer'||auth.role)ui.render(); }
  }

  async function loadMerchantWorkspace() {
    const { data: storeRow, error: storeError } = await merchantStore(auth.user.id);
    if (storeError || !storeRow) throw storeError || new Error('لم نعثر على ملف متجر لهذا الحساب.');
    const store = asStore(storeRow);
    stores.splice(0,stores.length,...stores.filter(item=>String(item.id)!==String(store.id)));
    stores.unshift(store);
    persistStores();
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

  function secureSetView(view, options={}) {
    if(options.userInitiated&&validExplicitView){const url=new URL(location.href);url.searchParams.delete('view');history.replaceState({},document.title,url.pathname+url.search+url.hash);}
    if (view === 'customer' && !customerProfile) view = 'customer-profile';
    if (view === 'merchant') {
      if (auth.role !== 'merchant') view = 'merchant-entry';
      else if (localStorage.getItem(getMerchantLockKey())) view = 'merchant-locked';
    } else if (view === 'admin') {
      if (auth.role !== 'admin') view = 'admin-login';
    }
    state.view = view;
    state.showAllOffers = false;
    if (view === 'customer') { localStorage.setItem('wafra-started', '1'); if(auth.role==='merchant'){localStorage.setItem('orood_user_role','merchant');localStorage.setItem('orood_merchant_session',JSON.stringify({mode:'supabase',storeId:String(auth.storeId||state.merchantStoreId||''),email:auth.user?.email||'',userId:auth.user?.id||''}));} if (realAuth) void loadPublicData(); }
    if (view === 'merchant') localStorage.setItem('wafra-started', '1');
    ui.render();
  }

  ui.setSetView(secureSetView);
  function decorateVisualContract() {
    const shell = document.querySelector('.app-shell');
    if (!shell) return;
    shell.dataset.orApp = 'true';
    shell.dataset.look = localStorage.getItem('oroud-theme') === 'dark' ? 'dark' : 'light';
    shell.style.setProperty('--coast', 'url(./coast.png)');
    const map = {splash:'entry',welcome:'entry','customer-profile':'profile','customer-account':'profile',customer:'home',merchant:'merchant','merchant-entry':'merchant','merchant-login':'merchant','merchant-signup':'merchant','merchant-otp':'merchant','merchant-pending':'merchant','merchant-rejected':'merchant','merchant-locked':'merchant',admin:'admin','admin-login':'admin'};
    const root = document.querySelector('#appView > :first-child');
    if (!root) return;
    root.dataset.orScreen = map[state.view] || 'entry';
    root.hidden = false;
    document.querySelectorAll('#appView > :not(:first-child)').forEach(el => el.remove());
    document.querySelectorAll('.mobile-nav').forEach(el => { el.hidden = !['customer','customer-account'].includes(state.view); });
    root.querySelectorAll('.welcome-logo,.topbar-logo').forEach(el => { el.dataset.orLogo = 'true'; });
    root.querySelectorAll('.welcome-visual,.merchant-3d').forEach(el => { el.dataset.orArt = 'true'; });
    root.querySelectorAll('.role-cards,.merchant-modal').forEach(el => { el.dataset.orActions = 'true'; });
    root.querySelectorAll('.merchant-modal').forEach(el => { el.dataset.orGate = 'true'; });
    root.querySelectorAll('.categories').forEach(el => { el.dataset.orCategories = 'true'; });
    root.querySelectorAll('.offer-grid').forEach(el => { el.dataset.orGrid = 'true'; });
    root.querySelectorAll('.offer-image img').forEach(el => { el.dataset.orPhoto = 'true'; });
    root.querySelectorAll('.store-card,.store-row').forEach(el => { el.dataset.orRow = 'true'; });
    document.querySelectorAll('.mobile-nav').forEach(el => { el.dataset.orNav = 'true'; });
  }

  ui.setRender(function securedRender() {
    if (['merchant','merchant-pending','merchant-rejected'].includes(state.view) && auth.role !== 'merchant') state.view = 'merchant-entry';
    if (state.view === 'admin' && auth.role !== 'admin') state.view = 'admin-login';
    const privateViews = ['splash','welcome','customer-profile','merchant-entry','merchant-login','merchant-signup','merchant-otp','admin-login','merchant-locked','merchant-pending','merchant-rejected'];
    const onboarding=privateViews.includes(state.view);
    document.querySelector('.app-shell').classList.toggle('onboarding', onboarding);
    const previewTools=document.querySelector('.preview-tools');if(previewTools)previewTools.hidden=onboarding;
    if (state.view === 'splash') renderSplash();
    else if (state.view === 'customer-account') renderCustomerAccount();
    else if (state.view === 'welcome') ui.renderWelcome();
    else if (state.view === 'customer-profile') renderCustomerProfile();
    else if (state.view === 'merchant-entry') ui.renderMerchantEntry();
    else if (state.view === 'merchant-login') ui.renderMerchantLogin();
    else if (state.view === 'merchant-signup') ui.renderMerchantSignup();
    else if (state.view === 'merchant-otp') renderOtp();
    else if (state.view === 'admin-login') renderAdminLogin();
    else if (state.view === 'customer') ui.renderCustomer();
    else if (state.view === 'merchant') ui.renderMerchant();
    else if (state.view === 'merchant-pending') renderMerchantPending();
    else if (state.view === 'merchant-rejected') renderMerchantRejected();
    else if (state.view === 'merchant-locked') renderMerchantLock();
    else if (state.view === 'admin') ui.renderAdmin();
    ui.renderMobileNav();
    decorateVisualContract();
  });

  ui.setRenderWelcome(function securedWelcome() {
    const old = ui.renderWelcomeBase;
    old();
    app.querySelectorAll('.welcome-logo').forEach(image => { image.src = logoUrl; });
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
    app.innerHTML = `<section class="access-screen"><button class="back-link" data-view="welcome">→ الرجوع</button><form id="merchantLoginForm" class="access-card"><div class="access-icon">♙</div><span class="welcome-kicker">بوابة التجار</span><h1>دخول التاجر</h1><p>المتابعة بحساب Google / Gmail هي الطريقة الأسرع والأكثر أماناً.</p><button type="button" class="primary-button wide-button" data-google-merchant>المتابعة بحساب Google / Gmail</button><div class="field"><label>البريد الإلكتروني</label><input name="email" type="email" required autocomplete="username" placeholder="name@example.com"/></div><div class="field"><label>كلمة المرور</label><input name="password" type="password" required autocomplete="current-password" placeholder="••••••••"/></div><p data-auth-notice hidden></p><button class="primary-button wide-button" type="submit">دخول إلى لوحة التاجر ←</button>${realAuth?'<small class="access-note">يمكنك أيضاً استخدام البريد وكلمة المرور.</small>':'<small class="access-note">اضبط مفاتيح Supabase لإتاحة دخول التاجر.</small>'}<button type="button" class="text-link" data-view="merchant-signup">فتح حساب تاجر / إنشاء متجر جديد</button></form></section>`;
    app.querySelector('[data-view="merchant-signup"]')?.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();state.view='merchant-signup';ui.render();showToast('فتح نموذج طلب المتجر');});
    app.querySelector('[data-google-merchant]')?.addEventListener('click',()=>beginGoogleMerchantAuth().catch(error=>setNotice(document.querySelector('#merchantLoginForm'),errorText(error),true)));

  }

  function renderCustomerProfile() {
    app.innerHTML=`<section class="access-screen customer-profile-screen"><div class="access-card"><div class="welcome-brand"><img class="welcome-logo" src="${logoUrl}" alt="عروض"/></div><span class="welcome-kicker">خطوة واحدة للبدء</span><h1>أهلاً بك في عروض</h1><p>أدخل اسمك وعمرك وابدأ فوراً. يمكنك تحديد GPS الآن أو لاحقاً لعرض المسافات الحقيقية.</p><form id="customerProfileForm"><div class="field"><label for="customerName">الاسم الكامل *</label><input id="customerName" name="name" maxlength="60" autocomplete="name" value="${escapeHtml(customerProfile?.name||'')}" placeholder="الاسم (اختياري)"/></div><div class="field"><label for="customerAge">العمر *</label><input id="customerAge" name="age" type="number" min="10" max="100" inputmode="numeric" value="${escapeHtml(customerProfile?.age||'')}" placeholder="العمر (اختياري)"/></div><button type="button" class="outline-button wide-button" id="onboardingGps">⌖ السماح بالموقع الدقيق وتحديد موقعي</button><small class="field-hint" data-location-status>${currentPosition?`تم تحديد الموقع: ${escapeHtml(localStorage.getItem('oroud-location')||'موقعك الحالي')}`:'يمكنك البدء الآن؛ حدد GPS لاحقاً لحساب المسافة الحقيقية.'}</small><button type="button" class="outline-button wide-button" id="enableNotifications">تفعيل إشعارات التطبيق</button><small class="field-hint">نستخدم أذونات الصور/الكاميرا عند اختيار صورة العرض فقط؛ لا نطلب الوصول العام للتخزين.</small><input type="hidden" name="latitude" value="${currentPosition?.lat??''}"/><input type="hidden" name="longitude" value="${currentPosition?.lng??''}"/><p data-auth-notice hidden></p><button class="primary-button wide-button" type="submit">ابدأ التصفح</button></form></div></section>`;
  }

  function renderCustomerAccount() {
    const profile = customerProfile || {};
    const locationLabel = localStorage.getItem('oroud-location') || 'لم يتم حفظ موقع بعد';
    const point = currentPosition && Number.isFinite(Number(currentPosition.lat)) && Number.isFinite(Number(currentPosition.lng)) ? currentPosition : null;
    const avatarSet = ['sun','leaf','star','wave','shop'];
    const avatars = avatarSet.map((name, index) => '<button type="button" data-avatar="' + name + '" aria-label="صورة رمزية ' + (index + 1) + '"><svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="20" fill="hsl(' + (145 + index * 34) + ' 55% 42%)"/><path d="' + (index % 2 ? 'M13 29c5-9 17-12 23-3-5 8-14 11-23 3Z' : 'M17 31c0-10 5-16 7-16s7 6 7 16c-5 3-9 3-14 0Z') + '" fill="white" opacity=".92"/></svg></button>').join('');
    const avatarMarkup = profile.photo ? '<img src="' + escapeHtml(profile.photo) + '" alt="الصورة الشخصية"/>' : '<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="20" fill="var(--primary)"/><path d="M15 35c2-8 16-8 18 0" fill="none" stroke="var(--primary-contrast)" stroke-width="3"/><circle cx="24" cy="19" r="6" fill="var(--primary-contrast)"/></svg>';
    app.innerHTML = '<section class="account-page"><div class="account-page-head"><button class="back-link" data-customer-nav="home">← الرئيسية</button><h1>حسابي</h1></div><section class="account-profile-card"><div class="profile-avatar" data-avatar-preview>' + avatarMarkup + '</div><label class="outline-button avatar-upload" for="customerPhoto">إضافة صورة شخصية</label><input id="customerPhoto" type="file" accept="image/*" hidden/><div class="avatar-options" aria-label="اختيار صورة رمزية">' + avatars + '</div><form id="customerAccountForm"><div class="form-grid"><div class="field full"><label>الاسم</label><input name="name" maxlength="60" value="' + escapeHtml(profile.name || '') + '" placeholder="اسمك"/></div><div class="field"><label>رقم الهاتف (اختياري)</label><input name="phone" inputmode="tel" value="' + escapeHtml(profile.phone || '') + '" placeholder="رقم التواصل"/></div><div class="field"><label>العمر (اختياري)</label><input name="age" type="number" min="10" max="100" value="' + escapeHtml(profile.age || '') + '" placeholder="العمر"/></div><div class="field full"><label>وصف العنوان</label><textarea name="address" rows="2" placeholder="الحي أو معلم قريب">' + escapeHtml(profile.address || '') + '</textarea></div></div><div class="account-location-card"><div><strong>الموقع المحفوظ</strong><small>' + escapeHtml(locationLabel) + '</small></div><button type="button" class="outline-button" data-open-map>تعديل الموقع</button></div><div class="account-map-preview ' + (point ? 'has-coordinates' : '') + '">' + (point ? '<span>موقع محفوظ · ' + Number(point.lat).toFixed(4) + ', ' + Number(point.lng).toFixed(4) + '</span>' : '<span>أضف موقعاً لحساب المسافة وعرض المتاجر القريبة</span>') + '</div><button class="primary-button wide-button" type="submit">حفظ التغييرات</button></form></section><div class="account-shortcuts"><button class="shortcut-card" data-customer-nav="favorites"><b>♡</b><span>المفضلة<small>المتاجر والمنتجات المحفوظة</small></span></button><button class="shortcut-card" data-open-notifications><b>♧</b><span>الإشعارات<small>آخر التنبيهات</small></span></button><button class="shortcut-card" data-open-chat><b>?</b><span>الدعم والمساعد<small>ابحث واسأل بالعربية</small></span></button><button class="shortcut-card" data-view="merchant-entry"><b>▤</b><span>دخول التاجر<small>إدارة المتجر والعروض</small></span></button><button class="shortcut-card danger" data-clear-visitor><b>⌫</b><span>حذف البيانات المحلية<small>إزالة بيانات الزائر من هذا الجهاز</small></span></button></div></section>';
    app.querySelector('#customerPhoto')?.addEventListener('change', event => { const file = event.target.files?.[0]; if (!file) return; const reader = new FileReader(); reader.onload = () => { customerProfile = {...(customerProfile || {}), photo: String(reader.result), avatar: ''}; localStorage.setItem('orood_customer_profile',JSON.stringify(customerProfile)); const preview = app.querySelector('[data-avatar-preview]'); if (preview) preview.innerHTML = '<img src="' + escapeHtml(String(reader.result)) + '" alt="الصورة الشخصية"/>'; }; reader.readAsDataURL(file); });
  }
  function openMapPicker(){
    window.__pendingMapPoint=currentPosition?{lat:currentPosition.lat,lng:currentPosition.lng}:null;
    openModal('تعديل الموقع','<div class="map-picker"><div class="map-canvas" id="sharedMapCanvas"><span>المكلا · اختر موقعك عبر الخريطة</span></div><button type="button" class="outline-button wide-button" id="mapGps">⌖ تحديد موقعي الحالي</button><div class="field"><label>وصف العنوان</label><input id="mapAddress" placeholder="الحي أو الشارع" value="'+escapeHtml(localStorage.getItem('oroud-location')||'')+'"/></div><p class="field-hint" data-map-status>حرّك الدبوس أو اضغط على الخريطة، ثم اضغط حفظ.</p></div>',()=>{const status=document.querySelector('[data-map-status]');if(!window.__pendingMapPoint){if(status)status.textContent='حدد الموقع عبر الخريطة أو GPS للمتابعة.';return false;}const label=document.querySelector('#mapAddress')?.value.trim()||('موقع محفوظ · '+window.__pendingMapPoint.lat.toFixed(4)+', '+window.__pendingMapPoint.lng.toFixed(4));setCurrentLocation(window.__pendingMapPoint,label);window.__pendingMapPoint=null;state.view='customer-account';ui.render();showToast('تم حفظ الموقع.');return true});
    setTimeout(()=>initSharedMap(document.querySelector('#sharedMapCanvas'),window.__pendingMapPoint||{lat:14.5400,lng:49.1300}),40);
  }
  function initSharedMap(container,point){
    if(!container)return; const lat=Number(point.lat)||14.5400,lng=Number(point.lng)||49.1300;
    if(!window.L){container.innerHTML='<span>تعذر تحميل الخريطة. استخدم GPS أو وصف العنوان يدوياً.</span>';return;}
    const map=window.L.map(container).setView([lat,lng],13);window.__sharedMap=map;window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© OpenStreetMap contributors',maxZoom:19}).addTo(map);let marker=window.L.marker([lat,lng],{draggable:true}).addTo(map);window.__sharedMarker=marker;
    const update=pos=>{const p={lat:Number(pos.lat),lng:Number(pos.lng)};window.__pendingMapPoint=p;marker.setLatLng([p.lat,p.lng]);};map.on('click',event=>update(event.latlng));marker.on('dragend',()=>update(marker.getLatLng()));setTimeout(()=>map.invalidateSize(),80);
  }

  function renderMerchantSignup() {
    const oauthEmail=auth.user?.email||'';
    const isOAuth=merchantOAuthPending&&Boolean(auth.user);
    app.innerHTML = `<section class="access-screen"><button class="back-link" data-view="welcome">→ الرجوع</button><form id="merchantSignupForm" class="access-card signup-card"><div class="access-icon">＋</div><span class="welcome-kicker">طلب انضمام متجر</span><h1>فتح حساب تاجر / إنشاء متجر جديد</h1><p>${isOAuth?'أكمل بيانات المتجر؛ بريدك مُعتمد من Google / Gmail.':'أدخل بيانات المتجر؛ يُحفظ الطلب في Supabase بحالة pending_review حتى تعتمده الإدارة.'}</p><div class="form-grid"><div class="field full"><label>اسم صاحب المتجر *</label><input name="ownerName" required minlength="3" maxlength="80" autocomplete="name" placeholder="الاسم الكامل لصاحب الطلب" value="${escapeHtml(auth.profile?.name||auth.user?.user_metadata?.full_name||'')}"/></div><div class="field"><label>اسم المتجر *</label><input name="name" required minlength="3" maxlength="80"/></div><div class="field"><label>الفئة *</label><select name="category" id="signupCategory" required>${categories.slice(1).map(c=>`<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('')}<option value="__custom__">أخرى / كتابة تصنيف مخصص</option></select></div><div class="field full" data-custom-category hidden><label>النشاط التجاري المخصص *</label><input name="customCategory" minlength="3" maxlength="60" placeholder="مثال: محل عصائر أو ورشة"/></div><div class="field full" ${isOAuth?'hidden':''}><label>البريد الإلكتروني *</label><input name="email" type="email" ${isOAuth?'readonly':''} required autocomplete="email" value="${escapeHtml(oauthEmail)}"/></div><div class="field" ${isOAuth?'hidden':''}><label>كلمة المرور *</label><input name="password" type="password" minlength="6" pattern="(?=.*[A-Za-z])(?=.*[0-9]).{6,}" title="6 خانات على الأقل، وتتضمن حرفاً إنجليزياً ورقماً." ${isOAuth?'':'required'} autocomplete="new-password"/></div><div class="field full"><label>رقم الجوال / واتساب *</label><input name="phone" type="tel" required inputmode="numeric" pattern="(77|78|73|71|70)[0-9]{7}" title="أدخل 9 أرقام يمنية تبدأ بـ 77 أو 78 أو 73 أو 71 أو 70." placeholder="771234567"/></div><div class="field full"><label>العنوان *</label><input name="areaDetail" required minlength="3" placeholder="المدينة / الحي / اسم الشارع أو معلم قريب"/></div><input name="latitude" type="hidden"/><input name="longitude" type="hidden"/><div class="field full"><p class="field-hint" data-store-location-status>يمكن تحديد الموقع عبر GPS أو إدخال الإحداثيات يدوياً.</p><div class="manual-coords"><input name="manualLatitude" inputmode="decimal" placeholder="خط العرض · مثال 14.5400"/><input name="manualLongitude" inputmode="decimal" placeholder="خط الطول · مثال 49.1300"/></div></div><div class="field full"><label>وصف المتجر *</label><textarea name="description" required minlength="3" maxlength="400" placeholder="اكتب وصفاً مختصراً عن المتجر"></textarea></div><div class="field full"><label>صورة خلفية / غلاف المتجر</label><input name="coverImage" type="file" accept="image/*"/><input name="coverImageUrl" type="hidden"/><img data-cover-preview class="store-cover-preview" alt="معاينة غلاف المتجر" hidden/></div></div><button type="button" class="outline-button gps-button" id="signupGps">⌖ تحديد موقع المتجر بدقة عبر GPS</button><p data-auth-notice hidden></p>${isOAuth?'':'<button type="button" class="outline-button wide-button" data-google-merchant>المتابعة بحساب Google / Gmail</button>'}<button class="primary-button wide-button" type="submit">إرسال طلب المتجر للمراجعة ←</button><small class="access-note">لن يظهر المتجر للزبائن قبل موافقة الإدارة.</small></form></section>`;
    const signupForm=app.querySelector('#merchantSignupForm');
    restoreSignupDraft(signupForm);
    signupForm?.addEventListener('input',()=>persistSignupDraft(signupForm));
    signupForm?.addEventListener('change',()=>persistSignupDraft(signupForm));
    app.querySelector('[data-view="welcome"]')?.addEventListener('click',()=>secureSetView('welcome'));
    const googleButton=app.querySelector('[data-google-merchant]');if(googleButton){googleButton.classList.remove('outline-button');googleButton.classList.add('primary-button');signupForm?.insertBefore(googleButton,signupForm.querySelector('.form-grid'));}
    app.querySelector('[data-google-merchant]')?.addEventListener('click',()=>beginGoogleMerchantAuth().catch(error=>setNotice(document.querySelector('#merchantSignupForm'),errorText(error),true)));

  }

  function renderOtp() {
    const remaining=Math.max(0,Math.ceil((Number(localStorage.getItem('orood_otp_resend_after'))-Date.now())/1000));
    app.innerHTML = `<section class="access-screen"><button class="back-link" data-view="merchant-signup">→ تعديل البيانات</button><form id="merchantOtpForm" class="access-card"><div class="access-icon">✉</div><span class="welcome-kicker">تأكيد البريد الإلكتروني</span><h1>أدخل رمز التحقق</h1><p>أرسلنا رمزاً من 6 أرقام إلى <strong>${escapeHtml(signupDraft?.email || state.pendingEmail || '')}</strong>.</p>${realAuth?'':'<div class="otp-demo">رمز التحقق التجريبي الخاص بك هو: <strong class="demo-otp-value">123456</strong><small>وضع محلي — لم يُرسل هذا الرمز عبر البريد.</small></div>'}<div class="field"><label>رمز OTP</label><input name="token" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required placeholder="000000"/></div><p data-auth-notice hidden></p>${realAuth?`<button class="primary-button wide-button" type="submit">تحقق وأنشئ طلب المتجر</button><button type="button" class="text-link" id="resendSignupOtp" ${remaining?'disabled':''}>${remaining?`إعادة إرسال الرمز خلال ${remaining} ثانية`:'إعادة إرسال الرمز'}</button>`:'<button type="button" class="outline-button wide-button" id="fillDemoOtp">تعبئة الرمز تلقائياً</button><button class="primary-button wide-button" type="submit">تحقق وأنشئ طلب المتجر</button>'}</form></section>`;
    clearInterval(otpCooldownTimer);
    if(realAuth)otpCooldownTimer=setInterval(()=>{const button=app.querySelector('#resendSignupOtp');if(!button)return;const seconds=Math.max(0,Math.ceil((Number(localStorage.getItem('orood_otp_resend_after'))-Date.now())/1000));button.disabled=seconds>0;button.textContent=seconds?`إعادة إرسال الرمز خلال ${seconds} ثانية`:'إعادة إرسال الرمز';},1000);
    if (!realAuth) {
      const input = app.querySelector('#merchantOtpForm [name="token"]');
      if (input && demoCode) input.dataset.demoToken = demoCode;
    }
  }

  function renderAdminLogin() {
    app.innerHTML=`<section class="access-screen"><div class="access-card"><div class="access-icon">⚙</div><span class="welcome-kicker">وصول مقيّد</span><h1>دخول الإدارة</h1><p>استخدم حساب Google المصرح به لفتح لوحة الإدارة.</p><button type="button" class="primary-button wide-button" data-admin-google>المتابعة بحساب Google / Gmail</button><p data-auth-notice hidden></p></div></section>`;
  }
  function renderMobileNav() {
    let nav = document.querySelector('.mobile-nav');
    if (!nav) { nav = document.createElement('nav'); nav.className = 'mobile-nav'; document.body.append(nav); }
    nav.hidden = !['customer','customer-account'].includes(state.view);
    if (nav.hidden) return;
    const current=state.customerAccountOpen?'account':state.sort==='المفضلة'?'favorites':state.showAllOffers?'offers':'home';
    const links = [['⌂','الرئيسية','home'],['▣','العروض','offers'],['♡','المفضلة','favorites'],['♙','حسابي','account']];
    const icons={home:'<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',offers:'<path d="M4 4h16v16H4z"/><path d="M8 8h8M8 12h8M8 16h5"/>',favorites:'<path d="M20.8 8.7c0 5.2-8.8 10.3-8.8 10.3S3.2 13.9 3.2 8.7A4.7 4.7 0 0 1 12 6.2a4.7 4.7 0 0 1 8.8 2.5Z"/>',account:'<circle cx="12" cy="8" r="3.5"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/>'};
    nav.innerHTML = links.map(([,label,action]) => `<button class="${current===action?'active':''}" aria-current="${current===action?'page':'false'}" data-customer-nav="${action}"><svg viewBox="0 0 24 24" aria-hidden="true">${icons[action]}</svg><span>${label}</span></button>`).join('');
  }

  function renderSplash(){app.innerHTML=`<section class="splash-screen" aria-label="جارٍ تحميل التطبيق"><img class="splash-logo" src="${splashLogoUrl}" alt="شعار عروض"/><span class="splash-loader" role="status" aria-label="جارٍ التحميل"></span></section>`;clearTimeout(renderSplash.timer);renderSplash.timer=setTimeout(()=>{sessionStorage.setItem('oroud-splash-shown','1');if(state.view==='splash'){state.view=splashNextView;ui.render();}},1400);}


  function storeCard(store) {
    if (!store) return '';
    if (!approved(store)) return '';
    const km=distanceKm(currentPosition,{lat:store.latitude,lng:store.longitude}); store.km=km;
    const visibleStore = { ...ensureStoreHours({...store}), isOpen:isOpenNow(store) };
    const base = ui.storeCardBase(visibleStore);
    if (!base) return '';
    const cover = `<div class="store-cover">${store.coverImage?`<img src="${escapeHtml(store.coverImage)}" alt="غلاف ${escapeHtml(store.name||'المتجر')}" loading="lazy"/>`:'<span aria-hidden="true">✦</span>'}</div>`;
    const distance=km===null?'المسافة غير متاحة':distanceLabel(km);
    const rating=Number(store.rating)>0?`★ ${escapeHtml(store.rating)}`:'لا توجد تقييمات بعد';
    const logo=store.logoUrl?`<img src="${escapeHtml(store.logoUrl)}" alt="شعار ${escapeHtml(store.name)}" loading="lazy"/>`:'<span aria-hidden="true">✦</span>';
    return `<article class="store-row" data-store-row="${escapeHtml(String(store.id))}"><button type="button" class="store-row-main" data-store="${escapeHtml(String(store.id))}"><span class="store-row-logo">${logo}</span><span class="store-row-copy"><strong>${escapeHtml(store.name)}</strong><small>${escapeHtml(store.category||'')} · ${escapeHtml(store.area||'')}</small><span class="store-row-meta"><span>${escapeHtml(distance)}</span><span>${rating}</span><span class="status ${isOpenNow(store)?'':'closed'}">${isOpenNow(store)?'مفتوح':'مغلق'}</span></span><small class="store-row-offers">${Number(store.offers)||0} عروض نشطة</small></span></button><button type="button" class="heart ${favoritesForStore(store.id)?'on':''}" data-store-favorite="${escapeHtml(String(store.id))}" aria-label="إضافة المتجر للمفضلة">${favoritesForStore(store.id)?'♥':'♡'}</button></article>`;
  }

  function distanceLabel(km){if(!Number.isFinite(km))return 'المسافة غير متاحة';if(km<1)return `يبعد عنك ${new Intl.NumberFormat('en-US').format(Math.max(1,Math.round(km*1000)))} متر`;return `يبعد عنك ${new Intl.NumberFormat('en-US',{maximumFractionDigits:1}).format(km)} كم`;}

  function offerCard(offer) {
    const store = getStore(offer.storeId);
    if (!offer.active || offer.qty <= 0 || expired(offer) || (store && !approved(store))) return '';
    let base = ui.offerCardBase(offer);
    if (!base) return '';
    if(store){const km=distanceKm(currentPosition,{lat:store.latitude,lng:store.longitude});if(km!==null){store.km=km;base=base.replace(/[·]\s*(?:[0-9٠-٩.]+|Infinity)\s*كيلو/,`· ${distanceLabel(km)}`);}else{base=base.replace(/[·]\s*(?:[0-9٠-٩.]+|Infinity)\s*كيلو/,'· المسافة غير متاحة');}}
    const countdown = offer.expiresAt ? `<small class="offer-countdown" data-countdown data-expiry="${escapeHtml(offer.expiresAt)}">${formatRemaining(offer.expiresAt)}</small>` : '';
    const saved=offerFavorites.has(String(offer.id));
    const favorite=`<button type="button" class="offer-favorite ${saved?'on':''}" data-favorite-offer="${escapeHtml(String(offer.id))}" aria-label="${saved?'إزالة من':'إضافة إلى'} العروض المفضلة">${saved?'♥':'♡'}</button>`;
    const share = `<button type="button" class="offer-share" data-share-offer="${escapeHtml(String(offer.id))}" aria-label="مشاركة العرض">↗ مشاركة</button>`;
    return base.replace('</div></article>', `${countdown}<div class="offer-card-actions">${favorite}${share}</div></div></article>`);
  }

  function renderCustomer() {
    for(const store of stores){const km=distanceKm(currentPosition,{lat:store.latitude,lng:store.longitude});store.km=km??Infinity;}
    const activeBanners=(ui.getBanners?.()||[]).filter(banner=>banner.active&&(!banner.startsAt||new Date(banner.startsAt)<=new Date())&&(!banner.endsAt||new Date(banner.endsAt)>new Date()));
    if(state.sort==='الأقرب'||state.sort==='الكل')stores.sort((a,b)=>a.km-b.km);
    ui.renderCustomerBase();
    app.insertAdjacentHTML('beforeend',`<button type="button" class="chat-fab" data-open-chat aria-label="الدعم والمساعدة"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 3a12 12 0 0 0-10 18.6L4 29l7.6-2A12 12 0 1 0 16 3Zm-6 12h12v2H10Zm2-5h8v2h-8Zm0 10h5v2h-5Z"/></svg></button>`);
    const greeting=app.querySelector('.welcome-row h1');
    if(greeting) greeting.innerHTML=`مرحباً، ${escapeHtml(customerProfile?.name||'بك')} <span>☀️</span>`;
    const hero=app.querySelector('.hero');
    if(hero&&!app.querySelector('.home-search')) hero.insertAdjacentHTML('beforebegin',`<form class="home-search" id="homeSearchForm" autocomplete="off"><label for="homeSearch">⌕</label><input id="homeSearch" value="${escapeHtml(state.search||'')}" placeholder="ابحث عن متجر أو منتج أو عرض..."/><button class="primary-button" type="submit">بحث</button></form><div id="homeSearchResults" class="global-search-results" hidden></div>`);
    const storeHeading=[...app.querySelectorAll('.section-head')].find(section=>section.textContent.includes('متاجر حولك')||section.textContent.includes('المتاجر المعتمدة'));
    if(storeHeading){const title=storeHeading.querySelector('h2');if(title)title.textContent='المتاجر المعتمدة';}
    app.querySelectorAll('.content-toolbar').forEach(toolbar=>toolbar.remove());
    app.querySelector('.filter-row')?.remove();
    app.querySelector('.categories')?.setAttribute('id','customerCategories');
    if(state.search){const query=state.search.toLocaleLowerCase('ar');app.querySelectorAll('[data-quick-view]').forEach(card=>{const item=offers.find(offer=>String(offer.id)===String(card.dataset.quickView)),store=item&&getStore(item.storeId);card.hidden=!item||![item.title,item.description,store?.name,store?.area].some(value=>String(value||'').toLocaleLowerCase('ar').includes(query));});}
    if(state.sort==='المفضلة'){
      const toolbar=app.querySelector('.content-toolbar');
      if(toolbar&&!app.querySelector('.favorite-switch')) toolbar.insertAdjacentHTML('beforebegin',`<div class="favorite-switch" role="tablist"><button type="button" data-favorite-type="offers" class="${favoriteView==='offers'?'active':''}">العروض المفضلة</button><button type="button" data-favorite-type="stores" class="${favoriteView==='stores'?'active':''}">المتاجر المفضلة</button></div>`);
      app.querySelector('.welcome-row')?.setAttribute('hidden','');app.querySelector('.home-search')?.setAttribute('hidden','');app.querySelector('.hero')?.setAttribute('hidden','');toolbar?.setAttribute('hidden','');
      app.querySelectorAll('.offer-grid').forEach(grid=>{grid.hidden=favoriteView!=='offers';if(favoriteView==='offers')grid.innerHTML=offers.filter(o=>offerFavorites.has(String(o.id))&&o.active&&o.qty>0&&!expired(o)&&approved(getStore(o.storeId))).map(offerCard).join('')||'<div class="empty-state">لا توجد عروض محفوظة في المفضلة بعد.</div>';});
      const storeGrid=toolbar?.nextElementSibling;if(storeGrid?.classList.contains('stores-grid'))storeGrid.hidden=favoriteView!=='stores';
      toolbar?.querySelector('.tabs')?.setAttribute('hidden','');
      const newStores=app.querySelector('.new-stores-panel');if(newStores)newStores.hidden=true;
      app.querySelectorAll('.section-head').forEach(section=>{if(section.textContent.includes('متاجر حولك')||section.textContent.includes('المتاجر المعتمدة')||section.textContent.includes('متاجر موثقة'))section.hidden=favoriteView!=='stores';if(section.textContent.includes('عروض ما تنفوت'))section.hidden=favoriteView!=='offers';});
    }
    if(state.showAllOffers && state.sort!=='المفضلة'){
      app.querySelector('.welcome-row')?.setAttribute('hidden','');
      app.querySelector('.home-search')?.setAttribute('hidden','');
      app.querySelector('.today-strip')?.setAttribute('hidden','');
      app.querySelector('.categories')?.setAttribute('hidden','');
      app.querySelector('.category-heading')?.setAttribute('hidden','');
      app.querySelector('.hero')?.setAttribute('hidden','');
      app.querySelector('.customer-tabs')?.setAttribute('hidden','');
      app.querySelectorAll('.stores-grid,.store-list,.new-stores-panel').forEach(item=>item.setAttribute('hidden',''));
      app.querySelectorAll('.section-head').forEach(section=>{if(!section.textContent.includes('عروض ما تنفوت'))section.setAttribute('hidden','');});
      const offerHeading=[...app.querySelectorAll('.section-head')].find(section=>section.textContent.includes('عروض ما تنفوت'));
      if(offerHeading){offerHeading.removeAttribute('hidden');offerHeading.querySelector('h2')?.replaceChildren(document.createTextNode('كل العروض'));}
    }
    const profileName=document.querySelector('.profile-mini strong');if(profileName&&customerProfile?.name)profileName.textContent=customerProfile.name;
    const profileRole=document.querySelector('.profile-mini small');if(profileRole&&customerProfile?.age)profileRole.textContent=`زبون · ${new Intl.NumberFormat('en-US').format(customerProfile.age)} سنة`;
    app.querySelector('.hero')?.setAttribute('aria-roledescription','carousel');
    if(hero)hero.hidden=false;
    if (promoIndex < 0) rotatePromo(false);
    if (remoteReady) {
      const oldLabel = app.querySelector('.welcome-row p');
      if (oldLabel) oldLabel.textContent = 'العروض والمتاجر المعتمدة القريبة منك.';
    }
    if(requestedOfferId&&!requestedOfferHandled){requestedOfferHandled=true;const target=offers.find(offer=>String(offer.id)===String(requestedOfferId));if(target)setTimeout(()=>renderQuickView(target),0);else showToast('لم نعد نعثر على هذا العرض؛ ربما انتهت صلاحيته.');}
  }

  function renderMerchant() {
    ui.renderMerchantBase();
    const merchantPanel=app.querySelector('.data-table')?.closest('.panel');
    if(merchantPanel){const heading=merchantPanel.querySelector('.panel-heading');heading?.insertAdjacentHTML('afterend','<div class="merchant-offer-tools"><input id="merchantOfferSearch" placeholder="ابحث في منتجاتك..."/><div class="merchant-filters"><button class="active" data-merchant-filter="all">الكل</button><button data-merchant-filter="active">النشطة</button><button data-merchant-filter="ended">المنتهية</button><button data-merchant-filter="soldout">النافدة</button><button data-merchant-filter="paused">المتوقفة</button></div></div>');const table=merchantPanel.querySelector('.data-table');if(table){table.classList.add('merchant-offer-table');table.querySelectorAll('tbody tr').forEach(row=>{const id=row.querySelector('[data-edit]')?.dataset.edit;row.dataset.offerId=id||'';row.dataset.search=row.textContent.toLocaleLowerCase('ar');});}}
    const store = getStore(auth.storeId || state.merchantStoreId);
    const stats=app.querySelectorAll('.stat-card .stat-value');
    if(store&&stats.length){const mine=offers.filter(item=>String(item.storeId)===String(store.id));const views=Number(localStorage.getItem(`oroud-store-views:${store.id}`)||0);const saved=mine.reduce((sum,item)=>sum+Number(offerFavorites.has(String(item.id))),0);stats[1].textContent=String(mine.filter(item=>item.active&&item.qty>0&&!expired(item)).length);stats[2].textContent=new Intl.NumberFormat('en-US').format(views);stats[3].textContent=new Intl.NumberFormat('en-US').format(saved);}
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
    const categories=['طعام / مضغوط','ملابس / تيشيرت / فوطة','سوبرماركت / جبن','إلكترونيات','عطور','أخرى'];
    const offerOptions=`<option value="">فتح المتجر المرتبط</option>${offers.filter(offer=>String(offer.storeId)===String(storeId)).map(offer=>`<option value="${escapeHtml(String(offer.id))}" ${String(offer.id)===String(banner.offerId)?'selected':''}>${escapeHtml(offer.title)}</option>`).join('')}`;
    return `<div class="form-grid"><div class="field full"><label>اسم المنتج / عنوان الشريحة</label><input name="bannerTitle" required maxlength="70" value="${escapeHtml(banner.title || '')}" placeholder="جبن بلدي طازج"/></div><div class="field"><label>المتجر المرتبط</label><select name="bannerStore" required>${storeOptions}</select></div><div class="field"><label>العرض المرتبط (اختياري)</label><select name="bannerOffer">${offerOptions}</select></div><div class="field"><label>الفئة</label><select name="bannerCategory">${categories.map(item=>`<option ${item===(banner.category||'')?'selected':''}>${item}</option>`).join('')}</select></div><div class="field"><label>السعر السابق (ريال)</label><input name="bannerOldPrice" type="number" min="1" step="1" inputmode="numeric" required value="${banner.oldPrice||''}"/></div><div class="field"><label>السعر الجديد (ريال)</label><input name="bannerNewPrice" type="number" min="0" step="1" inputmode="numeric" required value="${banner.newPrice||''}"/></div><div class="field full"><label>نسبة الخصم المحسوبة</label><output class="discount-preview" data-banner-discount>${banner.oldPrice&&banner.newPrice?`${new Intl.NumberFormat('en-US').format(Math.round((1-banner.newPrice/banner.oldPrice)*100))}%`:`${Number(banner.discount||0)}%`}</output><input name="bannerDiscount" type="hidden" value="${Number(banner.discount||0)}"/></div><div class="field"><label>نمط العرض</label><select name="bannerDisplayMode"><option value="image_only" ${banner.displayMode==='image_only'?'selected':''}>صورة فقط</option><option value="image_price" ${banner.displayMode==='image_price'?'selected':''}>صورة مع السعر</option></select></div><div class="field"><label>الموضع</label><select name="bannerPlacement"><option value="large" ${banner.placement!=='strip'?'selected':''}>بانر كبير</option><option value="strip" ${banner.placement==='strip'?'selected':''}>شريط صغير</option></select></div><div class="field"><label>يظهر من</label><input name="bannerStartsAt" type="datetime-local" value="${localInputDate(banner.startsAt)}"/></div><div class="field"><label>يظهر حتى</label><input name="bannerEndsAt" type="datetime-local" value="${localInputDate(banner.endsAt)}"/></div><div class="field"><label><input name="bannerShowPrice" type="checkbox" ${banner.showPrice?'checked':''}/> إظهار السعر</label></div><div class="field"><label><input name="bannerShowDiscount" type="checkbox" ${banner.showDiscount!==false?'checked':''}/> إظهار الخصم</label></div><div class="field"><label>موضع السعر</label><select name="bannerPricePosition"><option value="bottom_start">أسفل البداية</option><option value="bottom_end">أسفل النهاية</option><option value="center">الوسط</option></select></div><div class="field"><label>موضع الخصم</label><select name="bannerDiscountPosition"><option value="top_end">أعلى النهاية</option><option value="top_start">أعلى البداية</option></select></div><div class="field"><label>لون النص</label><input name="bannerTextColor" type="color" value="${escapeHtml(banner.textColor||'#ffffff')}"/></div><div class="field full"><label>وصف الشريحة</label><textarea name="bannerDescription" maxlength="110" placeholder="وصف قصير جذاب للعرض">${escapeHtml(banner.description || '')}</textarea></div><div class="field full"><label>صورة المنتج (اختياري)</label><div class="photo-actions"><button type="button" class="outline-button" data-image-source="banner-gallery">اختيار من الاستوديو</button><button type="button" class="outline-button" data-image-source="banner-camera">التقاط صورة</button></div><input name="bannerImage" type="file" accept="image/*" hidden/><input name="bannerImageUrl" type="hidden" value="${escapeHtml(banner.imageUrl||'')}"/><img data-banner-preview class="banner-image-preview" src="${escapeHtml(banner.imageUrl||'')}" alt="معاينة الشريحة" ${banner.imageUrl?'':'hidden'}/></div><div class="field full"><label>أيقونة بديلة</label><select name="bannerEmoji">${['🛍️','🛒','👗','📱','🍔','✨','🎉','🏷️','🧀'].map(icon=>`<option ${icon===(banner.emoji||'🛍️')?'selected':''}>${icon}</option>`).join('')}</select></div></div>`;
  }

  function persistBanners() {
    ui.setBanners([...ui.getBanners()]);
    ui.render();
  }

  async function saveBanner(form, existing) {
    const field = name => form.querySelector(`[name="${name}"]`);
    const title = field('bannerTitle').value.trim();
    const store = getStore(field('bannerStore').value);
    const oldPrice=Number(field('bannerOldPrice').value||0),newPrice=Number(field('bannerNewPrice').value||0);
    const file=field('bannerImage').files?.[0]; if(file&&file.size>8*1024*1024){showToast('حجم الصورة يجب ألا يتجاوز 8 ميغابايت.');return false;}
    const discount=oldPrice>0&&newPrice>=0&&newPrice<oldPrice?Math.round((1-newPrice/oldPrice)*100):Number(field('bannerDiscount').value||0);
    if (!realAuth || auth.role !== 'admin') throw new Error('إدارة البانرات تتطلب دخول المدير واتصال Supabase.');
    if (!title || !store || !Number.isInteger(discount) || discount < 0 || discount > 100 || ((oldPrice||newPrice)&&(!oldPrice||newPrice>=oldPrice))) { showToast('أكمل المنتج والمتجر، واجعل السعر الجديد أقل من السابق.'); return false; }
    const banner = existing || { id:`banner-${Date.now()}`, active:true, order:ui.getBanners().length };
    let imageUrl=field('bannerImageUrl').value;
    if(file){imageUrl=await uploadCompressedMedia(file,auth.storeId||state.merchantStoreId,'banners');}
    Object.assign(banner,{ title, target:store.name, storeName:store.name, storeId:store.id, offerId:field('bannerOffer').value||'', category:field('bannerCategory').value, emoji:field('bannerEmoji').value, description:field('bannerDescription').value.trim(), oldPrice:oldPrice||null,newPrice:newPrice||null,imageUrl,discount,displayMode:field('bannerDisplayMode').value,placement:field('bannerPlacement').value,startsAt:field('bannerStartsAt').value?new Date(field('bannerStartsAt').value).toISOString():null,endsAt:field('bannerEndsAt').value?new Date(field('bannerEndsAt').value).toISOString():null,showPrice:field('bannerShowPrice').checked,showDiscount:field('bannerShowDiscount').checked,pricePosition:field('bannerPricePosition').value,discountPosition:field('bannerDiscountPosition').value,textColor:field('bannerTextColor').value });
    const {data,error}=await saveBannerRecord(banner); if(error)throw error;
    if(data){banner.dbId=data.id;banner.id=data.id;}
    if (!existing) ui.setBanners([...ui.getBanners(), banner]); else persistBanners();
    if (!existing) ui.render();
    showToast(existing ? 'تم تحديث البانر.' : 'تمت إضافة البانر إلى الشريط المتحرك.');
    return true;
  }

  function renderAdminBanners() {
    app.querySelector('#addBanner')?.closest('.panel')?.remove();
    const banners = ui.getBanners();
    const panel = `<section class="panel promo-admin-panel"><div class="panel-heading"><div><h2>إدارة البانرات الترويجية المتحركة</h2><p>أنشئ بانرات نصية تظهر تلقائياً أعلى الصفحة الرئيسية.</p></div><button type="button" class="primary-button" id="addPromoBanner">＋ إضافة بانر</button></div><div class="promo-banner-list">${banners.map((banner,index)=>`<article class="promo-banner-row"><div class="promo-banner-copy"><strong>${escapeHtml(banner.title)}</strong><span>${escapeHtml(banner.target || banner.storeName || 'بدون متجر')} · ${escapeHtml(banner.description || '—')}</span></div><b class="promo-banner-discount">${banner.discount ? `${Number(banner.discount)}%` : '—'}</b><label class="promo-banner-toggle"><input type="checkbox" data-toggle-banner="${index}" ${banner.active ? 'checked' : ''}/> نشط</label><div class="promo-banner-actions"><button type="button" class="mini-action" data-edit-banner="${index}">تعديل</button><button type="button" class="mini-action reject-button" data-delete-banner="${index}">حذف</button></div></article>`).join('') || '<div class="empty-state">لا توجد بانرات. أضف أول بانر ليظهر في الصفحة الرئيسية.</div>'}</div></section>`;
    app.insertAdjacentHTML('beforeend',panel);
    app.querySelectorAll('.promo-banner-row').forEach((row,index)=>{const banner=banners[index],copy=row.querySelector('.promo-banner-copy');if(!banner||!copy)return;const price=banner.newPrice?` · ${new Intl.NumberFormat('en-US').format(banner.newPrice)} ريال بدلاً من ${new Intl.NumberFormat('en-US').format(banner.oldPrice||0)} ريال`:'';copy.innerHTML=`<strong>${escapeHtml(banner.emoji||'🛍️')} ${escapeHtml(banner.title)}</strong><span>${escapeHtml(banner.category||'')} · ${escapeHtml(banner.target||banner.storeName||'بدون متجر')} · ${escapeHtml(banner.description||'—')}${price}</span>`;});
  }

  function renderAdmin() {
    ui.renderAdminBase();
    renderAdminBanners();
    const pending = realAuth ? pendingApplications : pendingMock();
     const panel = `<section class="panel approval-panel"><div class="panel-heading"><div><h2>طلبات المتاجر بانتظار الموافقة</h2><p>مراجعة الطلبات قبل إظهار المتجر وعروضه للزبائن.</p></div><span class="category-badge">🔔 ${pending.length} قيد المراجعة</span></div>${pending.length ? pending.map(s=>`<article class="application-row"><div class="application-info"><strong>${escapeHtml(s.name)}</strong><small>${escapeHtml(s.category||'')} · ${escapeHtml(s.area||'')}</small><small>صاحب المتجر: ${escapeHtml(s.ownerName||'غير محدد')} · ${escapeHtml(s.email||'')} · ${escapeHtml(s.phone||'')}</small></div><div class="application-actions"><button class="primary-button" data-review-store="${escapeHtml(String(s.id))}" data-decision="approved">موافق / اعتماد المتجر</button><button class="mini-action reject-button" data-review-store="${escapeHtml(String(s.id))}" data-decision="rejected">رفض</button></div></article>`).join('') : '<div class="empty-state">لا توجد طلبات جديدة. ستظهر الطلبات هنا بعد تأكيد البريد.</div>'}</section>`;
    app.insertAdjacentHTML('afterbegin', panel);
    const suspended=stores.filter(store=>store.approvalStatus==='suspended');
    if(suspended.length) app.insertAdjacentHTML('afterbegin',`<section class="panel approval-panel"><div class="panel-heading"><div><h2>المتاجر الموقوفة</h2><p>يمكن إعادة تفعيل المتجر بعد المراجعة.</p></div></div>${suspended.map(store=>`<article class="application-row"><div class="application-info"><strong>${escapeHtml(store.name)}</strong><small>${escapeHtml(store.area)}</small></div><button class="primary-button" data-review-store="${escapeHtml(String(store.id))}" data-decision="approved">إعادة التفعيل</button></article>`).join('')}</section>`);
    const activeStores=stores.filter(store=>store.approvalStatus==='approved'&&store.isActive!==false);
    if(activeStores.length) app.insertAdjacentHTML('beforeend',`<section class="panel approval-panel"><div class="panel-heading"><div><h2>إدارة المتاجر المعتمدة</h2><p>تاريخ التفعيل ومدة الاشتراك، وإيقاف المتجر أو التواصل معه.</p></div></div>${activeStores.map(store=>{const since=store.activatedAt?new Date(store.activatedAt):null,days=since?Math.max(0,Math.floor((Date.now()-since.getTime())/86400000)):0;return `<article class="application-row"><div class="application-info"><strong>${escapeHtml(store.name)}</strong><small>${escapeHtml(store.area)}</small><small>تاريخ التفعيل: ${since?since.toISOString().slice(0,10):'غير مسجل'} · ${days} يوم</small></div><div class="application-actions"><button class="mini-action" data-store-notice="${escapeHtml(String(store.id))}">إرسال إشعار للمتجر</button><button class="mini-action reject-button" data-review-store="${escapeHtml(String(store.id))}" data-decision="suspended">إيقاف المتجر</button></div></article>`;}).join('')}</section>`);
    app.querySelectorAll('button[data-edit-store]').forEach(editButton=>{const row=editButton.closest('tr'),store=getStore(editButton.dataset.editStore),cell=row?.lastElementChild;if(!store||!cell)return;const decision=store.approvalStatus==='suspended'?'approved':'suspended';cell.innerHTML=`<div class="admin-store-actions"><button class="mini-action" data-admin-store-action="edit" data-store-id="${escapeHtml(String(store.id))}">تعديل</button><button class="mini-action" data-review-store="${escapeHtml(String(store.id))}" data-decision="${decision}">${decision==='approved'?'إعادة التفعيل':'إيقاف مؤقت'}</button><button class="mini-action reject-button" data-admin-store-action="delete" data-store-id="${escapeHtml(String(store.id))}">حذف</button></div>`;});
    app.querySelectorAll('.application-row').forEach(row=>{const review=row.querySelector('[data-review-store]'),actions=row.querySelector('.application-actions');if(review&&actions&&!actions.querySelector('[data-admin-store-action="delete"]'))actions.insertAdjacentHTML('beforeend',`<button class="mini-action" data-admin-store-action="edit" data-store-id="${escapeHtml(review.dataset.reviewStore)}">تعديل الطلب</button><button class="mini-action reject-button" data-admin-store-action="delete" data-store-id="${escapeHtml(review.dataset.reviewStore)}">حذف الطلب</button>`);});
    const noticeStores=stores.filter(store=>store.approvalStatus!=='pending_review'&&store.approvalStatus!=='rejected');
    app.insertAdjacentHTML('beforeend',`<section class="panel admin-messages-panel"><div class="panel-heading"><div><h2>الإشعارات والدعم</h2><p>اختر الزبائن أو متاجر بعينها؛ يمكن تحديد عدة متاجر لإشعار الفواتير.</p></div></div><form id="adminNoticeForm" class="form-grid"><div class="field full"><label>جهة الإرسال</label><select name="audience"><option value="customer">الجمهور (الزبائن فقط)</option><option value="merchant">المتاجر</option></select></div><div class="field full" id="noticeStoresField" hidden><label>المتاجر المستهدفة</label><div class="notice-store-picker"><label class="notice-store-option notice-store-all"><input type="checkbox" id="selectAllNoticeStores"/> تحديد كل المتاجر</label>${noticeStores.map(store=>`<label class="notice-store-option"><input type="checkbox" name="storeIds" value="${escapeHtml(String(store.id))}"/> ${escapeHtml(store.name)} <small>${escapeHtml(store.area||'')}</small></label>`).join('')||'<small>لا توجد متاجر متاحة للإشعار.</small>'}</div></div><div class="field full"><label>عنوان الإشعار</label><input name="title" required maxlength="80" placeholder="تذكير تسديد الاشتراك"/></div><div class="field full"><label>الرسالة</label><textarea name="message" required maxlength="500" placeholder="اكتب رسالة واضحة ومختصرة"></textarea></div><button class="primary-button wide-button" type="submit">إرسال الإشعار</button></form></section>`);
  }

  function editAdminStore(store){
    openModal('تعديل بيانات المتجر',
      `<div class="form-grid"><div class="field"><label>اسم المتجر</label><input name="storeName" value="${escapeHtml(store.name)}" required/></div><div class="field"><label>الفئة</label><input name="storeCategory" value="${escapeHtml(store.category)}" required/></div><div class="field full"><label>العنوان / الحي</label><input name="storeArea" value="${escapeHtml(store.area)}" required/></div><div class="field full"><label>رقم التواصل</label><input name="storePhone" value="${escapeHtml(store.phone||'')}"/></div><div class="field full"><label>الوصف</label><textarea name="storeDescription">${escapeHtml(store.description||'')}</textarea></div><div class="field full"><label>صورة خلفية / غلاف المتجر</label><input name="coverImage" type="file" accept="image/*"/><img data-cover-preview class="store-cover-preview" src="${escapeHtml(store.coverImage||'')}" alt="معاينة غلاف المتجر" ${store.coverImage?'':'hidden'}/></div></div>`,async()=>{
        const root=document.querySelector('#modalRoot .modal-content');
        const changes={name:root.querySelector('[name="storeName"]').value.trim(),category:root.querySelector('[name="storeCategory"]').value.trim(),area:root.querySelector('[name="storeArea"]').value.trim(),phone:root.querySelector('[name="storePhone"]').value.trim(),description:root.querySelector('[name="storeDescription"]').value.trim()};
        if(!changes.name||!changes.category||!changes.area){showToast('أكمل اسم المتجر وفئته وعنوانه.');return false;}
        const file=root.querySelector('[name="coverImage"]')?.files?.[0];
        changes.coverImage=await resolveStoreCover(file,store.dbId||store.id,store.coverImage||'');
        if(realAuth){const {error}=await updateAdminStore(store.dbId||store.id,changes);if(error)throw error;}
        Object.assign(store,changes);ui.render();showToast('تم تحديث بيانات المتجر وغلافه.');return true;
      });
  }

  async function deleteAdminStore(storeId){const store=getStore(storeId)||pendingApplications.find(item=>String(item.id)===String(storeId));if(!store)return;if(!window.confirm(`حذف متجر «${store.name}» وجميع عروضه نهائياً؟`))return;if(realAuth){const {error}=await deleteStoreRecord(store.dbId||store.id);if(error)throw error;}replaceStores(stores.filter(item=>String(item.id)!==String(storeId)));replaceOffers(offers.filter(offer=>String(offer.storeId)!==String(storeId)));pendingApplications=pendingApplications.filter(item=>String(item.id)!==String(storeId));ui.render();showToast(`تم حذف متجر ${store.name} وعروضه.`);}

  async function deleteOffer(id){const offer=offers.find(item=>String(item.id)===String(id));if(!offer)return;if(!window.confirm(`حذف عرض «${offer.title}» نهائياً؟`))return;if(realAuth){const {error}=await deleteOfferRecord(offer.dbId||offer.id);if(error)throw error;}replaceOffers(offers.filter(item=>String(item.id)!==String(id)));syncStoreOfferCount(offer.storeId);ui.render();showToast('تم حذف العرض.');}

  function offerForm(offer = {}) {
    offer = offer || {};
    offer = offer || {};
    const offerCategories=['طعام','مضغوط','ملابس','تيشيرت','فوطة','سوبرماركت','جبن','إلكترونيات','عطور','أخرى'];
    const category=offer.category||'سوبرماركت';
    return `<div class="form-grid"><div class="field full"><label>اسم المنتج</label><input name="title" required maxlength="100" value="${escapeHtml(offer.title||'')}" placeholder="مثال: جبن بلدي طازج"/></div><div class="field full"><label>الوصف</label><textarea name="description" maxlength="400" placeholder="تفاصيل المنتج والعرض">${escapeHtml(offer.description||'')}</textarea></div><div class="field"><label>التصنيف</label><select name="category" id="offerCategory">${offerCategories.map(item=>`<option ${item===category?'selected':''}>${item}</option>`).join('')}</select></div><div class="field"><label>رمز العرض</label><select name="emoji">${['🏷️','🧀','🍗','👕','🛒','📱','👗','🥫','🎁'].map(icon=>`<option ${icon===(offer.emoji||'🏷️')?'selected':''}>${icon}</option>`).join('')}</select></div><div class="field"><label>السعر السابق (ريال)</label><input name="old" type="number" min="1" step="1" inputmode="numeric" required value="${offer.old??''}" placeholder="1500"/></div><div class="field"><label>السعر الجديد (ريال)</label><input name="price" type="number" min="0" step="1" inputmode="numeric" required value="${offer.price??''}" placeholder="1000"/></div><div class="field full"><label>نسبة الخصم المحسوبة</label><output class="discount-preview" data-discount-preview>${offer.old&&offer.price?`${new Intl.NumberFormat('en-US').format(Math.round((1-offer.price/offer.old)*100))}%`:'—'}</output></div><div class="field"><label>الكمية المتوفرة</label><input name="qty" type="number" min="0" step="1" inputmode="numeric" required value="${offer.qty??''}" placeholder="20"/></div><div class="field"><label>مدة العرض (ساعات)</label><input name="durationHours" type="number" min="1" max="720" value="${offer.durationHours??24}"/><small class="field-hint">يمكنك تحديد تاريخ ووقت بديل أدناه.</small></div><div class="field full"><label>ينتهي في (اختياري)</label><input name="expires_at" type="datetime-local" min="${localInputDate(new Date().toISOString())}" value="${localInputDate(offer.expiresAt)}"/></div><div class="field full"><label>صورة المنتج</label><div class="photo-actions"><button type="button" class="outline-button" data-image-source="gallery">اختيار من الاستوديو</button></div><input name="image" type="file" accept="image/*" hidden/><input name="imageUrl" type="hidden" value="${escapeHtml(offer.imageUrl||'')}"/><img data-image-preview class="offer-image-preview" src="${escapeHtml(offer.imageUrl||'')}" alt="معاينة صورة المنتج" ${offer.imageUrl?'':'hidden'}/></div></div>`;
  }

  function fileAsDataUrl(file) { return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(new Error('تعذرت قراءة صورة المنتج.'));reader.readAsDataURL(file);}); }
  async function compressImageFile(file){
    if(!file?.type?.startsWith('image/')||typeof createImageBitmap!=='function')throw new Error('اختر ملف صورة صالحاً.');
    let bitmap;
    try{bitmap=await createImageBitmap(file);}catch{throw new Error('تعذّر قراءة الصورة. اختر صورة JPEG أو PNG أو WebP.');}
    let quality=0.82,maxSide=1200,blob=null,canvas=null;
    for(let attempt=0;attempt<6;attempt++){
      const scale=Math.min(1,maxSide/Math.max(bitmap.width,bitmap.height));
      canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
      const context=canvas.getContext('2d',{alpha:false});if(!context){bitmap.close();throw new Error('تعذّر ضغط الصورة.');}
      context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(bitmap,0,0,canvas.width,canvas.height);
      blob=await new Promise((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error('تعذّر ضغط الصورة.')),'image/jpeg',quality));
      if(blob.size<=80*1024)break;
      quality=Math.max(0.45,quality-0.1);maxSide=Math.max(480,Math.round(maxSide*0.8));
    }
    bitmap.close();
    if(blob.size>80*1024)throw new Error('تعذّر ضغط الصورة إلى أقل من 80KB؛ اختر صورة أصغر.');
    const compressed=new File([blob],`${(file.name||'image').replace(/\.[^.]+$/,'').replace(/[^a-zA-Z0-9_-]/g,'')||'image'}.jpg`,{type:'image/jpeg',lastModified:Date.now()});
    return {file:compressed,dataUrl:await fileAsDataUrl(compressed)};
  }
  async function uploadCompressedMedia(file,storeId,folder='offers'){
    if(!realAuth)throw new Error('رفع الصور يتطلب اتصال Supabase.');
    const compressed=await compressImageFile(file);
    const scope=storeId||`admin-${auth.user?.id||'portal'}`;
    const path=`stores/${scope}/${folder}/${crypto.randomUUID()}.jpg`;
    const {data,error}=await uploadMedia(compressed.file,path);
    if(error)throw new Error(`تعذّر رفع الصورة إلى orood-media: ${error.message}`);
    return data.publicUrl;
  }
  async function resolveStoreCover(file,storeId,current=''){
    if(!file)return current||'';
    if(!realAuth||!storeId)throw new Error('حفظ غلاف المتجر يتطلب اتصال Supabase وإنشاء المتجر أولاً.');
    return uploadCompressedMedia(file,storeId,'cover');
  }

  function renderAccountMenu() {
    const themeControl = auth.role === 'admin' ? '' : `<section class="theme-setting"><div><strong>مظهر التطبيق</strong><small>يتوفر اختيارك للزبون والتاجر</small></div><div class="theme-toggle" role="group" aria-label="مظهر التطبيق"><button type="button" data-theme-choice="light">فاتح</button><button type="button" data-theme-choice="dark">داكن</button></div></section>`;
    let content;
    if (auth.role === 'merchant') content = `${themeControl}<p class="table-muted">${escapeHtml(auth.profile?.name || 'حساب التاجر')}</p><button type="button" class="outline-button wide-button" id="setupMerchantPin">🔒 قفل لوحة المتجر برمز PIN</button><button class="role-card" data-view="merchant"><span class="role-icon">▤</span><span><strong>لوحة المتجر</strong><small>المنتجات والعروض</small></span></button><button class="role-card" data-view="customer"><span class="role-icon">⌕</span><span><strong>وضع الزبون</strong><small>العودة لتصفح العروض</small></span></button><button class="outline-button wide-button" data-action="logout">تسجيل الخروج</button>`;
    else if (auth.role === 'admin') content = `<p class="table-muted">مدير النظام</p><button class="outline-button wide-button" data-action="logout">تسجيل الخروج</button>`;
    else content = `${themeControl}<p class="table-muted">تصفح العروض متاح للجميع.</p><button class="role-card" data-view="merchant-entry"><span class="role-icon">▤</span><span><strong>بوابة التجار</strong><small>تسجيل دخول أو إنشاء ملف متجر</small></span></button>${persistedUserRole==='customer'?'<button type="button" class="outline-button wide-button" data-action="logout">تسجيل الخروج</button>':''}`;
    const supportUrl=supportWaUrl();content+=`<section class="support-card"><strong>خدمة العملاء والدعم الفني</strong><a class="primary-button wide-button" href="${supportUrl}?text=${encodeURIComponent('مرحباً، أريد الاستفسار من تطبيق عروض')}" target="_blank" rel="noopener">تواصل مع خدمة العملاء عبر واتساب</a><button type="button" class="outline-button wide-button" data-open-chat>المساعد الذكي</button><button type="button" class="outline-button wide-button" data-open-notifications>الإشعارات</button>${auth.role==='customer'||!auth.role?'<button type="button" class="outline-button wide-button" data-open-location>تغيير المنطقة والحي</button>':''}</section>`;
    openModal('حسابي', `<div class="account-options">${content}</div>`, () => true);
    applyTheme(document.documentElement.dataset.theme || 'light', false);
  }
  function notificationAudienceVisible(item){const view=state.view,role=auth.role||'customer',storeId=String(auth.storeId||state.merchantStoreId||'');if(item.audience==='all')return true;if(view==='merchant'||role==='merchant')return item.audience==='merchant'&&(!item.storeId||String(item.storeId)===storeId);return item.audience==='customer';}
  function visibleNotices(){return inbox.filter(notificationAudienceVisible);}
  function showNoticeAlert(item){showToast(`${item.title}: ${item.message}`);try{const Audio=window.AudioContext||window.webkitAudioContext;if(Audio){const context=new Audio(),osc=context.createOscillator(),gain=context.createGain();osc.frequency.value=880;gain.gain.value=.045;osc.connect(gain);gain.connect(context.destination);osc.start();osc.stop(context.currentTime+.12);osc.onended=()=>context.close();}}catch{}}
  async function publishNotice(audience,title,message,storeId=''){if(!realAuth||auth.demo||!auth.user)throw new Error('تعذّر إرسال الإشعار دون اتصال Supabase وجلسة صالحة.');const client=await createSupabaseClient();const {data,error}=await client.from('notifications').insert({id:`notification_${crypto.randomUUID().replaceAll('-','')}`,audience,target_type:audience==='all'?'all':audience,store_id:storeId||null,title,body:message}).select('id,created_at').single();if(error)throw error;const local=notify(audience,title,message,storeId,data.id);local.createdAt=data.created_at;inbox.unshift(local);showNoticeAlert(local);}
  async function openNotifications(){if(auth.role==='admin'){openModal('طلبات المتاجر الجديدة',pendingApplications.map(s=>'<article class="application-row"><strong>'+escapeHtml(s.name)+'</strong><small>'+escapeHtml(s.email||'')+' · '+escapeHtml(s.area||'')+'</small></article>').join('')||'<div class="empty-state">لا توجد طلبات معلقة.</div>',()=>true);document.querySelector('#modalRoot .modal-actions')?.setAttribute('hidden','');return;}let items=[];if(realAuth){const client=await createSupabaseClient(),{data,error}=await client.from('notifications').select('*').order('created_at',{ascending:false}).limit(100);if(error)throw error;const role=auth.role||'customer',storeId=String(auth.storeId||'');items=(data||[]).filter(row=>row.audience==='all'||(role==='customer'&&row.audience==='customer')||(role==='merchant'&&row.audience==='merchant'&&String(row.store_id||'')===storeId)).map(row=>({id:row.id,audience:row.audience,storeId:row.store_id||'',title:row.title,message:row.body||row.message||'',createdAt:row.created_at,read:false}));try{const {data:reads,error:readError}=await client.from('notification_reads').select('notification_id').eq('user_id',auth.user.id);if(readError)throw readError;const readSet=new Set((reads||[]).map(r=>String(r.notification_id)));items.forEach(item=>item.read=readSet.has(String(item.id)));}catch(error){console.warn('Could not load notification read state:',error);}}else{items=inbox.filter(notificationAudienceVisible).map(item=>({...item}));}openModal('الإشعارات',items.length?items.map(item=>'<article class="notice-row '+(item.read?'read':'unread')+'"><strong>'+escapeHtml(item.title)+'</strong><p>'+escapeHtml(item.message)+'</p><small>'+new Date(item.createdAt).toLocaleString('ar-YE')+'</small></article>').join(''):'<div class="empty-state">لا توجد إشعارات جديدة.</div>',()=>true);document.querySelector('#modalRoot .modal-actions')?.setAttribute('hidden','');if(realAuth&&auth.user){for(const item of items.filter(x=>!x.read)){const result=await markNotificationRead(item.id);if(result?.error)console.warn('Could not mark notification read:',result.error);}items.forEach(item=>item.read=true);}}

  function chatMatches(raw){const q=raw.trim().toLocaleLowerCase('ar');return offers.filter(o=>o.active&&o.qty>0&&!expired(o)&&approved(getStore(o.storeId))&&`${o.title} ${o.description} ${o.category} ${getStore(o.storeId)?.name||''} ${getStore(o.storeId)?.area||''}`.toLocaleLowerCase('ar').split(/[\s،.]+/).some(word=>word.length>1&&q.includes(word)));}
  function chatReply(raw){
    const normalizeArabic=value=>String(value||'').toLocaleLowerCase('ar').normalize('NFD').replace(/[\u064B-\u065F\u0670]/g,'').replace(/[أإآ]/g,'ا').replace(/ة/g,'ه').replace(/ى/g,'ي').replace(/ـ/g,'').trim();
    const q=normalizeArabic(raw);
    if(!q)return 'أهلاً بك! اسألني عن أسعار منتج، الخصومات، المتاجر القريبة، التسجيل أو استخدام التطبيق.';
    if(/^(مرحبا|اهلا|السلام عليكم|هلا|صباح الخير|مساء الخير|hi|hello)(\b|$)/.test(q))return 'أهلاً وسهلاً بك في عروض 🌿 كيف أقدر أساعدك؟ أبحث لك عن أرخص سعر، أكبر خصم، أو متجر قريب.';
    if(/شكرا|مشكور|يعطيك العافيه/.test(q))return 'العفو، سعيد بمساعدتك 🌟 إذا عندك اسم منتج أو فئة أبحث لك عن عروضها.';
    if(/من انت|وش هذا التطبيق|ما هو تطبيق|عن التطبيق/.test(q))return 'عروض يساعدك على اكتشاف التخفيضات والمنتجات من المتاجر المحلية، ومعرفة موقع المتجر والتواصل معه مباشرة.';
    if(/توصيل|مندوب|يوصل|التوصيل/.test(q))return 'التطبيق يعرض عروض المتاجر المحلية. التوصيل يختلف من متجر لآخر؛ افتح تفاصيل المتجر وتواصل معه عبر واتساب لتتأكد.';
    if(/مساعده|مساعدة|الدعم|مشكل|ما يشتغل|ما يفتح/.test(q))return 'أنا معك. اشرح لي ما الذي لم يعمل، أو افتح «حسابي» ثم «خدمة العملاء» للتواصل المباشر عبر واتساب.';
    if(/كيف.*(اضيف|اضافه).*(منتج|عرض)|اضافة.*(منتج|عرض)|نشر.*عرض/.test(q))return auth.role==='merchant'?'من لوحة متجرك اضغط «إضافة عرض جديد»، أكمل بيانات المنتج والصورة والسعر والكمية ثم اضغط «إضافة ونشر العرض».':'لإضافة عرض، افتح «حسابي» ثم «بوابة التجار»، وسجّل أو أنشئ ملف متجرك. سيظل طلب المتجر قيد المراجعة قبل ظهوره للزبائن.';
    if(q.includes('متجر')&&/(كيف|اصبح|اسجل|تسجيل|انشاء)/.test(q))return 'لإنشاء ملف متجر، افتح «حسابي» ثم «بوابة التجار»، وسجّل بالبريد أو Google، أكمل معلومات المتجر وحدد موقعه عبر GPS. يظهر المتجر بعد موافقة الإدارة.';
    if(/منطق|موقع|gps|المسافه|اقرب/.test(q))return currentPosition?'موقعك محدد الآن؛ أرتب المتاجر حسب المسافة الحقيقية من GPS. لتحديثه اضغط «موقعك» أعلى الصفحة.':'حدد موقعك من زر «حدد موقعك» أعلى الصفحة، وبعدها أرتب المتاجر حسب قربها الحقيقي منك.';
    if(/تواصل|واتساب|رقم المتجر/.test(q))return 'افتح بطاقة المتجر أو العرض؛ ستجد رقم التواصل وزر واتساب، كما تظهر الاتجاهات إلى موقع المتجر على الخريطة.';
    const active=offers.filter(o=>o.active&&o.qty>0&&!expired(o)&&approved(getStore(o.storeId)));
    const discountOf=o=>Number(o.discountPercent)||Math.round((1-Number(o.price)/Number(o.old))*100)||0;
    const cheapest=/ارخص|اقل سعر|سعر اقل|رخيص|الارخص/.test(q),best=/افضل عرض|اكبر خصم|اعلى تخفيض|خصم اكبر|تخفيض اكبر|اقوى خصم/.test(q),wantsOffers=/عروض|خصم|تخفيض|وش عندكم|ايش عندكم|عندكم ايش/.test(q);
    if(/قريب|قرب|حولك|بالقرب|منطقتي/.test(q)){const nearby=[...active].sort((a,b)=>Number(getStore(a.storeId)?.km??Infinity)-Number(getStore(b.storeId)?.km??Infinity));lastChatResults=nearby;return `هذه العروض الأقرب لك:<div class="chat-results">${nearby.slice(0,5).map(offerCard).join('')||'<p>لا توجد عروض متاحة حالياً. جرّب مرة أخرى لاحقاً.</p>'}</div>`;}
    let matches=[];
    if(cheapest)matches=[...active].sort((a,b)=>Number(a.price)-Number(b.price)).slice(0,3);
    else if(best)matches=[...active].sort((a,b)=>discountOf(b)-discountOf(a)).slice(0,3);
    else if(wantsOffers)matches=[...active].sort((a,b)=>discountOf(b)-discountOf(a));
    else {
      const stopWords=new Set(['عن','من','في','على','هل','ابي','ابغى','اريد','عندي','عندكم','لو','سمحت','ممكن','وش','ايش','كم','سعر','عرض','عروض','منتج','المنتج','لي','يا','هو','هي']);
      const tokens=q.split(/[\s،,.!?؟؛:]+/).filter(token=>token.length>1&&!stopWords.has(token));
      matches=active.map(offer=>{const store=getStore(offer.storeId),hay=normalizeArabic([offer.title,offer.description,offer.category,store?.name,store?.category,store?.area].join(' '));const score=tokens.reduce((sum,token)=>sum+(hay.includes(token)?(token.length>=4?2:1):0),0);return {offer,score};}).filter(item=>item.score>0).sort((a,b)=>b.score-a.score||Number(a.offer.price)-Number(b.offer.price)).map(item=>item.offer);
    }
    lastChatResults=matches;if(matches.length)return `${cheapest?'إليك أرخص 3 منتجات متوفرة':best?'إليك أعلى 3 عروض خصماً':`وجدت ${matches.length} عرضاً مناسباً`}:<div class="chat-results">${matches.slice(0,5).map(offer=>{const store=getStore(offer.storeId);return `<div class="chat-offer-result"><strong>${escapeHtml(offer.title)}</strong><small>${escapeHtml(store?.name||'متجر محلي')} · ${new Intl.NumberFormat('en-US').format(offer.price)} ريال · خصم ${new Intl.NumberFormat('en-US').format(discountOf(offer))}%</small></div>${offerCard(offer)}`;}).join('')}${matches.length>5?'<button type="button" class="outline-button" data-chat-show-all>عرض الكل</button>':''}</div>`;
    const storesFound=stores.filter(store=>approved(store)&&normalizeArabic(`${store.name} ${store.category} ${store.area}`).split(/[\s،.]+/).some(word=>word.length>1&&q.includes(word)));
    if(storesFound.length)return `قد تناسبك هذه المتاجر:<div class="chat-results">${storesFound.slice(0,5).map(st=>`<button class="global-search-result" data-store="${escapeHtml(String(st.id))}"><strong>${escapeHtml(st.name)}</strong><small>${escapeHtml(st.area)}</small></button>`).join('')}</div>`;
    if(cheapest||best||wantsOffers)return 'لا توجد عروض نشطة مطابقة الآن. تقدر تسألني عن منتج أو فئة ثانية، أو أساعدك في العثور على متجر.';
    if(/سعر|منتج|سلعه|صنف|اكل|ملابس|عطر|قهوه|جبن|خبز|الكترونيات|جوال/.test(q))return 'ما ظهر لي عرض مطابق لهذا الاسم حالياً. جرّب كلمة أقصر أو اكتب اسم الفئة، مثل: جبن، ملابس، أو إلكترونيات.';
    return 'أهلاً بك 🌿 أقدر أساعدك بأسعار المنتجات والعروض، المتاجر القريبة، التوصيل، التسجيل، أو التواصل مع خدمة العملاء. اكتب لي ما تحتاجه.';
  }
  function supportWaUrl(){return 'https://wa.me/967781858622';}
  function openChat(){const supportUrl=supportWaUrl();openModal('الدعم والمساعدة',`<div class="assistant-chat"><div class="chat-presence"><span class="chat-bot-icon">🤖</span><span><strong>الدعم والمساعدة</strong><small><i></i> متصل</small></span></div><div class="chat-tabs" role="tablist"><button type="button" class="active" data-chat-tab="assistant">تواصل مباشر مع الروبوت</button><button type="button" data-chat-tab="support">خدمة العملاء</button></div><section class="chat-tab-panel" data-chat-panel="assistant"><div class="chat-thread" id="chatThread"><p class="chat-message assistant">أهلاً بك! اسأل عن العروض والمتاجر.</p></div><form id="chatForm" class="chat-input"><input name="question" placeholder="اسأل عن منتج أو عرض..." autocomplete="off"/><button class="primary-button" type="submit">إرسال</button></form><div class="chat-suggestions" aria-label="اقتراحات سريعة"><button type="button" data-chat-prompt="عروض اليوم">عروض اليوم</button><button type="button" data-chat-prompt="العروض الأقل سعراً">العروض الأقل سعراً</button><button type="button" data-chat-prompt="كيف أضيف منتجي؟">كيف أضيف منتجي؟</button><button type="button" data-chat-prompt="كيف أصبح متجراً؟">كيف أصبح متجراً؟</button><button type="button" data-chat-prompt="العروض القريبة مني">العروض القريبة مني</button></div></section><section class="chat-tab-panel" data-chat-panel="support" hidden><div class="support-contact-card"><span class="chat-bot-icon">🤖</span><strong>فريق خدمة العملاء</strong><p>نساعدك في الاستفسارات ومشكلات الحساب والعروض.</p><a class="primary-button wide-button" href="${supportUrl}?text=${encodeURIComponent('مرحباً، أريد الاستفسار من تطبيق عروض')}" target="_blank" rel="noopener">تواصل مع خدمة العملاء عبر واتساب</a></div></section></div>`,()=>true);document.querySelector('#modalRoot .modal-actions')?.setAttribute('hidden','');document.querySelector('#modalRoot .modal')?.classList.add('chat-modal');}
  function renderMerchantLock() {
    app.innerHTML=`<section class="access-screen"><form id="merchantPinUnlockForm" class="access-card"><div class="access-icon">🔒</div><span class="welcome-kicker">حماية لوحة المتجر</span><h1>أدخل رمز القفل</h1><p>الرمز محمي على هذا الجهاز.</p><div class="field"><label>رمز PIN من 4 أرقام</label><input name="pin" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off" required/></div><p data-auth-notice hidden></p><button class="primary-button wide-button" type="submit">فتح لوحة المتجر</button><button type="button" class="outline-button wide-button" data-action="logout">تسجيل الخروج</button></form></section>`;
  }
  function renderMerchantPending(){
    const store=getStore(auth.storeId||state.merchantStoreId);
    app.innerHTML=`<section class="access-screen"><div class="access-card approval-wait-card"><div class="access-icon">✓</div><span class="welcome-kicker">تم استلام الطلب</span><h1>تم إرسال طلبك بنجاح</h1><p>جاري معالجة الطلب وفي انتظار موافقة الإدارة. ستفتح لوحة التاجر تلقائياً بعد الاعتماد.</p>${store?`<div class="approval-summary"><strong>${escapeHtml(store.name)}</strong><span>${escapeHtml(store.category)} · ${escapeHtml(store.area)}</span><small>الحالة: pending_review</small></div>`:''}<button type="button" class="outline-button wide-button" data-action="logout">تسجيل الخروج</button></div></section>`;
  }
  function renderMerchantRejected(){
    const store=getStore(auth.storeId||state.merchantStoreId);
    app.innerHTML=`<section class="access-screen"><div class="access-card approval-wait-card"><div class="access-icon">!</div><span class="welcome-kicker">تحديث الطلب</span><h1>لم تتم الموافقة على طلب المتجر</h1><p>يمكنك التواصل مع الإدارة لتحديث بيانات الطلب ثم إعادة المراجعة.</p>${store?`<div class="approval-summary"><strong>${escapeHtml(store.name)}</strong><span>${escapeHtml(store.category)} · ${escapeHtml(store.area)}</span><small>الحالة: rejected</small></div>`:''}<button type="button" class="outline-button wide-button" data-action="logout">تسجيل الخروج</button></div></section>`;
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
    if(!value){target.textContent=searchMode==='stores'?'ابحث عن متجر أو حي لعرض النتائج.':'ابحث عن منتج أو عرض لعرض النتائج.';return;}
    if(searchMode==='stores'){
      const found=stores.filter(store=>approved(store)&&`${store.name} ${store.area} ${store.category}`.toLocaleLowerCase('ar').includes(value));
      target.innerHTML=found.map(store=>`<button type="button" class="global-search-result" data-store="${escapeHtml(String(store.id))}"><strong>${escapeHtml(store.name)}</strong><small>${escapeHtml(store.category)} · ${escapeHtml(store.area)}</small></button>`).join('')||'<p class="table-muted">لا توجد متاجر مطابقة.</p>';
    }else{
      let found=offers.filter(offer=>offer.active&&offer.qty>0&&!expired(offer)&&approved(getStore(offer.storeId))&&`${offer.title} ${offer.description} ${offer.category} ${getStore(offer.storeId)?.name||''} ${getStore(offer.storeId)?.area||''}`.toLocaleLowerCase('ar').includes(value));
      const discountOf=offer=>Math.round((1-Number(offer.price)/Number(offer.old))*100)||0;
      if(state.searchSort==='price')found.sort((a,b)=>Number(a.price)-Number(b.price));
      if(state.searchSort==='discount')found.sort((a,b)=>discountOf(b)-discountOf(a));
      if(state.searchSort==='nearest')found.sort((a,b)=>(getStore(a.storeId)?.km??Infinity)-(getStore(b.storeId)?.km??Infinity));
      target.innerHTML=found.map(offerCard).join('')||'<p class="table-muted">لا توجد نتائج مطابقة حالياً.</p>';
    }
  }
  function renderHomeSearchResults(query){
    const target=app.querySelector('#homeSearchResults');if(!target)return;
    const value=String(query||'').trim().toLocaleLowerCase('ar');
    if(!value){target.hidden=true;target.innerHTML='';return;}
    const matchedStores=stores.filter(st=>approved(st)&&`${st.name} ${st.category} ${st.area}`.toLocaleLowerCase('ar').includes(value));
    const matchedOffers=offers.filter(o=>o.active&&o.qty>0&&!expired(o)&&approved(getStore(o.storeId))&&`${o.title} ${o.description||''} ${o.category||''} ${getStore(o.storeId)?.name||''}`.toLocaleLowerCase('ar').includes(value));
    const storeMatches=matchedStores.map(st=>`<button type="button" class="global-search-result" data-home-store="${escapeHtml(String(st.id))}"><strong>🏪 ${escapeHtml(st.name)}</strong><small>${escapeHtml(st.category)} · ${escapeHtml(st.area)} · متجر</small></button>`).join('');
    const offerMatches=matchedOffers.map(o=>{const st=getStore(o.storeId);return `<button type="button" class="global-search-result" data-home-store="${escapeHtml(String(o.storeId))}"><strong>🏷️ ${escapeHtml(o.title)}</strong><small>${escapeHtml(st?.name||'متجر')} · ${new Intl.NumberFormat('en-US').format(o.price)} ريال · عرض</small></button>`;}).join('');
    target.innerHTML=storeMatches+offerMatches||'<p class="table-muted">لا توجد نتائج مطابقة في المتاجر أو العروض المعتمدة.</p>';target.hidden=false;
  }

  function onInput(event) {
    if(event.target.id==='merchantOfferSearch'){const q=event.target.value.toLocaleLowerCase('ar');document.querySelectorAll('.merchant-offer-table tbody tr').forEach(row=>row.hidden=q&&!row.dataset.search.includes(q));return;}
    if(event.target.id==='homeSearch'){renderHomeSearchResults(event.target.value);return;}
    if(event.target.id==='globalSearchInput') renderGlobalSearchResults(event.target.value);
    if(event.target.id==='customerDistrictSearch') fillDistrictSelect(document.querySelector('#customerDistrict'),document.querySelector('#customerRegion')?.value||locations[0].id,event.target.value);
    if(event.target.id==='signupDistrictSearch') fillDistrictSelect(document.querySelector('#signupDistrict'),document.querySelector('#signupRegion')?.value||locations[0].id,event.target.value);
    if(['old','price'].includes(event.target.name)&&event.target.closest('#modalRoot')){const form=event.target.closest('.modal-content'),old=Number(form.querySelector('[name="old"]')?.value),price=Number(form.querySelector('[name="price"]')?.value),output=form.querySelector('[data-discount-preview]');if(output)output.textContent=old>0&&price>=0&&price<old?`${new Intl.NumberFormat('en-US').format(Math.round((1-price/old)*100))}%`:'—';}
    if(['bannerOldPrice','bannerNewPrice'].includes(event.target.name)){const form=event.target.closest('.modal-content'),old=Number(form.querySelector('[name="bannerOldPrice"]')?.value),price=Number(form.querySelector('[name="bannerNewPrice"]')?.value),output=form.querySelector('[data-banner-discount]'),hidden=form.querySelector('[name="bannerDiscount"]');if(output){const discount=old>0&&price>=0&&price<old?Math.round((1-price/old)*100):0;output.textContent=discount?`${new Intl.NumberFormat('en-US').format(discount)}%`:'—';if(hidden)hidden.value=String(discount);}}
  }

  async function saveStoreSettings(store, changes) {
    if(!realAuth||auth.demo||auth.role!=='merchant')throw new Error('إعدادات المتجر تتطلب اتصال Supabase ودخول التاجر.');
    const before={name:store.name,area:store.area,openTime:store.openTime,closeTime:store.closeTime,coverImage:store.coverImage||''};
    Object.assign(store, changes); store.hours = hoursText(store.openTime, store.closeTime);
    try { const {error}=await updateMerchantStore(store.dbId || store.id, changes); if(error)throw error; ui.render(); showToast('تم تحديث إعدادات المتجر.'); }
    catch(error){Object.assign(store,before);store.hours=hoursText(store.openTime,store.closeTime);throw error;}
  }

  function renderStoreDetails(store) {
    ensureStoreHours(store);
    const storeOffers = offers.filter(o=>String(o.storeId)===String(store.id)&&o.active&&o.qty>0&&!expired(o));
    const mapQuery = store.latitude && store.longitude ? `${store.latitude},${store.longitude}` : store.area;
    const phone = String(store.phone||'').replace(/\D/g,'').replace(/^0/,'');
    const waPhone = phone ? (phone.length===9 ? `967${phone}` : phone) : '';
    const actions = `<div class="store-contact-actions"><a class="outline-button" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}">⌖ الاتجاهات عبر الخريطة</a>${waPhone?`<a class="primary-button" target="_blank" rel="noopener" href="https://wa.me/${waPhone}?text=${encodeURIComponent(`مرحباً ${store.name}، لدي استفسار عن عروضكم.`)}">◉ تواصل واتساب</a>`:''}</div>`;
    storeDetailContext=store; storeDetailFilter='all';
    const tabs=['الكل','الأكثر شعبية',store.category,'المفضلة'];
    const cover=store.coverImage?`<img src="${escapeHtml(store.coverImage)}" alt="غلاف ${escapeHtml(store.name)}"/>`:'<span aria-hidden="true">✦ عروض قريبة منك</span>';
    const distance=Number.isFinite(Number(store.km))&&Number(store.km)>0?distanceLabel(Number(store.km)):'المسافة غير متاحة';
    const ratings=publicRatings.filter(row=>String(row.store_id)===String(store.id)&&row.is_visible);
    const avg=ratings.length?ratings.reduce((sum,row)=>sum+Number(row.rating||0),0)/ratings.length:0;
    const rating=ratings.length?`★ ${avg.toFixed(1)} · ${ratings.length} تقييم`:'لا توجد تقييمات بعد';
    const ownRating=ratings.find(row=>row.customer_id===auth.user?.id);
    selectedRating=Number(ownRating?.rating)||0;
    const ratingForm='<section class="rating-panel"><h3>تقييم المتجر</h3><p>'+rating+'</p><div class="rating-stars">'+[1,2,3,4,5].map(value=>`<button type="button" class="${value<=selectedRating?'selected':''}" data-rate="${value}">★</button>`).join('')+'</div><textarea data-rating-comment maxlength="500" placeholder="تعليق اختياري">'+escapeHtml(ownRating?.comment||'')+'</textarea><button type="button" class="primary-button" data-submit-rating="'+escapeHtml(String(store.id))+'">'+(ownRating?'تحديث تقييمي':'إرسال التقييم')+'</button><small>يتطلب تسجيل Google. تقييم واحد لكل حساب ويمكنك تحديثه.</small></section>';
    const reviewList=ratings.map(row=>'<article class="rating-review"><strong>★ '+Number(row.rating)+'/5</strong><p>'+escapeHtml(row.comment||'')+'</p></article>').join('');
    openModal(store.name, `<div class="store-detail-cover">${cover}</div><div class="store-detail-heading"><div class="store-detail-logo">${store.logo||'✦'}</div><div><h2>${escapeHtml(store.name)}</h2><p>${rating} · ${escapeHtml(distance)}</p></div></div><p class="table-muted">⌖ ${escapeHtml(store.area)}</p><p class="store-hours-detail">◷ ${escapeHtml(store.hours)}</p><p><span class="status ${isOpenNow(store)?'':'closed'}">● ${isOpenNow(store)?'مفتوح الآن':'مغلق الآن'}</span></p><button type="button" class="outline-button" data-share-store="${escapeHtml(String(store.id))}">↗ مشاركة المتجر</button>${actions}${ratingForm}${reviewList?`<div class="rating-reviews">${reviewList}</div>`:''}<div class="store-search-wrap"><input id="storeSearch" placeholder="ابحث داخل المتجر"/></div><div class="tabs store-offer-tabs">${tabs.map((tab,index)=>`<button type="button" class="tab ${index===0?'active':''}" data-store-offers-filter="${index}">${escapeHtml(tab)}</button>`).join('')}</div><h3>العروض المتاحة</h3><div class="offer-grid store-product-list">${storeOffers.map(offerCard).join('')||'<p class="table-muted">لا توجد عروض نشطة حالياً.</p>'}</div>`, () => true);
  }

  function renderQuickView(offer) {
    const store=getStore(offer.storeId); if(!offer||!store)return;
    const viewKey=`oroud-store-views:${store.id}`;localStorage.setItem(viewKey,String(Number(localStorage.getItem(viewKey)||0)+1));
    const image=offer.imageUrl?`<img class="quick-offer-image" src="${escapeHtml(offer.imageUrl)}" alt="${escapeHtml(offer.title)}"/>`:`<div class="quick-offer-image quick-offer-emoji">${escapeHtml(offer.emoji||'🏷️')}</div>`;
    const countdown=offer.expiresAt?`<p class="offer-countdown">${escapeHtml(formatRemaining(offer.expiresAt))}</p>`:'';
    const phone=String(store.phone||'').replace(/\D/g,'').replace(/^0/,'');
    const customerName=customerProfile?.name||'زبون عروض';
    const waMessage=`مرحباً ${store.name}، أنا ${customerName}، شفت عرضكم المميز في تطبيق عروض: (${offer.title} بسعر ${new Intl.NumberFormat('en-US').format(offer.price)} ريال بدلاً من ${new Intl.NumberFormat('en-US').format(offer.old)} ريال) وأرغب بالاستفسار/الطلب.`;
    const mapQuery=store.latitude&&store.longitude?`${store.latitude},${store.longitude}`:store.area;
    const discount=Math.round((1-Number(offer.price)/Number(offer.old))*100);
    openModal(offer.title,`${image}<p>${escapeHtml(offer.description||'')}</p><p class="offer-store">${escapeHtml(store.name)} · ${escapeHtml(store.area)}</p><div class="prices"><strong class="current-price">${new Intl.NumberFormat('en-US').format(offer.price)} ريال</strong><span class="old-price">${new Intl.NumberFormat('en-US').format(offer.old)} ريال</span><strong class="discount-tag">خصم ${new Intl.NumberFormat('en-US').format(discount)}%</strong></div><p class="stock">الكمية المتبقية: ${new Intl.NumberFormat('en-US').format(offer.qty)}</p>${countdown}<div class="store-contact-actions"><button type="button" class="primary-button" data-share-offer="${escapeHtml(String(offer.id))}">↗ مشاركة العرض</button><a class="outline-button" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}">⌖ موقع المتجر على الخريطة</a>${phone?`<a class="outline-button" target="_blank" rel="noopener" href="https://wa.me/${phone.length===9?`967${phone}`:phone}?text=${encodeURIComponent(waMessage)}">تواصل مع المتجر واتساب (${escapeHtml(store.phone)})</a>`:'<span class="table-muted">رقم التواصل غير متوفر</span>'}</div>`,()=>true);
  }

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }

  function rotatePromo(advance = true) {
    const active = (ui.getBanners?.() || []).filter(b => b.active&&(!b.startsAt||new Date(b.startsAt)<=new Date())&&(!b.endsAt||new Date(b.endsAt)>new Date()));
    const hero = app.querySelector('.hero');
    if (!hero || !active.length) return;
    hero.classList.add('banner-changing');setTimeout(()=>hero.classList.remove('banner-changing'),320);
    promoIndex = advance ? (promoIndex + 1) % active.length : Math.max(0, promoIndex) % active.length;
    const banner = active[promoIndex];
    const kicker = hero.querySelector('.hero-kicker');
    const heading = hero.querySelector('h2');
    const dots = hero.querySelector('.hero-dots');
    if (dots && dots.children.length !== active.length) dots.innerHTML = active.map((_, index) => `<i aria-label="الشريحة ${index + 1}"></i>`).join('');
    if (kicker) kicker.textContent = `✦ ${banner.category ? `${banner.category} · ` : ''}${banner.target || banner.storeName || 'عروض مختارة لك'}`;
    if (heading) heading.innerHTML = `${escapeHtml(banner.title)}<br><em>${escapeHtml(banner.description || (banner.target ? `من ${banner.target}` : 'وفّر أكثر'))}</em>`;
    const heroDescription=hero.querySelector('.hero-copy>p');
    if(heroDescription&&banner.newPrice)heroDescription.innerHTML=`السعر ${new Intl.NumberFormat('en-US').format(banner.newPrice)} ريال بدلاً من <s>${new Intl.NumberFormat('en-US').format(banner.oldPrice||0)} ريال</s>`;
    const sticker = hero.querySelector('.hero-sticker');
    if (sticker && Number(banner.discount) > 0) sticker.innerHTML = `خصم<br>${escapeHtml(String(Number(banner.discount)))}%`;
    const art=hero.querySelector('.hero-art');
    if(art){const bag=art.querySelector('.hero-bag');if(bag)bag.innerHTML=banner.imageUrl?`<img src="${escapeHtml(banner.imageUrl)}" alt=""/>`:escapeHtml(banner.emoji||'🛍️');}
    hero.querySelectorAll('.hero-dots i').forEach((dot, index) => dot.classList.toggle('active', index === promoIndex));
  }

  async function beginRegistration(form) {
    const fields = form.elements;
    const coverFile=fields.namedItem('coverImage')?.files?.[0]||null;
    const googleSignup=realAuth&&merchantOAuthPending&&Boolean(auth.user);
    const areaDetail=fields.namedItem('areaDetail').value.trim();
    const categoryValue=fields.namedItem('category').value;
    const category=categoryValue==='__custom__'?fields.namedItem('customCategory').value.trim():categoryValue;
    const rawLatitude=(fields.namedItem('latitude').value||fields.namedItem('manualLatitude')?.value||'').trim();
    const rawLongitude=(fields.namedItem('longitude').value||fields.namedItem('manualLongitude')?.value||'').trim();
    const latitude=rawLatitude?Number(rawLatitude):NaN;
    const longitude=rawLongitude?Number(rawLongitude):NaN;
    const application = {
      name: fields.namedItem('name').value.trim(), ownerName:fields.namedItem('ownerName').value.trim(), category,
      email: googleSignup?(auth.user.email||''):fields.namedItem('email').value.trim().toLowerCase(), password: googleSignup?'':fields.namedItem('password').value,
      phone: fields.namedItem('phone').value.trim(), area:areaDetail, addressDetail:areaDetail,
      description: fields.namedItem('description').value.trim(), latitude, longitude
    };
    application.coverImage='';
    if(application.name.length<3||application.ownerName.length<3||application.description.trim().length<3)throw new Error('اسم المتجر واسم المالك ووصف المتجر يجب أن تحتوي على 3 أحرف على الأقل.');
    if(!/^(77|78|73|71|70)\d{7}$/.test(application.phone))throw new Error('رقم الجوال يجب أن يتكون من 9 أرقام يمنية ويبدأ بـ 77 أو 78 أو 73 أو 71 أو 70.');
    if(!googleSignup&&!/^(?=.*[A-Za-z])(?=.*\d).{6,}$/.test(application.password))throw new Error('كلمة المرور يجب أن تكون 6 خانات على الأقل وتحتوي على حرف إنجليزي ورقم.');
    if (!application.name || !application.ownerName || !application.category || !application.email || !application.phone || !areaDetail || !Number.isFinite(application.latitude) || !Number.isFinite(application.longitude) || Math.abs(application.latitude)>90 || Math.abs(application.longitude)>180) throw new Error('أكمل الحقول وحدد موقع المتجر بدقة عبر GPS.');
    signupDraft = { ...application }; delete signupDraft.password;
    state.pendingEmail = application.email;
    if(googleSignup){
      const {data:storeId,error}=await submitStoreApplication(signupDraft);
      if(error)throw error;
      auth={role:'merchant',user:auth.user,profile:{id:auth.user.id,name:application.ownerName,role:'merchant',is_active:true},storeId,demo:false};
      if(coverFile){const coverImage=await resolveStoreCover(coverFile,storeId,application.coverImage);const {error:coverError}=await updateMerchantStore(storeId,{coverImage});if(coverError)throw coverError;application.coverImage=coverImage;}
      state.merchantStoreId=storeId;persistMerchantSession();localStorage.removeItem('orood_merchant_oauth_pending');merchantOAuthPending=false;
      await loadPublicData();await loadMerchantWorkspace();void publishNotice('merchant','طلب متجر جديد',`طلب ${application.name} بانتظار مراجعة الإدارة.`,storeId).catch(error=>showToast(errorText(error)));enterMerchantState();ui.render();showToast('تم إنشاء طلب المتجر؛ يظهر بعد موافقة الإدارة.');return;
    }
    if (!realAuth) throw new Error('التسجيل يتطلب إعداد اتصال Supabase.');
    let { data, error } = await registerMerchant(application);
    if (error && (error.code === 'user_already_exists' || /user already registered|already registered/i.test(error.message || ''))) {
      const existingLogin = await signIn(application.email, application.password);
      if (existingLogin.error) throw new Error('هذا البريد مسجل مسبقاً. سجّل الدخول بكلمة المرور الصحيحة للمتابعة.');
      data = existingLogin.data;
      const { data: existingStore, error: existingStoreError } = await merchantStore(data.user.id);
      if (existingStoreError) throw existingStoreError;
      if (existingStore) {
        auth = { role:'merchant', user:data.user, profile:{id:data.user.id,name:existingStore.owner_name||existingStore.name,email:data.user.email,role:'merchant',is_active:true}, storeId:existingStore.id, demo:false };
        state.merchantStoreId=existingStore.id;persistMerchantSession();
        await loadPublicData();await loadMerchantWorkspace();enterMerchantState();ui.render();
        showToast(existingStore.approval_status==='approved'?'تم تسجيل الدخول إلى متجرك.':'تم تسجيل الدخول؛ طلب المتجر ما زال قيد مراجعة الإدارة.');
        return;
      }
      const { data: storeId, error: applicationError } = await submitStoreApplication(signupDraft);
      if (applicationError) throw applicationError;
      auth = { role:'merchant', user:data.user, profile:{id:data.user.id,name:application.ownerName,role:'merchant',is_active:true}, storeId, demo:false };
      state.merchantStoreId=storeId;persistMerchantSession();
      await loadPublicData();await loadMerchantWorkspace();enterMerchantState();ui.render();
      showToast('تم تسجيل الدخول وإنشاء طلب متجرك بحالة قيد المراجعة.');
      return;
    }

    if(button.hasAttribute('data-clear-visitor')){event.preventDefault();event.stopImmediatePropagation();for(const key of ['orood_customer_profile','oroud-customer-profile','oroud-location','oroud-location-coordinates','orood-offer-favorites','orood_store_favorites','wafra-favorites'])localStorage.removeItem(key);customerProfile=null;currentPosition=null;showToast('تم حذف بيانات الزائر المحلية.');state.view='welcome';ui.render();return;}
    if(button.hasAttribute('data-open-map')){event.preventDefault();event.stopImmediatePropagation();openMapPicker();return;}
    if(button.dataset.merchantFilter){event.preventDefault();event.stopImmediatePropagation();document.querySelectorAll('[data-merchant-filter]').forEach(item=>item.classList.toggle('active',item===button));document.querySelectorAll('.merchant-offer-table tbody tr').forEach(row=>{const offer=offers.find(item=>String(item.id)===String(row.dataset.offerId));const key=button.dataset.merchantFilter;row.hidden=key==='all'?false:key==='active'?!offer?.active||offer?.qty<=0:key==='ended'?offer?.active!==false&&offer?.qty>0:key==='soldout'?offer?.qty>0:key==='paused'?offer?.active!==false:true;});return;}
    if (error) throw error;
    if (!data.session) throw new Error('للتسجيل دون OTP، عطّل Confirm email من Supabase Auth > Providers > Email ثم أعد المحاولة.');
    const { data: storeId, error: applicationError } = await submitStoreApplication(signupDraft);
    if (applicationError) throw applicationError;
    auth = { role:'merchant', user:data.user, profile:{id:data.user.id,name:application.ownerName,role:'merchant',is_active:true}, storeId, demo:false };
    if(coverFile){const coverImage=await resolveStoreCover(coverFile,storeId,application.coverImage);const {error:coverError}=await updateMerchantStore(storeId,{coverImage});if(coverError)throw coverError;application.coverImage=coverImage;}
    state.merchantStoreId=storeId; persistMerchantSession();
    await loadPublicData(); await loadMerchantWorkspace(); void publishNotice('merchant','طلب متجر جديد',`طلب ${application.name} بانتظار مراجعة الإدارة.`,storeId).catch(error=>showToast(errorText(error))); enterMerchantState(); ui.render();
    showToast('تم إنشاء الحساب وطلب المتجر قيد مراجعة الإدارة.');
  }

  async function finishOtp(form) {
    const token = form.elements.namedItem('token').value.trim();
    if (!/^\d{6}$/.test(token)) throw new Error('أدخل رمزاً من 6 أرقام.');
    if (!signupDraft) throw new Error('انتهت بيانات التسجيل. ابدأ طلب المتجر من جديد.');
    if (!realAuth) {
      throw new Error('ميزة OTP التجريبية غير متاحة؛ اربط Supabase لإكمال التسجيل.');
    }
    const { data, error } = await verifySignupOtp(signupDraft.email, token);
    if (error) throw error;
    if (!data.session) throw new Error('لم تُنشأ جلسة بعد التحقق. راجع إعداد تأكيد البريد في Supabase.');
    const { data: storeId, error: applicationError } = await submitStoreApplication(signupDraft);
    if (applicationError) throw applicationError;
    sessionStorage.removeItem('wafra-signup-draft');
    auth = { role: 'merchant', user: data.user, profile: { id: data.user.id, name: signupDraft.ownerName||signupDraft.name, role: 'merchant', is_active: true }, storeId, demo: false };
    persistMerchantSession();
    state.merchantStoreId = storeId;
    await loadPublicData();
    try { await loadMerchantWorkspace(); } catch (err) { console.warn(err); }
    enterMerchantState();
    ui.render();
    showToast('تم تأكيد البريد. طلب متجرك قيد مراجعة الإدارة.');
  }

  async function loginMerchant(form) {
    const email = form.elements.namedItem('email').value.trim().toLowerCase();
    const password = form.elements.namedItem('password').value;
    if (!realAuth) throw new Error('دخول التاجر يتطلب إعداد اتصال Supabase.');
    const { data, error } = await signIn(email, password);
    if (error) throw error;
    const profile = await fetchProfile('merchant');
    auth.user = data.user; auth.profile = profile;
    await loadMerchantWorkspace();
    persistMerchantSession();
    enterMerchantState(); ui.render();
  }

  async function loginAdmin(form) {
    const email = form.elements.namedItem('email').value.trim().toLowerCase();
    const password = form.elements.namedItem('password').value;
    if (!realAuth) throw new Error('لوحة الإدارة تتطلب إعداد اتصال Supabase.');
    const client=await createSupabaseClient();
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error) throw error;
    const {data:allowed,error:permissionError}=await isCurrentUserAdmin();
    if(permissionError||!allowed){await signOut().catch(()=>{});throw new Error('بيانات الدخول صحيحة، لكن البريد غير مسجل كمدير في إعدادات التطبيق.');}
    auth={role:'admin',user:data.user,profile:{id:data.user.id,name:data.user.user_metadata?.full_name||email,email,role:'admin',is_active:true},storeId:null,demo:false};
    state.view = 'admin';
    ui.render();
    void (async()=>{await loadPublicData();await refreshPending();ui.render();})().catch(error=>showToast(errorText(error)));
  }

  async function refreshPending() {
    if (!realAuth) { pendingApplications = pendingMock(); return; }
    const { data, error } = await listPendingStores();
    if (error) throw error;
    const previous=pendingApplications.length;
    pendingApplications = (data || []).map(row => ({...asStore(row), ownerName:row.owner_name||'', email:row.owner_email||'', phone:row.phone_or_whatsapp||''}));
    if(pendingListReady&&pendingApplications.length>previous)showToast('وصل طلب تسجيل متجر جديد لمراجعته.');
    pendingListReady=true;
  }

  function installUnifiedStorageSync(){window.addEventListener('storage',event=>{if(event.key==='unified_orood_store'&&realAuth&&document.visibilityState==='visible')void loadPublicData();});}

  async function startRealtimeSync(){if(!realAuth)return;try{const client=await createSupabaseClient();let refreshTimer=0,noticesBootstrapped=false;const scheduleRefresh=()=>{clearTimeout(refreshTimer);refreshTimer=setTimeout(async()=>{try{await loadPublicData();await refreshNotices();if(auth.role==='admin')await refreshPending();if(auth.role==='merchant'&&auth.user)await loadMerchantWorkspace();if(!document.querySelector('input:focus,textarea:focus,select:focus')&&!document.querySelector('#modalRoot .modal'))ui.render();}catch(error){console.warn('Live refresh failed:',error);}},250);};const refreshNotices=async()=>{try{const {data,error}=await client.from('notifications').select('*').order('created_at',{ascending:false}).limit(100);if(error)throw error;const next=(data||[]).map(row=>({id:row.id,audience:row.audience||'all',storeId:row.store_id||'',title:row.title,message:row.body||'',createdAt:row.created_at,read:false}));const known=new Set(inbox.map(item=>String(item.id)));for(const item of next){if(noticesBootstrapped&&!known.has(String(item.id))&&(notificationAudienceVisible(item)))showNoticeAlert(item);}inbox=next;noticesBootstrapped=true;if(auth.role==='admin')await refreshPending();if(!document.querySelector('input:focus,textarea:focus,select:focus')&&!document.querySelector('#modalRoot .modal'))ui.render();}catch(error){console.warn('Could not refresh notifications:',error);}};await refreshNotices();const channel=client.channel('orood-unified-live-data');for(const table of ['stores','offers','banners','notifications'])channel.on('postgres_changes',{event:'*',schema:'public',table},table==='notifications'?refreshNotices:scheduleRefresh);channel.subscribe();const refreshOnReturn=()=>{if(document.visibilityState==='visible')scheduleRefresh();};window.addEventListener('focus',refreshOnReturn);document.addEventListener('visibilitychange',refreshOnReturn);}catch(error){console.warn('Realtime sync is unavailable:',error);}}

  async function reviewApplication(storeId, decision) {
    const store = getStore(storeId) || pendingApplications.find(s=>String(s.id)===String(storeId));
    if (realAuth) {
      const { error } = await reviewStoreApplication(storeId, decision);
      if (error) throw error;
      pendingApplications = pendingApplications.filter(s=>String(s.id)!==String(storeId));
      if (store) {store.approvalStatus=decision;store.isActive=decision==='approved';if(decision==='approved')store.activatedAt ||= new Date().toISOString();}
      await loadPublicData();
    } else {
      if (store) {store.approvalStatus = decision;store.isActive=decision==='approved';if(decision==='approved')store.activatedAt ||= new Date().toISOString();}
      pendingApplications = pendingMock();
    }
    persistStores();
    if(store&&decision==='approved'){if(!realAuth)notify('merchant','تم تفعيل متجرك',`تمت الموافقة على متجر ${store.name} ويمكنك الآن نشر عروضك.`,store.id);await publishNotice('all','متجر جديد',`تم انضمام ${store.name} إلى متاجر عروض في ${store.area}.`,store.id);}
    else if(store&&decision==='rejected'&&!realAuth)notify('merchant','تحديث طلب المتجر',`لم تتم الموافقة على متجر ${store.name}. راجع البيانات وتواصل مع الدعم.`,store.id);
    ui.render();
    showToast(decision === 'approved' ? 'تمت الموافقة على المتجر.' : decision==='suspended' ? 'تم إيقاف المتجر وإخفاء عروضه.' : 'تم رفض طلب المتجر.');
  }

  async function changeQuantity(id, delta) {
    if (auth.role !== 'merchant') return;
    const offer = offers.find(o=>String(o.id)===String(id));
    if (!offer) return;
    if(!realAuth||auth.demo)throw new Error('تعديل الكمية يتطلب اتصال Supabase وجلسة تاجر صالحة.');
    const oldQty = offer.qty, nextQty = Math.max(0, oldQty + Number(delta));
    if (nextQty === oldQty) return;
    offer.qty = nextQty; offer.active = nextQty > 0; syncStoreOfferCount(offer.storeId); ui.setOffers(offers); ui.render();
    try {
      if (realAuth) {
        const { error } = await updateOfferQuantity(offer.dbId || offer.id, nextQty);
        if (error) throw error;
      }
      showToast(nextQty === 0 ? 'نفدت الكمية، وأُخفي العرض عن الزبائن.' : `الكمية المتبقية: ${nextQty}`);
    } catch (error) { offer.qty=oldQty; offer.active=oldQty>0; ui.setOffers(offers); ui.render(); showToast(errorText(error)); }
  }

  async function saveOffer(form, existing) {
    if(!realAuth||auth.demo||!['merchant','admin'].includes(auth.role))throw new Error('إدارة العروض تتطلب اتصال Supabase ودخول التاجر أو المدير.');
    const field = name => form.querySelector(`[name="${name}"]`);
    const title = field('title').value.trim();
    const oldPrice = Number(field('old').value), price = Number(field('price').value), qty = Number(field('qty').value);
    if (!title || !oldPrice || !Number.isFinite(price) || oldPrice <= price || qty < 0) { showToast('تأكد من الاسم والأسعار والكمية، ويجب أن يكون سعر العرض أقل من السابق.'); return false; }
    const rawExpiry = field('expires_at').value;
    const durationHours=Number(field('durationHours').value)||24;
    if(durationHours<1||durationHours>720){showToast('مدة العرض يجب أن تكون بين ساعة و720 ساعة.');return false;}
    const file=field('image').files?.[0];
    if(file&&file.size>8*1024*1024){showToast('حجم الصورة يجب ألا يتجاوز 8 ميغابايت.');return false;}
    const offer=existing||{id:`pending-${crypto.randomUUID()}`,storeId:auth.storeId||state.merchantStoreId,active:true,emoji:'🏷️'};
    const before={...offer};
    try {
      let imageUrl=field('imageUrl').value;
      if(file){
        imageUrl=await uploadCompressedMedia(file,offer.storeId,'offers');
      }
      Object.assign(offer,{title,description:field('description').value.trim(),category:field('category').value,emoji:field('emoji').value,old:oldPrice,price,qty,durationHours,expiresAt:rawExpiry?new Date(rawExpiry).toISOString():new Date(Date.now()+durationHours*3600000).toISOString(),imageUrl,active:qty>0});
      if(realAuth){const {data,error}=await saveOfferRecord(auth.storeId||offer.storeId,offer);if(error)throw error;if(data){offer.dbId=data.id;offer.id=data.id;}}
      if(!existing)offers=[offer,...offers.filter(item=>String(item.dbId||item.id)!==String(offer.dbId||offer.id))];
      syncStoreOfferCount(offer.storeId);ui.setOffers(offers);ui.render();if(!existing)try{await publishNotice('all','عرض جديد',`أضاف ${getStore(offer.storeId)?.name||'متجر'} عرضاً جديداً: ${offer.title}.`,offer.storeId);}catch(error){showToast(`نُشر العرض، لكن تعذّر إرسال إشعار للزبائن: ${errorText(error)}`);}showToast(existing?'تم التعديل بنجاح':'تم نشر العرض وظهر للزبائن.');return true;
    }catch(error){if(existing)Object.assign(existing,before);showToast(`تعذّر حفظ العرض: ${errorText(error)}`);return false;}
  }

  async function shareOffer(id) {
    const offer = offers.find(o=>String(o.id)===String(id));
    if (!offer) return;
    const store = getStore(offer.storeId);
    const offerUrl=`https://arood-story.github.io/orood-app/?offer=${encodeURIComponent(String(offer.id))}`;
    const apkUrl='https://github.com/AROOD-STORY/orood-app/releases/latest/download/orood-app-debug.apk';
    const n=value=>new Intl.NumberFormat('en-US').format(Number(value)||0);
    const text=`🔥 عرض مميز في تطبيق عروض:\n🛍️ ${offer.title} — خصم ${n(Math.round((1-offer.price/offer.old)*100))}%\n💰 السعر الآن: ${n(offer.price)} ريال (بدلاً من ${n(offer.old)} ريال)\n🏪 المتجر: ${store?.name||'متجر محلي'}\n📍 الموقع: ${store?.area||'المكلا'}\n\n🔗 شاهد العرض مباشرة:\n${offerUrl}\n\n📲 حمّل تطبيق عروض للأندرويد:\n${apkUrl}`;
    try {
      if (navigator.share) await navigator.share({title:offer.title,text});
      else openShareChoices(offer.title,text,offerUrl);
    } catch (error) { if (error?.name !== 'AbortError') openShareChoices(offer.title,text,offerUrl); }
  }

  function openShareChoices(title,text,url){openModal('مشاركة العرض',`<p>${escapeHtml(title)}</p><p class="table-muted">اختر طريقة المشاركة؛ يتضمن النص رابط العرض ورابط تحميل التطبيق.</p><div class="share-targets"><a class="primary-button" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(text)}">مشاركة عبر واتساب</a><a class="outline-button" target="_blank" rel="noopener" href="https://t.me/share/url?text=${encodeURIComponent(text)}">مشاركة عبر تليجرام</a><button type="button" class="outline-button" data-copy-share="${encodeURIComponent(text)}">نسخ نص ورابط العرض</button></div>`,()=>true);}

  async function locateStore(form) {
    const status=form.querySelector('[data-store-location-status]');
    const latitude=form.elements.namedItem('latitude'),longitude=form.elements.namedItem('longitude'),address=form.elements.namedItem('areaDetail');
    if(latitude)latitude.value='';if(longitude)longitude.value='';
    try {
      const point=await getDeviceCoordinates();
      latitude.value=point.lat.toFixed(6);
      longitude.value=point.lng.toFixed(6);
      let label='';try{label=await reverseGeocode(point);}catch(error){if(status)status.textContent=`تم حفظ الإحداثيات (${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}). تعذر تحميل اسم المنطقة: ${gpsErrorMessage(error)}`;showToast('تم حفظ الإحداثيات، وتعذر تحميل اسم المنطقة.');return;}
      if(address&&label)address.value=label;
      if(status)status.textContent=`تم تحديد الموقع بنجاح${label?` — ${label}`:''} (${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}).`;
      showToast('تم تحديد الموقع بنجاح.');
    } catch(error) { if(status)status.textContent=gpsErrorMessage(error);showToast(gpsErrorMessage(error)); }
  }

  async function onSubmit(event) {
    const form = event.target;
    if(form.id==='chatForm'){
      event.preventDefault();event.stopImmediatePropagation();const field=form.elements.namedItem('question'),question=field.value.trim();if(!question)return;
      const thread=document.querySelector('#chatThread');thread.insertAdjacentHTML('beforeend',`<p class="chat-message user">${escapeHtml(question)}</p>`);field.value='';
      if(realAuth){const pending=document.createElement('div');pending.className='chat-message assistant';pending.textContent='لحظة، أبحث في العروض الحالية…';thread.append(pending);await loadPublicData();pending.innerHTML=chatReply(question);}
      else thread.insertAdjacentHTML('beforeend',`<div class="chat-message assistant">${chatReply(question)}</div>`);
      thread.scrollTop=thread.scrollHeight;return;
    }
    if(form.id==='adminNoticeForm'||form.id==='storeNoticeForm'){
      event.preventDefault();event.stopImmediatePropagation();const audience=form.id==='adminNoticeForm'?form.elements.namedItem('audience').value:'merchant',storeId=form.elements.namedItem('storeId')?.value||'',title=form.elements.namedItem('title').value.trim(),message=form.elements.namedItem('message').value.trim();if(!title||!message){showToast('أدخل عنوان الإشعار ونصه.');return;}
      try{if(form.id==='adminNoticeForm'&&audience==='merchant'){const selected=[...form.querySelectorAll('input[name="storeIds"]:checked')].map(input=>input.value);if(!selected.length){showToast('اختر متجراً واحداً على الأقل لإرسال الإشعار.');return;}for(const id of selected)await publishNotice('merchant',title,message,id);}else await publishNotice(audience,title,message,audience==='merchant'?storeId:'');if(form.id==='storeNoticeForm')document.querySelector('#modalRoot').innerHTML='';else{form.reset();const field=document.querySelector('#noticeStoresField');if(field)field.hidden=true;}showToast('تم إرسال الإشعار.');}catch(error){showToast(errorText(error));}return;
    }
    if(form.id==='homeSearchForm'){
      event.preventDefault();event.stopImmediatePropagation();
      state.search=form.elements.namedItem('homeSearch').value.trim();renderHomeSearchResults(state.search);app.querySelector('#homeSearchResults')?.scrollIntoView({behavior:'smooth',block:'nearest'});
      return;
    }
    if(form.id==='customerAccountForm'){
      event.preventDefault();event.stopImmediatePropagation();
      const data={...(customerProfile||{}),name:form.elements.name.value.trim(),phone:form.elements.phone.value.trim(),age:form.elements.age.value.trim(),address:form.elements.address.value.trim()};
      localStorage.setItem('orood_customer_profile',JSON.stringify(data));customerProfile=data;showToast('تم حفظ بيانات الحساب على هذا الجهاز.');ui.render();return;
    }
    if(form.id==='customerProfileForm'){
      event.preventDefault();event.stopImmediatePropagation();
      const name=form.elements.namedItem('name').value.trim(),ageRaw=form.elements.namedItem('age').value.trim(),age=ageRaw?Number(ageRaw):null;
      if(name&&name.length<3){setNotice(form,'يرجى إدخال اسم صحيح (3 أحرف على الأقل)',true);return;}
      if(ageRaw&&(!Number.isInteger(age)||age<10||age>100)){setNotice(form,'العمر غير صحيح، الحد الأدنى المسموح به هو 10 سنوات',true);return;}
      const rawLat=form.elements.namedItem('latitude').value.trim(),rawLng=form.elements.namedItem('longitude').value.trim();
      const gpsLat=rawLat?Number(rawLat):NaN,gpsLng=rawLng?Number(rawLng):NaN;
      if((rawLat||rawLng)&&(!Number.isFinite(gpsLat)||!Number.isFinite(gpsLng))){setNotice(form,'إحداثيات GPS غير صالحة. أعد تحديد الموقع.',true);return;}
      if(Number.isFinite(gpsLat)&&Number.isFinite(gpsLng)){
        const locationLabel=onboardingGpsLabel||`موقع دقيق · ${gpsLat.toFixed(5)}, ${gpsLng.toFixed(5)}`;
        setCurrentLocation({lat:gpsLat,lng:gpsLng,approximate:false},locationLabel,'',onboardingGpsLabel);
      }else{
        setCurrentLocation(null,'حدد موقعك');
        onboardingGpsLabel='';
      }
      customerProfile={name:name||'',age,role:'customer',districtName:onboardingGpsLabel||'GPS غير محدد',location:currentPosition,savedAt:new Date().toISOString()};
      localStorage.setItem('orood_customer_profile',JSON.stringify(customerProfile));
      localStorage.setItem('orood_user_role','customer');persistedUserRole='customer';localStorage.setItem('wafra-started','1');localStorage.setItem('wafra-role','customer');
      state.view='customer';ui.render();if(realAuth)void loadPublicData();return;
    }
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

  let selectedRating=0;
  async function onClick(event) {
    if(event.target.closest?.('[data-view]') && event.target.closest('[data-view]').dataset.view==='merchant-signup'){event.preventDefault();event.stopImmediatePropagation();state.view='merchant-signup';ui.render();return;}const routeButton=event.target.closest?.('[data-view]'); if(routeButton){event.preventDefault();event.stopImmediatePropagation();const target=routeButton.dataset.view;secureSetView(target==='merchant'?'merchant-entry':target);return;}

    const hero=event.target.closest('.hero');
    if(hero&&!event.target.closest('button')){event.preventDefault();event.stopImmediatePropagation();if(suppressBannerClick){suppressBannerClick=false;return;}const banner=(ui.getBanners?.()||[]).filter(item=>item.active)[promoIndex];if(banner?.offerId){const offer=offers.find(item=>String(item.id)===String(banner.offerId));if(offer)renderQuickView(offer);}else{const store=getStore(banner?.storeId);if(store)renderStoreDetails(store);}return;}
    const quickCard=event.target.closest('[data-quick-view]');
    if (quickCard && !event.target.closest('button,a')) { const offer=offers.find(item=>String(item.id)===String(quickCard.dataset.quickView)); if(offer){event.preventDefault();event.stopImmediatePropagation();renderQuickView(offer);} return; }
    const button = event.target.closest('button');
    if (!button) return;
    if(button.dataset.avatar!==undefined){event.preventDefault();event.stopImmediatePropagation();const preview=document.querySelector('[data-avatar-preview]');if(preview){preview.innerHTML='<span class="avatar-symbol" aria-hidden="true">✦</span>';preview.dataset.avatar=button.dataset.avatar;}customerProfile={...(customerProfile||{}),avatar:button.dataset.avatar,photo:''};localStorage.setItem('orood_customer_profile',JSON.stringify(customerProfile));return;}
    if(button.hasAttribute('data-guide')){event.preventDefault();event.stopImmediatePropagation();openModal('دليل الزبون','<p>تصفح العروض والمتاجر القريبة منك، واستخدم البحث والتصنيفات للوصول إلى العرض المناسب.</p><p class="table-muted">يمكنك العودة إلى هذا الدليل في أي وقت.</p>',()=>true);return;}
    if (button.dataset.imageSource) {
      event.preventDefault(); event.stopImmediatePropagation();
      const inputName=button.dataset.imageSource.startsWith('banner-')?'bannerImage':'image';
      const input=button.closest('.modal-content')?.querySelector(`[name="${inputName}"]`);
      if(input){input.click();}
      return;
    }
    if(button.id==='onboardingGps'){
      event.preventDefault();event.stopImmediatePropagation();
      const form=document.querySelector('#customerProfileForm'),status=form?.querySelector('[data-location-status]');
      try{const point=await getDeviceCoordinates();form.elements.namedItem('latitude').value=point.lat;form.elements.namedItem('longitude').value=point.lng;setCurrentLocation(point,`GPS · ${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`);let place='';try{place=await reverseGeocode(point);}catch(error){onboardingGpsLabel='';if(status)status.textContent=`تم تحديد GPS بنجاح (${point.lat.toFixed(5)}, ${point.lng.toFixed(5)})، وتعذر تحميل اسم المنطقة: ${gpsErrorMessage(error)}`;showToast('تم تحديد GPS، وتعذر تحميل اسم المنطقة.');return;}onboardingGpsLabel=place;setCurrentLocation(point,place||`GPS · ${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`,'',place);if(status)status.textContent=`تم تحديد الموقع بنجاح${place?` — ${place}`:''} (${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}).`;showToast('تم تحديد الموقع بنجاح.');}
      catch(error){if(status)status.textContent=gpsErrorMessage(error);showToast(gpsErrorMessage(error));}return;
    }
    if(button.id==='enableNotifications'){event.preventDefault();event.stopImmediatePropagation();await requestNotificationPermission();return;}
    if(button.dataset.rate){event.preventDefault();event.stopImmediatePropagation();selectedRating=Number(button.dataset.rate);document.querySelectorAll('[data-rate]').forEach(x=>x.classList.toggle('selected',Number(x.dataset.rate)<=selectedRating));return;}if(button.dataset.submitRating){event.preventDefault();event.stopImmediatePropagation();if(!auth.user){showToast('سجّل بحساب Google لإرسال تقييم موثق.');return;}if(selectedRating<1||selectedRating>5){showToast('اختر تقييماً من نجمة إلى خمس.');return;}try{const result=await saveRating(button.dataset.submitRating,selectedRating,document.querySelector('[data-rating-comment]')?.value||'');if(result.error)throw result.error;showToast('تم حفظ تقييمك.');await loadPublicData();}catch(error){showToast(errorText(error));}return;}
    if(button.dataset.favoriteType){event.preventDefault();event.stopImmediatePropagation();favoriteView=button.dataset.favoriteType;ui.render();return;}
    if(button.hasAttribute('data-open-chat')){event.preventDefault();event.stopImmediatePropagation();if(chatDragMoved){chatDragMoved=false;return;}openChat();return;}
    if(button.hasAttribute('data-open-notifications')){event.preventDefault();event.stopImmediatePropagation();await openNotifications();return;}
    if(button.hasAttribute('data-open-location')){event.preventDefault();event.stopImmediatePropagation();document.querySelector('#locationButton')?.click();return;}
    if(button.dataset.chatTab){event.preventDefault();event.stopImmediatePropagation();document.querySelectorAll('[data-chat-tab]').forEach(tab=>tab.classList.toggle('active',tab===button));document.querySelectorAll('[data-chat-panel]').forEach(panel=>panel.hidden=panel.dataset.chatPanel!==button.dataset.chatTab);return;}
    if(button.hasAttribute('data-chat-show-all')){event.preventDefault();event.stopImmediatePropagation();const thread=document.querySelector('#chatThread');if(thread&&lastChatResults.length)thread.insertAdjacentHTML('beforeend',`<div class="chat-results">${lastChatResults.map(offerCard).join('')}</div>`);button.remove();return;}
    if(button.dataset.chatPrompt){event.preventDefault();event.stopImmediatePropagation();const input=document.querySelector('#chatForm [name="question"]');if(input){input.value=button.dataset.chatPrompt;document.querySelector('#chatForm').requestSubmit();}return;}

    if(button.dataset.storeNotice){event.preventDefault();event.stopImmediatePropagation();const store=getStore(button.dataset.storeNotice);openModal(`إشعار إلى ${escapeHtml(store?.name||'المتجر')}`,`<form id="storeNoticeForm"><input type="hidden" name="storeId" value="${escapeHtml(String(button.dataset.storeNotice))}"/><div class="field"><label>العنوان</label><input name="title" required value="تنبيه اشتراك"/></div><div class="field"><label>نص الإشعار</label><textarea name="message" required placeholder="يرجى تسديد رسوم الاشتراك الشهري"></textarea></div><button type="submit" class="primary-button wide-button">إرسال للمتجر</button></form>`,()=>true);document.querySelector('#modalRoot .modal')?.classList.add('store-notice-modal');document.querySelector('#modalRoot .modal-actions')?.setAttribute('hidden','');return;}
    if(button.dataset.homeShortcut){event.preventDefault();event.stopImmediatePropagation();const shortcut=button.dataset.homeShortcut;if(shortcut==='nearest')state.sort='الأقرب';if(shortcut==='verified'){state.sort='الكل';showToast('تعرض الصفحة المتاجر المعتمدة فقط.');}if(shortcut==='discounts'){state.showAllOffers=true;}if(shortcut==='today'){state.showAllOffers=true;}ui.render();return;}
    if(button.dataset.filter && ['all','nearest',...categories.slice(1)].includes(button.dataset.filter)){event.preventDefault();event.stopImmediatePropagation();state.nearestOnly=button.dataset.filter==='nearest';state.category=button.dataset.filter==='all'||button.dataset.filter==='nearest'?'الكل':button.dataset.filter;state.sort=state.nearestOnly?'الأقرب':'الكل';ui.render();return;}
    if(button.dataset.filter==='offers'){event.preventDefault();event.stopImmediatePropagation();state.showAllOffers=true;state.sort='الكل';ui.render();return;}
    if(button.dataset.filter==='new'){event.preventDefault();event.stopImmediatePropagation();state.sort='الجديدة';ui.render();return;}
    if(button.dataset.filter==='rated'){event.preventDefault();event.stopImmediatePropagation();state.sort='الأعلى تقييماً';ui.render();return;}
    if(button.dataset.storeFavorite){event.preventDefault();event.stopImmediatePropagation();const id=String(button.dataset.storeFavorite);let saved=[];try{saved=JSON.parse(localStorage.getItem('orood_store_favorites')||'[]')}catch{};saved=saved.map(String);saved=saved.includes(id)?saved.filter(item=>item!==id):[...saved,id];localStorage.setItem('orood_store_favorites',JSON.stringify(saved));ui.render();showToast(saved.includes(id)?'أُضيف المتجر إلى المفضلة':'أُزيل المتجر من المفضلة');return;}
    if(button.dataset.homeStore){event.preventDefault();event.stopImmediatePropagation();const target=document.querySelector('#homeSearchResults');if(target)target.hidden=true;const input=document.querySelector('#homeSearch');if(input)input.value='';const store=getStore(button.dataset.homeStore);if(store)renderStoreDetails(store);return;}
    if(button.dataset.favoriteOffer){event.preventDefault();event.stopImmediatePropagation();const id=String(button.dataset.favoriteOffer);offerFavorites.has(id)?offerFavorites.delete(id):offerFavorites.add(id);localStorage.setItem('oroud-offer-favorites',JSON.stringify([...offerFavorites]));ui.render();showToast(offerFavorites.has(id)?'أُضيف العرض إلى المفضلة.':'أُزيل العرض من المفضلة.');return;}
    if(button.dataset.passwordToggle){event.preventDefault();event.stopImmediatePropagation();const input=button.parentElement.querySelector('input');if(input){input.type=input.type==='password'?'text':'password';button.setAttribute('aria-label',input.type==='password'?'إظهار كلمة المرور':'إخفاء كلمة المرور');}return;}
    if(button.id==='favoriteHeaderButton'){event.preventDefault();event.stopImmediatePropagation();state.sort='المفضلة';state.showAllOffers=false;favoriteView='offers';ui.render();return;}

    if(button.dataset.role==='customer'){
      event.preventDefault();event.stopImmediatePropagation();localStorage.setItem('orood_user_role','customer');localStorage.setItem('wafra-role','customer');state.view='customer';ui.render();if(realAuth)void loadPublicData();return;
    }
    if(button.dataset.imageSource){event.preventDefault();event.stopImmediatePropagation();const isBanner=button.dataset.imageSource.startsWith('banner-'),input=document.querySelector(isBanner?'#modalRoot [name="bannerImage"]':'#modalRoot [name="image"]');if(input){input.click();}return;}
    if(button.dataset.adminStoreAction){event.preventDefault();event.stopImmediatePropagation();try{const id=button.dataset.storeId,store=getStore(id)||pendingApplications.find(item=>String(item.id)===String(id));if(button.dataset.adminStoreAction==='edit'&&store)editAdminStore(store);else if(button.dataset.adminStoreAction==='delete')await deleteAdminStore(id);}catch(error){showToast(errorText(error));}return;}
    if(button.dataset.copyShare){event.preventDefault();event.stopImmediatePropagation();try{await navigator.clipboard.writeText(decodeURIComponent(button.dataset.copyShare));showToast('تم نسخ نص العرض.');}catch{showToast('تعذر نسخ نص العرض.');}return;}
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
      const modal=document.querySelector('#modalRoot .modal');modal?.classList.add('scroll-form-modal');const save=document.querySelector('#modalRoot #modalSave');if(save)save.textContent='حفظ ونشر الشريحة';
      return;
    }
    if (button.dataset.editBanner !== undefined) {
      event.preventDefault(); event.stopImmediatePropagation();
      const banner=ui.getBanners()[Number(button.dataset.editBanner)];
      if (banner) {openModal('تعديل البانر الترويجي',bannerForm(banner),()=>saveBanner(document.querySelector('#modalRoot .modal-content'),banner));const modal=document.querySelector('#modalRoot .modal');modal?.classList.add('scroll-form-modal');const save=document.querySelector('#modalRoot #modalSave');if(save)save.textContent='حفظ ونشر الشريحة';}
      return;
    }
    if (button.dataset.deleteBanner !== undefined) {
      event.preventDefault(); event.stopImmediatePropagation();
      const banners=ui.getBanners(), index=Number(button.dataset.deleteBanner), [removed]=banners.splice(index,1);
      if (!removed) return;
      persistBanners(); showToast('تم حذف البانر.');
      if(!realAuth||auth.role!=='admin'){banners.splice(index,0,removed);persistBanners();showToast('إدارة البانرات تتطلب دخول الإدارة واتصال Supabase.');return;}
      try{const {error}=await deleteBannerRecord(removed.dbId||removed.id);if(error)throw error;showToast('تم حذف البانر.');}
      catch(error){banners.splice(index,0,removed);persistBanners();showToast(`تعذّر حذف البانر: ${errorText(error)}`);}
      return;
    }
    if(button.id==='notificationButton'){event.preventDefault();event.stopImmediatePropagation();await openNotifications();return;}
    if (button.id === 'locationButton'||button.dataset.openLocation!==undefined) {
      event.preventDefault(); event.stopImmediatePropagation();
      openModal('اختر موقعك', `<div class="location-picker"><p class="field-hint">يعتمد ترتيب المتاجر والمسافة على موقع GPS الدقيق فقط.</p><p data-current-gps>${currentPosition?escapeHtml(localStorage.getItem('oroud-location')||'تم تحديد موقعك'):'لم يتم تحديد موقع بعد.'}</p><button type="button" class="outline-button wide-button" id="customerLocationGps">⌖ تحديد موقعي الحالي بدقة</button></div>`, () => currentPosition ? true : (showToast('حدد موقع GPS للمتابعة.'),false));
      return;
    }
    if (button.id === 'customerLocationGps') {
      event.preventDefault(); event.stopImmediatePropagation();
      try { const gps=await getDeviceCoordinates();const place=await reverseGeocode(gps);const label=place||`موقع دقيق · ${gps.lat.toFixed(4)}, ${gps.lng.toFixed(4)}`;setCurrentLocation(gps,label,'',place);document.querySelector('#modalRoot').innerHTML=''; ui.render(); showToast(place?`تم تحديد موقعك: ${place}`:'حُفظت إحداثيات موقعك بدقة.'); }
      catch { showToast('تعذر تحديد الموقع. تحقق من إذن GPS وإعدادات الموقع ثم أعد المحاولة.'); }
      return;
    }
    if(button.id==='mapGps'){event.preventDefault();event.stopImmediatePropagation();try{const gps=await getDeviceCoordinates();window.__pendingMapPoint=gps;const map=window.__sharedMap;if(map){map.setView([gps.lat,gps.lng],16);const marker=window.__sharedMarker;if(marker)marker.setLatLng([gps.lat,gps.lng]);}const status=document.querySelector('[data-map-status]');if(status)status.textContent='تم تحديد GPS. اضغط حفظ لتثبيت الموقع.';}catch(error){showToast(gpsErrorMessage(error));}return;}
    if (button.id === 'profileSettings') {
      event.preventDefault(); event.stopImmediatePropagation();
      const store=getStore(auth.storeId || state.merchantStoreId);
      if (!store) return;
      openModal('إعدادات المتجر', `<div class="form-grid"><div class="field full"><label>اسم المتجر</label><input name="storeName" required value="${escapeHtml(store.name)}"/></div><div class="field full"><label>العنوان / الحي</label><input name="storeArea" required value="${escapeHtml(store.area)}"/></div><div class="field"><label>وقت الفتح</label><input type="time" name="openTime" required value="${store.openTime}"/></div><div class="field"><label>وقت الإغلاق</label><input type="time" name="closeTime" required value="${store.closeTime}"/></div><div class="field full"><label>صورة خلفية / غلاف المتجر</label><input name="coverImage" type="file" accept="image/*"/><img data-cover-preview class="store-cover-preview" src="${escapeHtml(store.coverImage||'')}" alt="معاينة غلاف المتجر" ${store.coverImage?'':'hidden'}/></div><p class="field-hint full">تُحسب حالة المتجر وفق هذه الأوقات والمنطقة الزمنية لليمن.</p></div>`, async () => {
        const root=document.querySelector('#modalRoot .modal-content'), name=root.querySelector('[name="storeName"]').value.trim(), area=root.querySelector('[name="storeArea"]').value.trim(), openTime=root.querySelector('[name="openTime"]').value, closeTime=root.querySelector('[name="closeTime"]').value;
        if (!name || !area || !openTime || !closeTime) { showToast('أكمل اسم المتجر والعنوان ووقتي الفتح والإغلاق.'); return false; }
        const file=root.querySelector('[name="coverImage"]')?.files?.[0];
        const coverImage=await resolveStoreCover(file,store.dbId||store.id,store.coverImage||'');
        await saveStoreSettings(store,{name,area,openTime,closeTime,coverImage}); return true;
      });
      return;
    }
    if (button.dataset.customerNav) {
      event.preventDefault(); event.stopImmediatePropagation();
      const action=button.dataset.customerNav;
      document.querySelectorAll('.main-nav .nav-item').forEach(item=>item.classList.toggle('active',item.dataset.customerNav===action));
      if (action==='account') {state.customerAccountOpen=true;state.view='customer-account';ui.render();return;}
      state.customerAccountOpen=false;
      if (action==='home') {state.sort='الكل';state.showAllOffers=false;secureSetView('customer');}
      else if(action==='offers'){state.customerAccountOpen=false;state.sort='الكل';state.showAllOffers=true;secureSetView('customer');setTimeout(()=>document.querySelector('.offer-grid')?.scrollIntoView({behavior:'smooth',block:'start'}),30);}
      else {
        if (state.view!=='customer') secureSetView('customer');
        if (action==='favorites') { state.sort='المفضلة';state.showAllOffers=false;favoriteView='offers';ui.render(); }
      }
      return;
    }


    if(button.hasAttribute('data-admin-google')){event.preventDefault();event.stopImmediatePropagation();beginGoogleAdminAuth().catch(error=>setNotice(app.querySelector('.access-card'),errorText(error),true));return;}
    if (button.dataset.view) {
      event.preventDefault(); event.stopImmediatePropagation();
      const route = button.dataset.view === 'admin' ? 'admin-login'
        : button.dataset.view === 'merchant' ? 'merchant-entry' : button.dataset.view;
      if (document.querySelector('#modalRoot .modal-backdrop')) document.querySelector('#modalRoot').innerHTML = '';
      secureSetView(route,{userInitiated:true});
      return;
    }
    if (button.id === 'accountButton') {
      event.preventDefault(); event.stopImmediatePropagation(); renderAccountMenu(); return;
    }
    if (button.id === 'quickSearch') {
      event.preventDefault(); event.stopImmediatePropagation();
      openModal('البحث عن المتاجر والعروض',`<div class="search-screen"><div class="search-mode"><button type="button" class="tab ${searchMode==='stores'?'active':''}" data-search-mode="stores">المتاجر</button><button type="button" class="tab ${searchMode==='offers'?'active':''}" data-search-mode="offers">المنتجات والعروض</button></div><label class="search-box"><span>⌕</span><input id="globalSearchInput" dir="rtl" placeholder="${searchMode==='stores'?'ابحث عن متجر أو حي...':'ابحث عن منتج أو عرض...'}" autocomplete="off"/></label><div class="search-tools"><button type="button" data-search-sort="nearest">الأقرب</button><button type="button" data-search-sort="price">الأقل سعراً</button><button type="button" data-search-sort="discount">أكبر خصم</button><button type="button" data-search-sort="new">الأحدث</button></div><div class="search-categories">${categories.slice(1).map(category=>`<button type="button" data-search-category="${escapeHtml(category)}">${escapeHtml(category)}</button>`).join('')}</div><div class="search-history" id="searchHistory"></div><div id="globalSearchResults" class="global-search-results">${searchMode==='stores'?'ابحث عن متجر أو حي لعرض النتائج.':'ابحث عن منتج أو عرض لعرض النتائج.'}</div></div>`,()=>true);
      setTimeout(()=>document.querySelector('#globalSearchInput')?.focus(),30); return;
    }
    if(button.dataset.searchMode){event.preventDefault();event.stopImmediatePropagation();searchMode=button.dataset.searchMode;document.querySelectorAll('[data-search-mode]').forEach(item=>item.classList.toggle('active',item===button));const input=document.querySelector('#globalSearchInput');if(input)input.placeholder=searchMode==='stores'?'ابحث عن متجر أو حي...':'ابحث عن منتج أو عرض...';renderGlobalSearchResults(input?.value||'');return;}
    if(button.dataset.searchSort){event.preventDefault();event.stopImmediatePropagation();const input=document.querySelector('#globalSearchInput');const value=input?.value||'';state.searchSort=button.dataset.searchSort;renderGlobalSearchResults(value);return;}
    if(button.dataset.searchCategory){event.preventDefault();event.stopImmediatePropagation();const input=document.querySelector('#globalSearchInput');if(input)input.value=button.dataset.searchCategory;searchMode='offers';renderGlobalSearchResults(button.dataset.searchCategory);return;}
    if(button.dataset.imageSource){event.preventDefault();event.stopImmediatePropagation();const root=document.querySelector("#modalRoot .modal-content");const input=button.dataset.imageSource.startsWith("banner")?root?.querySelector("[name=bannerImage]"):root?.querySelector("[name=image]");if(input)input.click();return;}
if(button.dataset.storeOffersFilter!==undefined){event.preventDefault();event.stopImmediatePropagation();storeDetailFilter=button.dataset.storeOffersFilter;document.querySelectorAll('[data-store-offers-filter]').forEach(item=>item.classList.toggle('active',item===button));const all=offers.filter(o=>String(o.storeId)===String(storeDetailContext?.id)&&o.active&&o.qty>0&&!expired(o));const visible=storeDetailFilter==='3'?all.filter(o=>offerFavorites.has(String(o.id))):storeDetailFilter==='2'?all.filter(o=>getStore(o.storeId)?.category===storeDetailContext?.category):storeDetailFilter==='1'?[...all].sort((a,b)=>b.qty-a.qty):all;document.querySelector('.store-product-list').innerHTML=visible.map(offerCard).join('')||'<p class="table-muted">لا توجد عروض في هذا القسم.</p>';return;}
    if(button.dataset.shareStore){event.preventDefault();event.stopImmediatePropagation();const store=getStore(button.dataset.shareStore);if(store){const shareText=`${store.name} · ${store.area} — ${location.href}`;if(navigator.share)void navigator.share({title:store.name,text:shareText,url:location.href}).catch(()=>{});else window.open(`https://wa.me/?text=${encodeURIComponent(shareText)}`,'_blank','noopener');}return;}
    if (button.dataset.action === 'logout') {
      event.preventDefault(); event.stopImmediatePropagation();
      if (realAuth && !auth.demo) { void signOut().catch(()=>{}); }
      auth={role:null,user:null,profile:null,storeId:null,demo:false};
      persistedUserRole='';localStorage.removeItem('wafra-role'); localStorage.removeItem('wafra-merchant-store');
      customerProfile=null;
      for(const key of ['orood_user_role','orood_merchant_session','orood_customer_profile','oroud-customer-profile','wafra-started','orood_merchant_oauth_pending'])localStorage.removeItem(key);
      for(let i=localStorage.length-1;i>=0;i--){const key=localStorage.key(i);if(key?.startsWith('sb-')&&key.endsWith('-auth-token'))localStorage.removeItem(key);}
      sessionStorage.removeItem('wafra-signup-draft');signupDraft=null;merchantOAuthPending=false;state.customerAccountOpen=false;
      const modalRoot=document.querySelector('#modalRoot');if(modalRoot)modalRoot.innerHTML='';
      state.view='welcome'; ui.render(); return;
    }
    if (button.dataset.store) {
      event.preventDefault(); event.stopImmediatePropagation();
      const store=getStore(button.dataset.store); if (store && approved(store)) renderStoreDetails(store); return;
    }
    if (button.dataset.shareOffer) {
      event.preventDefault(); event.stopImmediatePropagation(); void shareOffer(button.dataset.shareOffer); return;
    }
    if(button.dataset.delete){event.preventDefault();event.stopImmediatePropagation();try{await deleteOffer(button.dataset.delete);}catch(error){showToast(errorText(error));}return;}
    if(button.dataset.toggle||button.dataset.moderate){event.preventDefault();event.stopImmediatePropagation();const id=button.dataset.toggle||button.dataset.moderate,offer=offers.find(item=>String(item.id)===String(id));if(!offer)return;const before={qty:offer.qty,active:offer.active};if(button.dataset.toggle){offer.qty=offer.qty>0?0:1;offer.active=offer.qty>0;}else offer.active=!offer.active;try{const {data,error}=await saveOfferRecord(offer.storeId,offer);if(error)throw error;if(data){offer.dbId=data.id;offer.id=data.id;}ui.setOffers(offers);ui.render();showToast(offer.active?'تم تفعيل العرض.':'تم إيقاف العرض.');}catch(error){Object.assign(offer,before);ui.render();showToast(errorText(error));}return;}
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
      if(!signupDraft?.email){showToast('بيانات التسجيل غير موجودة؛ ابدأ الطلب من جديد.');return;}
      try { const {error}=await resendSignupOtp(signupDraft.email); if(error) throw error; startOtpCooldown();renderOtp();showToast('أُعيد إرسال رمز التحقق. يمكنك طلب رمز جديد بعد 60 ثانية.'); }
      catch(error) { showToast(errorText(error)); }
      return;
    }
    if (button.id === 'addOffer' || button.dataset.edit) {
      event.preventDefault(); event.stopImmediatePropagation();
      const existing=button.dataset.edit ? offers.find(o=>String(o.id)===String(button.dataset.edit)) : null;
      openModal(existing?'تعديل العرض':'إضافة عرض جديد',offerForm(existing),()=>saveOffer(document.querySelector('#modalRoot .modal-content'),existing));
      const modal=document.querySelector('#modalRoot .modal');modal?.classList.add('scroll-form-modal');const save=document.querySelector('#modalRoot #modalSave');if(save)save.textContent=existing?'تم':'إضافة ونشر العرض';
    }
  }

  async function onChange(event) {
    if(event.target.id==='customerRegion'||event.target.id==='customerDistrict'){locationPickerChanged=true;}
    if(event.target.name==='audience'&&event.target.form?.id==='adminNoticeForm'){const field=document.querySelector('#noticeStoresField');if(field)field.hidden=event.target.value!=='merchant';return;}
    if(event.target.id==='selectAllNoticeStores'){document.querySelectorAll('#noticeStoresField input[name="storeIds"]').forEach(input=>input.checked=event.target.checked);return;}
    if(event.target.name==='storeIds'){const boxes=[...document.querySelectorAll('#noticeStoresField input[name="storeIds"]')],all=document.querySelector('#selectAllNoticeStores');if(all)all.checked=boxes.length>0&&boxes.every(input=>input.checked);return;}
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
    if(event.target.id==='onboardingRegion'){
      fillDistrictSelect(document.querySelector('#onboardingDistrict'),event.target.value,'');
      const form=document.querySelector('#customerProfileForm');if(form){form.elements.namedItem('latitude').value='';form.elements.namedItem('longitude').value='';}
      return;
    }
    if (event.target.dataset.toggleBanner !== undefined) {
      event.preventDefault(); event.stopImmediatePropagation();
      const banner=ui.getBanners()[Number(event.target.dataset.toggleBanner)];
      if (!banner) return;
      if(!realAuth||auth.role!=='admin'){event.target.checked=banner.active;showToast('تعديل البانرات يتطلب دخول الإدارة واتصال Supabase.');return;}
      const previous=banner.active;banner.active=event.target.checked;
      try{const {error}=await saveBannerRecord(banner);if(error)throw error;persistBanners();showToast(banner.active?'تم تفعيل البانر.':'تم إيقاف البانر.');}
      catch(error){banner.active=previous;ui.render();showToast(errorText(error));}
      return;
    }
    if (event.target.id !== 'storeOpenToggle') return;
    event.preventDefault(); event.stopImmediatePropagation();
    const store=getStore(auth.storeId || state.merchantStoreId);
    if (!store) return;
    const wasOpen=store.isOpen;
    store.isOpen=event.target.checked;
    persistStores();
    ui.render();
    showToast(store.isOpen ? 'المتجر متاح ضمن أوقات الدوام.' : 'تم إيقاف ظهور حالة المتجر كمفتوح.');
    if (realAuth && !auth.demo) void updateMerchantStore(store.dbId || store.id,{isOpen:store.isOpen}).then(({error})=>{
      if (error) throw error;
    }).catch(error=>{store.isOpen=wasOpen;ui.render();showToast(errorText(error));});
  }

  function onImageChange(event) {
    if (['image','bannerImage','coverImage'].includes(event.target.name) && event.target.files?.[0]) {
      const form=event.target.closest('.modal-content')||event.target.closest('form');
      const hidden=form?.querySelector(`[name="${event.target.name==='image'?'imageUrl':event.target.name==='bannerImage'?'bannerImageUrl':'coverImageUrl'}"]`);
      const preview=form?.querySelector(event.target.name==='image'?'[data-image-preview]':event.target.name==='bannerImage'?'[data-banner-preview]':'[data-cover-preview]');
      const url=URL.createObjectURL(event.target.files[0]);
      if(hidden)hidden.value=url;
      if(preview){preview.src=url;preview.hidden=false;}
    }
  }

  async function bootstrap() {
    sessionStorage.removeItem('wafra-signup-draft');
    if (!realAuth) return;
    try {
      const client=await createSupabaseClient();
      const {data:{session}}=await client.auth.getSession();
      cleanOAuthUrl();
      if (session) {
        if(isAdminRoute()){
          const email=String(session.user.email||'');
          if(email.toLowerCase()!=='mhtdwn70@gmail.com'){await client.auth.signOut();localStorage.removeItem('orood_admin_oauth_pending');adminOAuthPending=false;state.view='admin-login';setTimeout(()=>showToast(`غير مصرح لك بدخول لوحة الإدارة: ${email||'بريد غير متاح'}`),0);ui.render();return;}
          const {data:allowed,error}=await isCurrentUserAdmin();
          if(error){await client.auth.signOut();state.view='admin-login';setTimeout(()=>showToast(`تعذر التحقق من صلاحية الأدمن عبر Supabase RPC: ${error.message}`),0);ui.render();return;}
          if(!allowed){await client.auth.signOut();state.view='admin-login';setTimeout(()=>showToast(`Supabase رفض الصلاحية: is_admin أعاد ${JSON.stringify(allowed)} لحساب ${email}`),0);ui.render();return;}
          auth={role:'admin',user:session.user,profile:{id:session.user.id,name:session.user.user_metadata?.full_name||session.user.email,email:session.user.email,role:'admin',is_active:true},storeId:null,demo:false};localStorage.removeItem('orood_admin_oauth_pending');adminOAuthPending=false;state.view='admin';ui.render();void (async()=>{await loadPublicData();await refreshPending();ui.render();})().catch(error=>showToast(errorText(error)));
          ui.render();return;
        }
        if(adminOAuthPending){
          const email=String(session.user.email||'');
          if(email.toLowerCase()!=='mhtdwn70@gmail.com'){await client.auth.signOut();localStorage.removeItem('orood_admin_oauth_pending');adminOAuthPending=false;state.view='admin-login';ui.render();setTimeout(()=>showToast(`غير مصرح لك بدخول لوحة الإدارة: ${email||'بريد غير متاح'}`),0);return;}
          const {data:allowed,error}=await isCurrentUserAdmin();
          if(error||!allowed){await client.auth.signOut();localStorage.removeItem('orood_admin_oauth_pending');adminOAuthPending=false;state.view='admin-login';ui.render();setTimeout(()=>showToast(error?`تعذر التحقق من صلاحية الأدمن عبر Supabase RPC: ${error.message}`:`Supabase رفض الصلاحية: is_admin أعاد ${JSON.stringify(allowed)} لحساب ${email}`),0);return;}
          auth={role:'admin',user:session.user,profile:{id:session.user.id,name:session.user.user_metadata?.full_name||email,email,role:'admin',is_active:true},storeId:null,demo:false};localStorage.removeItem('orood_admin_oauth_pending');adminOAuthPending=false;state.view='admin';void (async()=>{await loadPublicData();await refreshPending();ui.render();})().catch(error=>showToast(errorText(error)));return;
        }
        if(merchantOAuthPending){
          const {data:existingStore,error:existingStoreError}=await merchantStore(session.user.id);
          if(existingStoreError)throw existingStoreError;
          if(existingStore){
            auth={role:'merchant',user:session.user,profile:{id:session.user.id,name:existingStore.owner_name||existingStore.name,email:session.user.email,role:'merchant',is_active:true},storeId:existingStore.id,demo:false};
        await loadPublicData();if(existingStore.approval_status==='approved')await loadMerchantWorkspace();persistMerchantSession();enterMerchantState();
            localStorage.removeItem('orood_merchant_oauth_pending');merchantOAuthPending=false;if(validExplicitView==='customer'){state.view=customerProfile?'customer':'customer-profile';return;}return;
          }
          auth.user=session.user;auth.profile={id:session.user.id,name:session.user.user_metadata?.full_name||session.user.email,role:'merchant',is_active:true};
          signupDraft={email:session.user.email,ownerName:session.user.user_metadata?.full_name||'',phone:session.user.user_metadata?.phone_or_username||''};
          state.view='merchant-signup';return;
        }
        const profile=await fetchProfile();
        auth.user=session.user; auth.profile=profile;
        if(profile.role==='admin'&&String(session.user.email||'').toLowerCase()!=='mhtdwn70@gmail.com'){await signOut();throw new Error('غير مصرح لك بدخول لوحة الإدارة');}
        if (profile.role==='merchant') { await loadPublicData(); await loadMerchantWorkspace(); persistMerchantSession(); enterMerchantState(); }
        else if (profile.role==='admin') { await loadPublicData(); await refreshPending(); state.view=isAdminRoute()?'admin':'welcome'; }
        else { state.view=customerProfile?'customer':'customer-profile'; }
      } else if (!signupDraft && !returningUser) { state.view='welcome'; }
      if (state.view === 'customer') await loadPublicData();
    } catch (error) {
      console.warn('Supabase session setup failed:',error);
      if (!signupDraft && !returningUser) state.view='welcome';
    }
    if(isAdminRoute()&&auth.role!=='admin') state.view='admin-login';
  }

  document.addEventListener('pointerdown',event=>{const fab=event.target.closest('.chat-fab');if(!fab)return;chatDragOrigin={x:event.clientX,y:event.clientY,left:fab.getBoundingClientRect().left,top:fab.getBoundingClientRect().top,fab};chatDragMoved=false;fab.setPointerCapture?.(event.pointerId);},{passive:true});
  document.addEventListener('pointermove',event=>{if(!chatDragOrigin)return;const dx=event.clientX-chatDragOrigin.x,dy=event.clientY-chatDragOrigin.y;if(Math.hypot(dx,dy)<5)return;chatDragMoved=true;const fab=chatDragOrigin.fab,left=Math.max(4,Math.min(innerWidth-fab.offsetWidth-4,chatDragOrigin.left+dx)),top=Math.max(4,Math.min(innerHeight-fab.offsetHeight-4,chatDragOrigin.top+dy));fab.style.left=left+'px';fab.style.top=top+'px';fab.style.right='auto';fab.style.bottom='auto';},{passive:true});
  document.addEventListener('pointerup',()=>{if(!chatDragOrigin)return;if(chatDragMoved){const r=chatDragOrigin.fab.getBoundingClientRect();localStorage.setItem('orood_chat_fab_position',JSON.stringify({left:r.left,top:r.top}));setTimeout(()=>{chatDragMoved=false;},400);}chatDragOrigin=null;},{passive:true});
  document.addEventListener('submit',onSubmit,true);
  document.addEventListener('click',onClick,false);
  document.addEventListener('change',onChange,true);
  document.addEventListener('input',onInput,true);
  document.addEventListener('change',onImageChange,true);
  installUnifiedStorageSync();
  setInterval(()=>document.querySelectorAll('[data-countdown]').forEach(el=>{el.textContent=formatRemaining(el.dataset.expiry)}),1000);
  setInterval(()=>{ if (state.view === 'customer') rotatePromo(true); },5000);
  document.addEventListener('pointerdown',event=>{if(event.target.closest('.hero'))bannerPointerX=event.clientX;},{passive:true});
  document.addEventListener('pointerup',event=>{if(bannerPointerX===null)return;const delta=event.clientX-bannerPointerX;bannerPointerX=null;if(Math.abs(delta)>42&&state.view==='customer'){suppressBannerClick=true;rotatePromo(delta<0);setTimeout(()=>{suppressBannerClick=false;},500);}},{passive:true});
  await bootstrap();
  if(validExplicitView==='customer'&&auth.role==='merchant'){state.view=customerProfile?'customer':'customer-profile';}
  else if(validExplicitView==='merchant'&&auth.role==='merchant')enterMerchantState();
  if(validExplicitView){const url=new URL(location.href);url.searchParams.delete('view');history.replaceState({},document.title,url.pathname+url.search+url.hash);}
  ui.render();
  const authClient=await createSupabaseClient().catch(()=>null);
  authClient?.auth.onAuthStateChange((event,nextSession)=>{if(event==='SIGNED_IN'&&nextSession){void bootstrap().then(()=>ui.render()).catch(error=>showToast(errorText(error)));}if(event==='SIGNED_OUT'){auth={role:null,user:null,profile:null,storeId:null,demo:false};localStorage.removeItem('orood_merchant_oauth_pending');localStorage.removeItem('orood_admin_oauth_pending');merchantOAuthPending=false;adminOAuthPending=false;if(isAdminRoute())state.view='admin-login';else state.view='welcome';ui.render();}});
  await startRealtimeSync();
  window.addEventListener('hashchange',()=>{if(isAdminRoute()){state.view=auth.role==='admin'?'admin':'admin-login';ui.render();if(auth.role==='admin')void refreshPending().then(()=>ui.render());}});
  window.addEventListener('popstate',()=>{if(isAdminRoute()&&auth.role!=='admin'){state.view='admin-login';ui.render();}});

  if(shouldShowSplash&&['welcome','customer','customer-profile'].includes(state.view)){splashNextView='welcome';state.view='splash';ui.render();}
}
