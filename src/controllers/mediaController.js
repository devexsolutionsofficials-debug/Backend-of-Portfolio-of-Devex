import { createHash, randomUUID } from 'node:crypto';
import { HttpError } from '../helpers/http.js';

const mediaTypes = new Map([
  ['image/jpeg', { extension: 'jpg', resource: 'image' }],
  ['image/png', { extension: 'png', resource: 'image' }],
  ['image/webp', { extension: 'webp', resource: 'image' }],
  ['image/avif', { extension: 'avif', resource: 'image' }],
  ['image/heic', { extension: 'heic', resource: 'image' }],
  ['image/gif', { extension: 'gif', resource: 'image' }],
  ['video/mp4', { extension: 'mp4', resource: 'video' }],
  ['video/webm', { extension: 'webm', resource: 'video' }],
  ['video/ogg', { extension: 'ogv', resource: 'video' }],
]);

function hasValidSignature(type, bytes) {
  if (type === 'image/jpeg') return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (type === 'image/png') return bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (type === 'image/webp') return bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
  if (type === 'image/avif') return bytes.length > 12 && bytes.toString('ascii', 4, 8) === 'ftyp' && ['avif', 'avis'].includes(bytes.toString('ascii', 8, 12));
  if (type === 'image/heic') return bytes.length > 12 && bytes.toString('ascii', 4, 8) === 'ftyp' && /^(heic|heix|hevc|hevx|mif1|msf1)$/.test(bytes.toString('ascii', 8, 12));
  if (type === 'image/gif') return ['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6));
  if (type === 'video/mp4') return bytes.length > 12 && bytes.toString('ascii', 4, 8) === 'ftyp';
  if (type === 'video/webm') return bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
  return type === 'video/ogg' && bytes.toString('ascii', 0, 4) === 'OggS';
}

function cloudinarySignature(params, secret) {
  const canonical = Object.keys(params).sort().map((key) => `${key}=${params[key]}`).join('&');
  return createHash('sha1').update(`${canonical}${secret}`).digest('hex');
}

function cloudinaryFailureMessage(message = '') {
  if (/invalid signature|invalid api key|api key.*invalid|authentication/i.test(message)) {
    return 'Cloudinary rejected the credentials or signature. Confirm the cloud name, API key, and API secret belong to the same Cloudinary account, then restart the backend.';
  }
  if (/cloud[_\s-]?name|unknown cloud/i.test(message)) {
    return 'Cloudinary did not recognize the configured cloud name. Check CLOUDINARY_CLOUD_NAME in the backend environment.';
  }
  if (/file.*invalid|unsupported.*format|resource type/i.test(message)) {
    return 'Cloudinary rejected this file. Try a JPEG, PNG, WebP, AVIF, or HEIC image.';
  }
  return 'Cloudinary could not store this file. Check the backend terminal for its Cloudinary upload rejection message.';
}

function developmentCloudinaryError(message, secrets) {
  let safeMessage = String(message || 'Unknown Cloudinary error').slice(0, 240);
  secrets.filter(Boolean).forEach((secret) => { safeMessage = safeMessage.split(secret).join('[redacted]'); });
  return `Cloudinary upload failed: ${safeMessage}`;
}

export async function uploadMedia(req, res) {
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError(400, 'Choose a media file first.');
  const declaredType = req.get('content-type')?.split(';')[0].toLowerCase();
  const detectedType = [...mediaTypes.keys()].find((candidate) => hasValidSignature(candidate, req.body));
  const type = mediaTypes.has(declaredType) && hasValidSignature(declaredType, req.body) ? declaredType : detectedType;
  const media = mediaTypes.get(type);
  if (!media) throw new HttpError(415, 'This file format is unsupported or the file is invalid. Use JPEG, PNG, WebP, AVIF, HEIC, GIF, MP4, WebM, or Ogg.');
  const maxBytes = Number(process.env.MAX_MEDIA_SIZE_MB || 100) * 1024 * 1024;
  if (req.body.length > maxBytes) throw new HttpError(413, 'File exceeds the configured upload limit.');

  const cloud = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  if (!cloud || !apiKey || !apiSecret) throw new HttpError(503, 'Cloudinary is not configured on the server.');

  const slug = (req.get('x-project-slug') || 'portfolio').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 60) || 'portfolio';
  const params = {
    folder: `${process.env.CLOUDINARY_FOLDER || 'devex-portfolio'}/${slug}`,
    overwrite: 'false',
    public_id: `${Date.now()}-${randomUUID()}`,
    timestamp: String(Math.floor(Date.now() / 1000)),
  };
  const form = new FormData();
  form.set('file', new Blob([req.body], { type }), `${params.public_id}.${media.extension}`);
  form.set('api_key', apiKey);
  Object.entries(params).forEach(([key, value]) => form.set(key, value));
  form.set('signature', cloudinarySignature(params, apiSecret));

  let result;
  try {
    const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud)}/${media.resource}/upload`, {
      method: 'POST', body: form,
    });
    result = await response.json();
    if (!response.ok || !result.secure_url) {
      const providerMessage = result.error?.message || `HTTP ${response.status}`;
      console.error('Cloudinary upload rejected:', providerMessage);
      const message = process.env.NODE_ENV === 'production'
        ? cloudinaryFailureMessage(providerMessage)
        : developmentCloudinaryError(providerMessage, [apiKey, apiSecret]);
      throw new HttpError(502, message);
    }
  } catch (error) {
    if (error instanceof HttpError) throw error;
    console.error('Cloudinary request failed:', error.message);
    const message = process.env.NODE_ENV === 'production'
      ? 'Unable to reach Cloudinary.'
      : `Unable to reach Cloudinary: ${error.message}`;
    throw new HttpError(502, message);
  }
  const url = media.resource === 'image'
    ? result.secure_url.replace('/image/upload/', '/image/upload/f_auto,q_auto/')
    : result.secure_url;
  res.status(201).json({ ok: true, url, resourceType: media.resource });
}
