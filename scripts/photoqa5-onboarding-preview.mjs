import {mkdir, readFile, writeFile} from 'node:fs/promises';

if (process.env.CONTEXT !== 'deploy-preview') {
  throw new Error('Photo onboarding fixtures require a deploy preview');
}

const live = 'https://yzlxcfncdtojajlhihap.supabase.co';
const qa = 'https://soqsewhbmvenemviirow.supabase.co';
const template = 'products/photo-nuke-navi/app';
const destination = 'qa/photo-check-v5/signup';
const qaApp = await readFile('qa/photo-check-v5/app.js', 'utf8');
const qaKey = qaApp.match(/^const key = ("sb_publishable_[^"]+");$/m)?.[1];

if (!qaKey) throw new Error('Isolated publishable key missing');

const html = (await readFile(template + '/index.html', 'utf8'))
  .replaceAll(live, qa)
  .replace('href="../"', 'href="https://soqsewhbmvenemviirow.supabase.co/functions/v1/orxelia-product-billing-qa?product=photo-check-v5&amp;view=page"');
const app = (await readFile(template + '/app.js', 'utf8'))
  .replaceAll(live, qa)
  .replace(/^const key = "sb_publishable_[^"]+";$/m, 'const key = ' + qaKey + ';')
  .replace('orxelia-photo-nuke-navi-live', 'orxelia-photoqa5-onboarding')
  .replace('photo-nuke-navi-billing?', 'photoqa5-onboarding-checkout?')
  .replace('photo-nuke-v1', 'photo-v5-qa-1')
  .replace('cs_live_', 'cs_test_');

if (app.includes(live) || html.includes(live) || !app.includes('photoqa5-onboarding-checkout?') ||
    !app.includes(qaKey) || !app.includes('cs_test_')) {
  throw new Error('Unsafe or incomplete isolated app build');
}

await mkdir(destination, {recursive:true});
await writeFile(destination + '/index.html', html);
await writeFile(destination + '/app.js', app);
