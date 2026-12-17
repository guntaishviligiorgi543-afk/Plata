const spot = '[plata:meeting:v1]';
const photo = '[plata:photo:v1]';
const plain = '[plata:text:v1]';

export function maps(address: string) {
  return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(address.trim());
}
export function encodeMessage(text: string, kind: 'spot' | 'photo' | 'text') {
  if (kind === 'spot') return spot + text;
  if (kind === 'photo') return photo + text;
  return text.startsWith('[plata:') ? plain + text : text;
}
export function content(body: string) {
  if (body.startsWith(spot) && body.slice(spot.length).trim()) {
    const address = body.slice(spot.length);
    return { label: 'Meeting spot', address, url: maps(address) };
  }
  if (body.startsWith(photo) && /^[a-f0-9-]{36}$/.test(body.slice(photo.length))) {
    return { label: 'Photo', photoId: body.slice(photo.length) };
  }
  return { label: body.startsWith(plain) ? body.slice(plain.length) : body };
}
