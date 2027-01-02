// Web Crypto randomUUID is unavailable on some LAN HTTP previews.
export function mediaId(){
  if(globalThis.crypto.randomUUID)return globalThis.crypto.randomUUID();
  return Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
}
