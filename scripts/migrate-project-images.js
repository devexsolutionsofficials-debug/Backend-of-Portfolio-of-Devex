import 'dotenv/config';
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDirectory = fileURLToPath(new URL('.', import.meta.url));
const assetsDirectory = resolve(scriptDirectory, '../../devex/client/src/assets/projects');
const manifestPath = resolve(scriptDirectory, '../../devex/client/src/data/cloudinary-assets.json');
const cloud = process.env.CLOUDINARY_CLOUD_NAME;
const apiKey = process.env.CLOUDINARY_API_KEY;
const apiSecret = process.env.CLOUDINARY_API_SECRET;
const folder = `${process.env.CLOUDINARY_FOLDER || 'devex-portfolio'}/projects`;

function sign(params) {
  const value = Object.keys(params).sort().map((key) => `${key}=${params[key]}`).join('&');
  return createHash('sha1').update(`${value}${apiSecret}`).digest('hex');
}

async function uploadImage(file) {
  const source = await readFile(join(assetsDirectory, file));
  const publicId = basename(file, extname(file));
  const params = { folder, overwrite: 'true', public_id: publicId, timestamp: String(Math.floor(Date.now() / 1000)) };
  const form = new FormData();
  form.set('file', new Blob([source], { type: 'image/webp' }), file);
  form.set('api_key', apiKey);
  Object.entries(params).forEach(([key, value]) => form.set(key, value));
  form.set('signature', sign(params));

  const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud)}/image/upload`, { method: 'POST', body: form });
  const result = await response.json();
  if (!response.ok || !result.secure_url) throw new Error(`${file}: ${result.error?.message || response.status}`);
  return result.secure_url.replace('/image/upload/', '/image/upload/f_auto,q_auto/');
}

if (!cloud || !apiKey || !apiSecret) throw new Error('Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET first.');
const files = (await readdir(assetsDirectory)).filter((file) => extname(file).toLowerCase() === '.webp');
const manifest = {};
for (const file of files) {
  manifest[file] = await uploadImage(file);
  console.log(`Uploaded ${file}`);
}
await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
console.log(`Wrote ${Object.keys(manifest).length} Cloudinary URLs to the frontend manifest.`);
