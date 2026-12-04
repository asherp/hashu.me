// Hashu Operator service worker addition (imported by the generated sw.js).
// Tapping an alert notification opens the app on the mine it is about:
// an open window of the app is focused (and moved to that mine's page),
// otherwise a new one is opened.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = (event.notification.data && event.notification.data.url) || "/";
  const target = new URL(path, self.location.origin).href;
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((windows) => {
        const open = windows.find(
          (w) => new URL(w.url).origin === self.location.origin
        );
        if (!open) return self.clients.openWindow(target);
        return Promise.resolve(open.focus()).then((w) => {
          const win = w || open;
          if (win.url !== target && win.navigate) return win.navigate(target);
          return win;
        });
      })
  );
});
