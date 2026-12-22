// Rebuilds renderer/logos from open icon sets. Only needed to add or change a
// logo; the results are committed. In an empty folder run:
//   npm i @iconify-json/logos @iconify-json/simple-icons @iconify-json/vscode-icons @lobehub/icons-static-svg
// then: node <desk>/scripts/make-logos.js <that folder>
'use strict';
const fs = require('fs');
const path = require('path');
const mods = path.join(path.resolve(process.argv[2] || '.'), 'node_modules');
const out = path.join(__dirname, '..', 'renderer', 'logos');
const LOGOS = {
  claude: 'simple-icons/claude#fff', chatgpt: 'logos/openai-icon', grok: 'logos/grok-icon#fff',
  outlook: 'vscode-icons/file-type-outlook', gmail: 'logos/google-gmail', gcal: 'logos/google-calendar', whatsapp: 'simple-icons/whatsapp#fff',
  messages: 'simple-icons/imessage#34c759', linkedin: 'logos/linkedin-icon', searchconsole: 'logos/google-search-console',
  cloudflare: 'logos/cloudflare-icon', drive: 'logos/google-drive', powerpoint: 'vscode-icons/file-type-powerpoint', excel: 'vscode-icons/file-type-excel',
  chrome: 'logos/chrome', music: 'simple-icons/applemusic#fa2d48', podcasts: 'simple-icons/applepodcasts#9b44e0',
  teams: 'logos/microsoft-teams', notion: 'logos/notion-icon', slack: 'logos/slack-icon', github: 'logos/github-icon', figma: 'logos/figma',
  shopify: 'logos/shopify', stripe: 'simple-icons/stripe#fff', xero: 'logos/xero', dropbox: 'logos/dropbox', hubspot: 'simple-icons/hubspot#fff',
  linear: 'logos/linear-icon', gemini: 'logos/google-gemini', perplexity: 'logos/perplexity-icon', youtube: 'logos/youtube-icon',
  analytics: 'logos/google-analytics', meet: 'logos/google-meet', google: 'logos/google-icon', posthog: 'logos/posthog-icon',
  spotify: 'logos/spotify-icon', x: 'logos/x', instagram: 'simple-icons/instagram#fff', facebook: 'simple-icons/facebook#0866ff',
};
fs.mkdirSync(out, { recursive: true });
for (const [name, from] of Object.entries(LOGOS)) {
  const [, set, key, colour] = from.match(/^([\w-]+)\/([\w-]+)(#\w+)?$/);
  const data = JSON.parse(fs.readFileSync(path.join(mods, '@iconify-json', set, 'icons.json'), 'utf8'));
  const icon = data.icons[key];
  if (!icon) { console.error('No such logo:', from); process.exitCode = 1; continue; }
  const w = icon.width || data.width || 16, h = icon.height || data.height || 16;
  fs.writeFileSync(path.join(out, `${name}.svg`), `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="${icon.left || 0} ${icon.top || 0} ${w} ${h}" color="${colour || '#000'}"${colour ? ' fill="currentColor"' : ''}>${colour ? icon.body.replace(/fill="(?:#000|black|#0f0f0f)"/gi, 'fill="currentColor"') : icon.body}</svg>\n`);
}
