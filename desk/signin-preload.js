// Runs before page scripts in every web app Desk shows. It only acts on
// Google's sign-in page, where it removes the Chrome-only userAgentData so the
// page sees a consistent Firefox browser (see main.js for why).
const { webFrame } = require('electron');

if (location.hostname === 'accounts.google.com') {
  webFrame.executeJavaScript(`
    try {
      Object.defineProperty(Navigator.prototype, 'userAgentData', { get: () => undefined, configurable: true });
    } catch (e) {}
  `);
}
