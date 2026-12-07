import { register } from "register-service-worker";

// The ready(), registered(), cached(), updatefound() and updated()
// events passes a ServiceWorkerRegistration instance in their arguments.
// ServiceWorkerRegistration: https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerRegistration

// hashu.me: browsers only look for a new sw.js on navigation, and an
// installed PWA can stay open for days. Look again when the app comes back
// to the foreground (at most every 10 minutes) and once an hour.
const CHECK_EVERY_MS = 60 * 60 * 1000;
const MIN_GAP_MS = 10 * 60 * 1000;

register(process.env.SERVICE_WORKER_FILE, {
  // The registrationOptions object will be passed as the second argument
  // to ServiceWorkerContainer.register()
  // https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerContainer/register#Parameter

  // registrationOptions: { scope: './' },

  ready(/* registration */) {
    // console.log('Service worker is active.')
  },

  registered(registration) {
    let last = Date.now();
    const check = () => {
      last = Date.now();
      registration.update().catch(() => {});
    };
    setInterval(check, CHECK_EVERY_MS);
    document.addEventListener("visibilitychange", () => {
      if (
        document.visibilityState === "visible" &&
        Date.now() - last > MIN_GAP_MS
      )
        check();
    });
  },

  cached(/* registration */) {
    // console.log('Content has been cached for offline use.')
  },

  updatefound(/* registration */) {
    // console.log('New content is downloading.')
  },

  updated(/* registration */) {
    // hashu.me: the new build is installed (skipWaiting); src/js/app-version.ts
    // offers a reload.
    window.dispatchEvent(new CustomEvent("hashu-update-ready"));
  },

  offline() {
    // console.log('No internet connection found. App is running in offline mode.')
  },

  error(/* err */) {
    // console.error('Error during service worker registration:', err)
  },
});
