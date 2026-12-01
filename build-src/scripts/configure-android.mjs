import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const manifest = resolve('android/app/src/main/AndroidManifest.xml');
let xml = await readFile(manifest, 'utf8');
const required = [
  '    <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />',
  '    <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />',
  '    <uses-permission android:name="android.permission.CAMERA" />',
  '    <uses-permission android:name="android.permission.READ_MEDIA_IMAGES" />',
  '    <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />',
  '    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="28" />',
  '    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />',
  '    <uses-feature android:name="android.hardware.location.gps" android:required="false" />',
  '    <uses-feature android:name="android.hardware.camera" android:required="false" />'
];
const names = [
  'android.permission.ACCESS_COARSE_LOCATION',
  'android.permission.ACCESS_FINE_LOCATION',
  'android.permission.CAMERA',
  'android.permission.READ_MEDIA_IMAGES',
  'android.permission.READ_EXTERNAL_STORAGE',
  'android.permission.WRITE_EXTERNAL_STORAGE',
  'android.permission.ACCESS_NETWORK_STATE',
  'android.hardware.location.gps',
  'android.hardware.camera'
];
const rootTag = xml.match(/<manifest\b[^>]*>/)?.[0];
if (!rootTag) throw new Error('Could not find the Android <manifest> tag.');

for (const name of names) {
  const escaped = name.replaceAll('.', '\\.');
  const pattern = new RegExp(`\\s*<(?:uses-permission|uses-feature)\\b[^>]*android:name="${escaped}"[^>]*/>`, 'g');
  xml = xml.replace(pattern, '');
}
xml = xml.replace(rootTag, `${rootTag}\n\n${required.join('\n')}`);
await writeFile(manifest, xml, 'utf8');
console.log('Android location and camera permissions are configured. Gallery access uses Android Photo Picker.');
