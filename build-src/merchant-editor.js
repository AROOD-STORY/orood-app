const weekdays = ['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'];
export function isTrading(s, now = new Date()) {
  if (!s?.isOpen) return false;
  // Yemen observes UTC+3 year-round. Overnight shifts belong to their starting day.
  const d = new Date(now.getTime()+10800000);
  const time = d.toISOString().slice(11,16);
  const a = s.openTime || '08:00', b = s.closeTime || '23:00';
  const holidays = (s.holidays || '').split(',');
  if (holidays.includes(d.toISOString().slice(0,10))) return false;
  if (a > b && time < b) d.setUTCDate(d.getUTCDate()-1);
  if (holidays.includes(d.toISOString().slice(0,10))) return false;
  if (s.workingDays != null && !s.workingDays.split(',').includes(String(d.getUTCDay()))) return false;
  return a===b || (a<b ? time>=a && time<b : time>=a || time<b);
}

export function editMerchant(s, {openModal, escapeHtml:e, categories, upload, gps, save}) {
  const advanced = s.hasSettingsV1;
  const days = (s.workingDays ?? '0,1,2,3,4,5,6').split(',');
  const input = (key,label,type='text',attr='') =>
    `<label>${label}<input name="${key}" type="${type}" value="${e(s[key])}" ${attr}></label>`;
  const media = (key,label) => `<div class="ms-media">
    <img alt="" ${s[key]?`src="${e(s[key])}"`:'hidden'}>
    <label>${label}<input name="${key}" type="file" accept="image/png,image/jpeg,image/webp"></label>
    <button type="button">إزالة</button></div>`;
  const options = [...new Set([s.category,...categories.slice(1)])].filter(Boolean);
  const formMarkup = `<form id="orood-editor" dir="rtl">
    <h3>بيانات المتجر</h3>
    ${input('name','اسم المتجر','text','required maxlength="100"')}
    ${advanced?input('ownerName','اسم صاحب المتجر','text','maxlength="100"'):''}
    ${input('phone','رقم التواصل','tel','dir="ltr" maxlength="24"')}
    ${advanced?input('whatsapp','رقم واتساب مستقل (اختياري)','tel','dir="ltr" maxlength="24"'):''}
    <label>الفئة<select name="category">${options.map(c=>`<option>${e(c)}</option>`).join('')}</select></label>
    <label>وصف المتجر<textarea name="description" maxlength="1200">${e(s.description)}</textarea></label>
    ${input('area','العنوان والحي','text','required maxlength="250"')}
    ${advanced?`<div class="ms-location"><div id="ms-map" class="map-canvas" dir="ltr"></div>
      <button type="button" id="ms-gps">تحديد موقعي الحالي</button>
      <output id="ms-point"></output></div>`:'<small>تتوفر خيارات الموقع والشعار والإجازات بعد تحديث قاعدة البيانات.</small>'}
    <h3>أوقات الدوام بتوقيت اليمن</h3>
    <div class="ms-times">${input('openTime','الفتح','time','required')}${input('closeTime','الإغلاق','time','required')}</div>
    <small>تساوي الوقتين يعني العمل طوال اليوم. يمكنك إغلاق المتجر مؤقتاً من لوحة التاجر.</small>
    ${advanced?`<fieldset><legend>أيام العمل</legend>${weekdays.map((day,i)=>`<label><input type="checkbox" name="wd" value="${i}" ${days.includes(String(i))?'checked':''}>${day}</label>`).join('')}</fieldset>
      <label>تاريخ الإجازة<input type="date" id="ms-date"></label>
      <button type="button" id="ms-add">إضافة إجازة</button><div id="ms-dates"></div>`:''}
    <h3>صور المتجر</h3>${advanced?media('logoUrl','شعار المتجر'):''}${media('coverImage','صورة الغلاف')}
    <output role="alert"></output></form>`;
  openModal('إعدادات المتجر', formMarkup, submit);
  const f=document.querySelector('#orood-editor');
  const el=k=>f.elements.namedItem(k);
  const msg=f.querySelector('[role=alert]');
  const fail=t=>{msg.textContent=t;msg.scrollIntoView({block:'nearest'});return false};
  f.onsubmit=ev=>{ev.preventDefault();document.querySelector('#modalSave')?.click()};
  const files = new Map(), holidays = new Set((s.holidays||'').split(',').filter(Boolean));
  let map, pin, point, busy=false;
  for(const block of f.querySelectorAll('.ms-media')){
    const field=block.querySelector('input'), preview=block.querySelector('img');
    const entry={url:null, remove:false, field};
    files.set(field.name,entry);
    field.onchange=()=>{
      const file=field.files[0];
      if(!file)return;
      if(!/^image\/(png|jpeg|webp)$/.test(file.type)||file.size>5242880){
        field.value='';preview.hidden=!s[field.name]||entry.remove;
        preview.src=s[field.name]||'';
        return fail('اختر صورة PNG أو JPEG أو WebP حتى 5 ميجابايت.');
      }
      if(entry.url)URL.revokeObjectURL(entry.url);
      entry.url=URL.createObjectURL(file);entry.remove=false;
      preview.src=entry.url;preview.hidden=false;msg.textContent='';
    };
    block.querySelector('button').onclick=()=>{
      field.value='';entry.remove=true;preview.hidden=true;preview.removeAttribute('src');
    };
  }
  if(advanced){
    const draw=()=>{
      const box=f.querySelector('#ms-dates');box.replaceChildren();
      for(const d of [...holidays].sort()){
        const b=document.createElement('button');b.type='button';b.textContent=d+' ×';
        b.onclick=()=>{holidays.delete(d);draw()};box.append(b);
      }
    };
    draw();
    f.querySelector('#ms-add').onclick=()=>{
      const date=f.querySelector('#ms-date');
      if(date.value){holidays.add(date.value);date.value='';draw()}
    };
    const out=f.querySelector('#ms-point');
    const setPoint=({lat,lng})=>{
      if(!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180)return;
      point={lat,lng};out.textContent=`${lat.toFixed(6)}, ${lng.toFixed(6)}`;
      if(map){
        if(!pin){pin=window.L.marker(point,{draggable:true}).addTo(map);pin.on('dragend',()=>setPoint(pin.getLatLng()))}
        pin.setLatLng(point);
      }
    };
    out.textContent='اضغط على الخريطة لاختيار موقع المتجر';
    if(s.latitude!=null&&s.longitude!=null)setPoint({lat:+s.latitude,lng:+s.longitude});
    f.querySelector('#ms-gps').onclick=async()=>{
      try{const p=await gps();if(f.isConnected){setPoint(p);map?.setView(point,16)}}
      catch{out.textContent='تعذر تحديد الموقع تلقائياً. اختر نقطة على الخريطة.'}
    };
    requestAnimationFrame(()=>{
      if(!f.isConnected)return;
      const box=f.querySelector('#ms-map');
      if(!window.L){box.textContent='تعذر تحميل الخريطة. سيبقى الموقع المحفوظ.';return}
      map=window.L.map(box).setView(point||[14.54,49.13],14);
      window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'}).addTo(map);
      if(point)setPoint(point);
      map.on('click',ev=>setPoint(ev.latlng));
      setTimeout(()=>{if(f.isConnected)map.invalidateSize()},300);
    });
  }
  const watch=new MutationObserver(()=>{
    if(f.isConnected)return;
    watch.disconnect();map?.remove();
    for(const v of files.values())if(v.url)URL.revokeObjectURL(v.url);
  });
  watch.observe(document.querySelector('#modalRoot'),{childList:true,subtree:true});
  async function submit(){
    if(busy||!f.reportValidity())return false;
    const changes={};
    for(const k of ['name','area','phone','description','category','openTime','closeTime','ownerName','whatsapp']){
      if(el(k))changes[k]=el(k).value.trim();
    }
    if(!changes.name||!changes.area)return fail('أكمل الاسم والعنوان.');
    for(const n of [changes.phone,changes.whatsapp])if(n&&!/^\+?[0-9]{7,15}$/.test(n.replace(/[\s()-]/g,'')))return fail('راجع رقم التواصل وواتساب.');
    if(advanced){
      changes.workingDays=[...f.querySelectorAll('[name=wd]:checked')].map(c=>c.value).join(',');
      if(!changes.workingDays)return fail('اختر يوم عمل واحداً على الأقل.');
      if(f.querySelector('#ms-date').value)return fail('اضغط إضافة إجازة أو امسح التاريخ قبل الحفظ.');
      changes.holidays=[...holidays].sort().join(',');
      if(point)Object.assign(changes,{latitude:point.lat,longitude:point.lng});
    }
    busy=true;
    try{
      for(const [k,v] of files){
        const file=v.field.files[0];
        if(v.remove)changes[k]='';
        else if(file){
          if(v.sent!==file){v.link=await upload(file,s.id,k==='logoUrl'?'logo':'cover');v.sent=file}
          changes[k]=v.link;
        }
      }
      if(!f.isConnected)return false;
      await save(s,changes);return true;
    }catch{ return fail('تعذر حفظ الإعدادات. تحقق من الاتصال والصور وصلاحية التعديل ثم أعد المحاولة.') }
    finally{busy=false}
  }
}
