import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const [source, destination] = process.argv.slice(2);
if (!source || !destination || resolve(source) === resolve(destination)) {
  throw new Error('Provide separate input and output paths for the Partner Link product page.');
}

let page = readFileSync(source, 'utf8');
function replaceOnce(before, after) {
  const first = page.indexOf(before);
  if (first < 0 || page.indexOf(before, first + before.length) >= 0) {
    throw new Error('Partner Link page differs from the reviewed version: ' + before);
  }
  page = page.replace(before, after);
}

replaceOnce('初期費用無料・月額3,980円（税込）で提供予定です。', '初期費用無料・月額3,980円（税込）です。初回対象者は30日間無料です。');
replaceOnce('1契約あたり・予定', '1契約あたり');
replaceOnce(
  '<p><a href="/products/partner-link/legal#seller">Partner Linkの販売条件を確認する</a>',
  '<p><a href="/products/partner-link/account.html" style="display:inline-flex;align-items:center;min-height:48px;padding:10px 18px;border-radius:8px;background:#146b60;color:#fff;font-weight:700">Partner Linkに申し込む</a></p>\n' +
    '<p><a href="/products/partner-link/legal#seller">Partner Linkの販売条件を確認する</a>'
);
writeFileSync(destination, page, { flag: 'wx' });
