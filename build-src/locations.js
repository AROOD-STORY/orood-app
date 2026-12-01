const locationGroups = [
  {
    id: 'fuwah', name: 'فوه', center: [14.487360, 49.044270],
    districts: ['فوه القديمة','فوه المساكن','فوه الإنشاءات','فوه المستقبل','فوه المتضررين','فوه ابن سينا','فوه الإمام الشافعي','فوه حي بلفقيه','فوه 40 شقة','فوه 196 شقة','فوه الطويلة','فوه جول الرماية','فوه حلة','فوه الخمر','فوه ربوة المهندسين','فوه حي الرحمة']
  },
  {
    id: 'dis', name: 'الديس', center: [14.536800, 49.130000],
    districts: ['الديس','الديس الغويزي','الديس شعب البادية','الديس البقرين','الديس 14 أكتوبر','الديس حي الشهداء','الديس حي الشيشان','الديس حارة باسويد','الديس جول الشفاء','الديس شعب الغليلة','الديس حي المنورة']
  },
  {
    id: 'sharj', name: 'الشرج', center: [14.532500, 49.123500],
    districts: ['الشرج','الشرج حي العمال','الشرج حي المنقد','الشرج حي باعبود','الشرج حي الكود','الشرج وسط البلد']
  },
  {
    id: 'old-mukalla', name: 'المكلا القديمة', center: [14.529500, 49.120000],
    districts: ['البلاد','حي الشهيد','حي الصيادين','الحارة','حي السلام','سكة يعقوب','العيقة']
  },
  {
    id: 'khalf', name: 'خلف', center: [14.538000, 49.157000],
    districts: ['خلف','خلف الميناء','خلف كورنيش المحضار','خلف الربوة','خلف عمائر الصالح','خلف المنطقة الصناعية']
  },
  {
    id: 'buwaish', name: 'بويش', center: [14.571000, 49.195000],
    districts: ['بويش','بويش روكب','بويش العيص','بويش جول مسحة','بويش فلك','بويش الحرشيات']
  },
  {
    id: 'other', name: 'مناطق أخرى', center: [14.535000, 49.145000],
    districts: ['الغار الأحمر','بلقيس','منطقة الستين','الستين حي باجرش','الستين الهاف مون','حي السدد','حي سقم','القارة الحمراء']
  }
];

// Neighborhood centers are approximate fallbacks; GPS coordinates replace them when available.
const neighborhoodOffsets = [
  [0,0],[0.002,0.002],[-0.002,0.003],[0.003,-0.002],[-0.003,-0.002],[0.004,0.001],
  [-0.004,0.001],[0.001,0.005],[0.005,0],[0,-0.005],[-0.005,0.004],[0.004,-0.005],
  [-0.004,-0.004],[0.006,0.003],[-0.006,-0.001],[0.002,-0.006]
];

export const locations = locationGroups.map(group => ({
  id: group.id,
  name: group.name,
  districts: group.districts.map((name, index) => {
    const offset = neighborhoodOffsets[index % neighborhoodOffsets.length];
    return { name, lat: Number((group.center[0] + offset[0]).toFixed(6)), lng: Number((group.center[1] + offset[1]).toFixed(6)), approximate: true };
  })
}));

export const locationOptions = locations.flatMap(region =>
  region.districts.map(district => ({ ...district, regionId: region.id, regionName: region.name, label: `المكلا - ${district.name}` }))
);

export const findDistrict = name => locationOptions.find(location => location.name === name || location.label === name);

export function distanceKm(from, to) {
  if (!from || !to || !Number.isFinite(Number(from.lat)) || !Number.isFinite(Number(from.lng)) || !Number.isFinite(Number(to.lat)) || !Number.isFinite(Number(to.lng))) return null;
  const rad = value => Number(value) * Math.PI / 180;
  const dLat = rad(to.lat) - rad(from.lat), dLng = rad(to.lng) - rad(from.lng);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(from.lat)) * Math.cos(rad(to.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
