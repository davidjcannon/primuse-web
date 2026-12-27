// SPDX-License-Identifier: AGPL-3.0-only
// Never register over insecure LAN HTTP or the Vite dev server.
if (import.meta.env.PROD && window.isSecureContext && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/service-worker.js', {scope:'/',updateViaCache:'none'}).catch(() => {
      // The normal web app remains usable when a browser blocks registration.
    });
  }, {once:true});
}
