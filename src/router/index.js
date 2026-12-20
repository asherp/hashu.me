import { route } from "quasar/wrappers";
import {
  createRouter,
  createMemoryHistory,
  createWebHistory,
  createWebHashHistory,
} from "vue-router";
import routes from "./routes";
import {
  clearStaleChunkReload,
  isStaleChunkError,
  reloadForStaleChunk,
} from "src/js/stale-chunk";

/*
 * If not building with SSR mode, you can
 * directly export the Router instantiation;
 *
 * The function below can be async too; either use
 * async/await or return a Promise which resolves
 * with the Router instance.
 */

export default route(function (/* { store, ssrContext } */) {
  const createHistory = process.env.SERVER
    ? createMemoryHistory
    : process.env.VUE_ROUTER_MODE === "history"
    ? createWebHistory
    : createWebHashHistory;

  const Router = createRouter({
    scrollBehavior: () => ({ left: 0, top: 0 }),
    routes,

    // Leave this as is and make changes in quasar.conf.js instead!
    // quasar.conf.js -> build -> vueRouterMode
    // quasar.conf.js -> build -> publicPath
    history: createHistory(process.env.VUE_ROUTER_BASE),
  });

  // After a wallet update a page not yet opened can't load its old chunk:
  // open it with a fresh load instead of doing nothing.
  if (typeof window !== "undefined") {
    Router.onError((err, to) => {
      if (isStaleChunkError(err)) {
        reloadForStaleChunk(Router.resolve(to).href);
      }
    });
    Router.afterEach(() => clearStaleChunkReload());
  }

  return Router;
});
