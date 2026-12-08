import { boot } from "quasar/wrappers";
import { watch } from "vue";
import { useHashpoolStore } from "src/stores/hashpool";
import { setEhashShareScale } from "src/js/hashu";

/**
 * hashu.me: ehash's size in TiH follows today's Hashpool day, read from the
 * mine's epoch list (kept between visits), never assumed. A boot file, not
 * App.vue, so the stores load after Pinia.
 */
export function watchEhashScale(store?: any) {
  const hashpool = useHashpoolStore(store);
  return watch(() => hashpool.ehashShareScale, setEhashShareScale, {
    immediate: true,
  });
}

export default boot(({ store }) => {
  watchEhashScale(store);
});
