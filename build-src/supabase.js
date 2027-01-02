import {mediaId} from './media-id.js';
import { createClient } from '@supabase/supabase-js';

// Use only the public anon key here. Never add the service-role key to this web app.
export const supabaseConfig = {
  url: import.meta.env.VITE_SUPABASE_URL || '',
  anonKey: import.meta.env.VITE_SUPABASE_ANON_KEY || ''
};
export const MEDIA_BUCKET = 'orood-media';

export const isSupabaseConfigured = () => Boolean(supabaseConfig.url && supabaseConfig.anonKey);
let client;
export async function createSupabaseClient() {
  if (!isSupabaseConfigured()) throw new Error('أضف رابط Supabase ومفتاح anon في supabase.js.');
  client ??= createClient(supabaseConfig.url, supabaseConfig.anonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  return client;
}
export const oauthRedirectUrl = () => {
  const url = new URL(window.location.href);
  const base = url.pathname.includes('/orood-app/') ? '/orood-app/' : url.pathname.replace(/[^/]*$/, '');
  url.pathname = base + 'admin-95.html';
  url.search = ''; url.hash = '';
  return url.toString();
};

export async function registerMerchant({ email, password, name, ownerName, phone }) {
  const supabase = await createSupabaseClient();
  return supabase.auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin + window.location.pathname, data: { full_name: ownerName || name, store_name: name, phone_or_username: phone, role: 'merchant' } } });
}
export async function verifySignupOtp(email, token) {
  const supabase = await createSupabaseClient();
  return supabase.auth.verifyOtp({ email, token, type: 'email' });
}
export async function resendSignupOtp(email) {
  const supabase = await createSupabaseClient();
  return supabase.auth.resend({ type: 'signup', email });
}
export async function submitStoreApplication(application) {
  const supabase = await createSupabaseClient();
  return supabase.rpc('submit_store_application', {
    p_name: application.name,
    p_owner_name: application.ownerName || application.name,
    p_category_name: application.category,
    p_address_text: application.area,
    p_description: application.description,
    p_phone: application.phone,
    p_latitude: application.latitude,
    p_longitude: application.longitude,
    p_cover_image: application.coverImage || null
  });
}
export async function signIn(email, password) {
  const supabase = await createSupabaseClient();
  return supabase.auth.signInWithPassword({ email, password });
}
export async function signOut() {
  const supabase = await createSupabaseClient();
  return supabase.auth.signOut();
}
export async function currentProfile() {
  const supabase = await createSupabaseClient();
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) return { data: null, error: userError };
  const { data: isAdmin, error: adminError } = await supabase.rpc('is_admin');
  if (!adminError && isAdmin) return { data: { id: user.id, role: 'admin', name: user.user_metadata?.full_name || user.email, email: user.email, is_active: true }, error: null };
  const { data: store, error: storeError } = await merchantStore(user.id);
  if (storeError) return { data: null, error: storeError };
  if (store) return { data: { id: user.id, role: 'merchant', name: store.owner_name || store.name, email: store.owner_email || user.email, phone_or_username: store.phone_or_whatsapp || '', is_active: true, store }, error: null };
  return { data: { id: user.id, role: 'customer', name: user.user_metadata?.full_name || user.email, email: user.email, is_active: true }, error: null };
}
export async function isCurrentUserAdmin() {
  const supabase = await createSupabaseClient();
  return supabase.rpc('is_admin');
}
export async function merchantStore(userId) {
  const supabase = await createSupabaseClient();
  return supabase.from('stores').select('*').eq('merchant_id', userId).order('created_at', { ascending: false }).limit(1).maybeSingle();
}
export async function updateMerchantStore(storeId, changes) {
  const supabase = await createSupabaseClient();
  const advanced = ['ownerName','whatsapp','workingDays','holidays','latitude','longitude','logoUrl'].some(key => Object.prototype.hasOwnProperty.call(changes, key));
  if (advanced) {
    const payload = {
      name: changes.name ?? '', area: changes.area ?? '', ownerName: changes.ownerName ?? '',
      phone: changes.phone ?? '', whatsapp: changes.whatsapp ?? '', description: changes.description ?? '',
      category: changes.category ?? '', openTime: changes.openTime ?? '08:00', closeTime: changes.closeTime ?? '23:00',
      workingDays: changes.workingDays ?? '0,1,2,3,4,5,6', holidays: changes.holidays ?? '',
      logoUrl: changes.logoUrl ?? '', coverImage: changes.coverImage ?? '', isOpen: changes.isOpen ?? null
    };
    if (Number.isFinite(Number(changes.latitude)) && Number.isFinite(Number(changes.longitude))) {
      payload.latitude = Number(changes.latitude); payload.longitude = Number(changes.longitude);
    }
    const result = await supabase.rpc('orood_edit_store_v1', { p_id: String(storeId), p: payload });
    if (!result.error || !/function|does not exist|schema cache/i.test(result.error.message || '')) return result;
  }
  const legacy = await supabase.rpc('update_merchant_store', {
    p_store_id: String(storeId), p_name: changes.name ?? null, p_category_name: changes.category ?? null,
    p_address_text: changes.area ?? null, p_phone: changes.phone ?? null, p_description: changes.description ?? null,
    p_is_open: changes.isOpen ?? null, p_open_time: changes.openTime ?? null, p_close_time: changes.closeTime ?? null,
    p_cover_image: changes.coverImage ?? null
  });
  if (!legacy.error || !/function|does not exist|schema cache|operator does not exist/i.test(legacy.error.message || '')) return legacy;
  const row = {};
  if (changes.name !== undefined) row.name = changes.name;
  if (changes.category !== undefined) row.category_name = changes.category;
  if (changes.area !== undefined) row.address_text = changes.area;
  if (changes.phone !== undefined) { row.phone_or_whatsapp = changes.phone; row.phone = changes.phone; }
  if (changes.description !== undefined) row.description = changes.description;
  if (changes.isOpen !== undefined) row.is_open = changes.isOpen;
  if (changes.openTime !== undefined) row.open_time = changes.openTime;
  if (changes.closeTime !== undefined) row.close_time = changes.closeTime;
  if (changes.coverImage !== undefined) row.cover_image = changes.coverImage;
  if (changes.ownerName !== undefined) row.owner_name = changes.ownerName;
  if (changes.whatsapp !== undefined) row.whatsapp_number = changes.whatsapp;
  if (changes.logoUrl !== undefined) row.logo_url = changes.logoUrl;
  if (changes.latitude !== undefined) row.latitude = changes.latitude;
  if (changes.longitude !== undefined) row.longitude = changes.longitude;
  if (changes.workingDays !== undefined || changes.holidays !== undefined) row.orood_schedule_v1 = {
    days: changes.workingDays ?? '0,1,2,3,4,5,6', holidays: changes.holidays ?? ''
  };
  const direct = await supabase.from('stores').update(row).eq('id', storeId).select().single();
  return direct.error ? legacy : direct;
}
export async function updateAdminStore(storeId, changes) {
  const supabase = await createSupabaseClient();
  const row = {};
  if (changes.name !== undefined) row.name = changes.name;
  if (changes.category !== undefined) row.category_name = changes.category;
  if (changes.area !== undefined) row.address_text = changes.area;
  if (changes.description !== undefined) row.description = changes.description;
  if (changes.phone !== undefined) row.phone_or_whatsapp = changes.phone;
  if (changes.isOpen !== undefined) row.is_open = changes.isOpen;
  if (changes.openTime !== undefined) row.open_time = changes.openTime;
  if (changes.closeTime !== undefined) row.close_time = changes.closeTime;
  if (changes.coverImage !== undefined) row.cover_image = changes.coverImage;
  return supabase.from('stores').update(row).eq('id', storeId).select().single();
}
export async function deleteStoreRecord(storeId) {
  const supabase = await createSupabaseClient();
  const { data: offers } = await supabase.from('offers').select('id').eq('store_id', storeId);
  if (offers?.length) await supabase.from('offers').delete().eq('store_id', storeId);
  return supabase.from('stores').delete().eq('id', storeId);
}
export async function merchantOffers(storeId) {
  const supabase = await createSupabaseClient();
  return supabase.from('offers').select('*').eq('store_id', storeId).order('created_at', { ascending: false });
}
export async function listApprovedStores() {
  const supabase = await createSupabaseClient();
  return supabase.from('stores').select('*').eq('approval_status', 'approved').eq('is_active', true).order('created_at', { ascending: false });
}
export async function listAllStores() {
  const supabase = await createSupabaseClient();
  return supabase.from('stores').select('*').order('created_at', { ascending: false });
}
export async function listActiveOffers(admin = false) {
  const supabase = await createSupabaseClient();
  let query = supabase.from('offers').select('*').order('created_at', { ascending: false });
  if (!admin) query = query.eq('is_active', true).gt('quantity_available', 0).or('expires_at.is.null,expires_at.gt.' + new Date().toISOString());
  return query;
}
export async function listBanners(admin = false) {
  const supabase = await createSupabaseClient();
  let query = supabase.from('banners').select('*').order('sort_order', { ascending: true });
  if (!admin) query = query.eq('is_active', true).or('starts_at.is.null,starts_at.lte.' + new Date().toISOString()).or('ends_at.is.null,ends_at.gt.' + new Date().toISOString());
  return query;
}
export async function saveBannerRecord(banner) {
  const supabase = await createSupabaseClient();
  const row = { id: banner.dbId || `banner_${mediaId().replaceAll('-', '')}`, title: banner.title, subtitle: banner.description || '', description: banner.description || '', discount_percent: Number(banner.discount) || 0, old_price: banner.oldPrice || null, new_price: banner.newPrice || null,
    category_name: banner.category || '', emoji: banner.emoji || '🛍️', image: banner.imageUrl || null,
    store_id: banner.storeId || null, offer_id: banner.offerId || null, is_active: Boolean(banner.active), sort_order: Number(banner.order) || 0,
    show_price: Boolean(banner.showPrice), show_discount: banner.showDiscount !== false, price_position: banner.pricePosition || 'bottom_start',
    display_mode: banner.displayMode || 'image_only', placement: banner.placement || 'large', starts_at: banner.startsAt || null, ends_at: banner.endsAt || null, show_price: Boolean(banner.showPrice), show_discount: banner.showDiscount !== false, price_position: banner.pricePosition || 'bottom_start', discount_position: banner.discountPosition || 'top_end', text_color: banner.textColor || '#ffffff', image_fit: banner.imageFit || 'contain' };
  return banner.dbId
    ? supabase.from('banners').update(row).eq('id', banner.dbId).select().single()
    : supabase.from('banners').insert(row).select().single();
}
export async function deleteBannerRecord(id) {
  const supabase = await createSupabaseClient();
  return supabase.from('banners').delete().eq('id', id);
}
export async function uploadPublicImage(bucket, file, path) {
  const supabase = await createSupabaseClient();
  const { data, error } = await supabase.storage.from(bucket).upload(path, file, { upsert: false, contentType: file.type || 'image/jpeg' });
  if (error) return { data: null, error };
  const { data: publicData } = supabase.storage.from(bucket).getPublicUrl(data.path);
  return { data: { ...data, publicUrl: publicData.publicUrl }, error: null };
}
export async function uploadMedia(file, path) {
  return uploadPublicImage(MEDIA_BUCKET, file, path);
}
export async function deleteOfferRecord(offerId) {
  const supabase = await createSupabaseClient();
  return supabase.from('offers').delete().eq('id', offerId);
}
export async function listPendingStores() {
  const supabase = await createSupabaseClient();
  return supabase.from('stores').select('*').eq('approval_status', 'pending_review').order('created_at', { ascending: true });
}
export async function reviewStoreApplication(storeId, decision) {
  const supabase = await createSupabaseClient();
  return supabase.rpc('admin_review_store', { p_store_id: storeId, p_decision: decision });
}
export async function updateOfferQuantity(offerId, quantity) {
  const supabase = await createSupabaseClient();
  return supabase.from('offers').update({ quantity_available: quantity, is_active: quantity > 0 }).eq('id', offerId).select().single();
}
export async function publishOffer(offer) {
  const supabase = await createSupabaseClient();
  return supabase.from('offers').insert({ id: offer.id || `offer_${mediaId().replaceAll('-', '')}`, ...offer }).select().single();
}
export async function saveOfferRecord(storeId, offer) {
  const supabase = await createSupabaseClient();
  const row = { id: offer.dbId || offer.id || `offer_${mediaId().replaceAll('-', '')}`, store_id: storeId, title: offer.title, description: offer.description, category_name: offer.category || '', image: offer.imageUrl || null,
    old_price: offer.old, new_price: offer.price, discount_percent: Math.max(0, Math.min(100, Math.round((1 - offer.price / offer.old) * 100))),
    quantity_available: offer.qty, is_active: offer.qty > 0,
    expires_at: offer.expiresAt || null };
  return offer.dbId
    ? supabase.from('offers').update(row).eq('id', offer.dbId).select().single()
    : supabase.from('offers').insert(row).select().single();
}


// Additive v6 operations. Stores, offers, banners, and notifications keep their existing text IDs.
export async function listCategories(){const supabase=await createSupabaseClient();return supabase.from('categories').select('*').eq('is_active',true).order('sort_order',{ascending:true});}
export async function saveCategory(row){const supabase=await createSupabaseClient();const data={name_ar:row.name_ar,image_url:row.image_url||null,sort_order:Number(row.sort_order)||0,is_active:row.is_active!==false};const query=row.id?supabase.from('categories').update(data).eq('id',row.id):supabase.from('categories').insert(data);return query.select().single();}
export async function listRatings(storeId){const supabase=await createSupabaseClient();let query=supabase.from('store_ratings').select('id,store_id,customer_id,rating,comment,is_visible,created_at,updated_at').order('created_at',{ascending:false});if(storeId!==undefined&&storeId!==null)query=query.eq('store_id',String(storeId));return query;}
export async function saveRating(storeId,rating,comment=''){const supabase=await createSupabaseClient();const {data:{user},error:userError}=await supabase.auth.getUser();if(userError||!user)return {data:null,error:userError||new Error('يجب تسجيل الدخول لتقييم المتجر.')};return supabase.from('store_ratings').upsert({store_id:String(storeId),customer_id:user.id,rating:Number(rating),comment:String(comment).trim(),updated_at:new Date().toISOString()},{onConflict:'store_id,customer_id'}).select().single();}
export async function markNotificationRead(notificationId){const supabase=await createSupabaseClient();const {data:{user},error:userError}=await supabase.auth.getUser();if(userError||!user)return {error:userError};return supabase.from('notification_reads').upsert({notification_id:String(notificationId),user_id:user.id,read_at:new Date().toISOString()},{onConflict:'notification_id,user_id'});}
export async function listAppSettings(){const supabase=await createSupabaseClient();return supabase.from('app_settings').select('*').order('setting_key');}
export async function saveAppSetting(key,value){const supabase=await createSupabaseClient();const {data:{user}}=await supabase.auth.getUser();return supabase.from('app_settings').upsert({setting_key:key,setting_value:String(value),updated_at:new Date().toISOString(),updated_by:user?.id||null},{onConflict:'setting_key'}).select().single();}
export async function moderateRating(id,visible){const supabase=await createSupabaseClient();return supabase.from('store_ratings').update({is_visible:Boolean(visible),moderated_at:new Date().toISOString()}).eq('id',id).select().single();}
