// Service worker addition for both apps (imported by the generated sw.js).
// Tapping a notification opens the app on the page it points to
// (data.url: the operator's mine page, the wallet's redemptions): an open
// window of the app is focused (and moved to that page),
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
