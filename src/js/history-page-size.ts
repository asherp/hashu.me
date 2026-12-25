// History rows per page grow to fill the screen; never fewer than this.
export const MIN_PAGE_SIZE = 5;
// Room kept below the list for the filter button and pagination.
const FOOTER_PX = 100;
// Row height used until a real row can be measured.
const DEFAULT_ROW_PX = 56;

export function rowsThatFit(
  viewportPx: number,
  listTopPx: number,
  rowPx?: number
): number {
  const room = viewportPx - listTopPx - FOOTER_PX;
  return Math.max(MIN_PAGE_SIZE, Math.floor(room / (rowPx || DEFAULT_ROW_PX)));
}
