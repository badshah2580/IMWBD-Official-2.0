/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-afac4cd2'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "pwa-maskable-512x512.png",
    "revision": "0b4c11ca90a7cd2778558cee5f7558de"
  }, {
    "url": "pwa-512x512.png",
    "revision": "8994bc0bf46e52640320ff6a40e845ca"
  }, {
    "url": "pwa-192x192.png",
    "revision": "9346b9b1e5e419d3f4071d2874dcf513"
  }, {
    "url": "logo.svg",
    "revision": "b691e86a194d66f3efa21e113dcd5f73"
  }, {
    "url": "index.html",
    "revision": "dcbd8974b051e0208ee1c406b19c1f6a"
  }, {
    "url": "icon.svg",
    "revision": "726659f5f876d89af377ebdc139dac25"
  }, {
    "url": "favicon.png",
    "revision": "9346b9b1e5e419d3f4071d2874dcf513"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "96492b75b9b18a5c40c2e0c895d49a2b"
  }, {
    "url": "assets/index-CEtnuTTn.js",
    "revision": null
  }, {
    "url": "assets/index-C-yWtZCo.css",
    "revision": null
  }, {
    "url": "assets/aistudio/theme_d9c030e4.js",
    "revision": null
  }, {
    "url": "assets/aistudio/sw_eaba8bc4.js",
    "revision": null
  }, {
    "url": "assets/aistudio/style_c915943f.css",
    "revision": null
  }, {
    "url": "assets/aistudio/screenshot_2ae6fb3b.png",
    "revision": null
  }, {
    "url": "assets/aistudio/pwa_dbf46e70.js",
    "revision": null
  }, {
    "url": "assets/aistudio/pwa-512_7e117c31.png",
    "revision": null
  }, {
    "url": "assets/aistudio/pwa-192_e3790501.png",
    "revision": null
  }, {
    "url": "assets/aistudio/motion_7d015936.css",
    "revision": null
  }, {
    "url": "assets/aistudio/motion_12c18c6d.js",
    "revision": null
  }, {
    "url": "assets/aistudio/imwbd-icon-192_d1620ad1.png",
    "revision": null
  }, {
    "url": "assets/aistudio/cc_f27107a8.css",
    "revision": null
  }, {
    "url": "assets/aistudio/cc_7fdb698a.js",
    "revision": null
  }, {
    "url": "assets/aistudio/app_b788a8a4.js",
    "revision": null
  }, {
    "url": "assets/aistudio/app_50f2e3ec.css",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "96492b75b9b18a5c40c2e0c895d49a2b"
  }, {
    "url": "favicon.png",
    "revision": "9346b9b1e5e419d3f4071d2874dcf513"
  }, {
    "url": "logo.svg",
    "revision": "b691e86a194d66f3efa21e113dcd5f73"
  }, {
    "url": "pwa-192x192.png",
    "revision": "9346b9b1e5e419d3f4071d2874dcf513"
  }, {
    "url": "pwa-512x512.png",
    "revision": "8994bc0bf46e52640320ff6a40e845ca"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "0b4c11ca90a7cd2778558cee5f7558de"
  }, {
    "url": "manifest.webmanifest",
    "revision": "ef811db05af5898b803e497ae7a775e1"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html"), {
    denylist: [/^\/api\//]
  }));
  workbox.registerRoute(/^https:\/\/fonts\.googleapis\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));
