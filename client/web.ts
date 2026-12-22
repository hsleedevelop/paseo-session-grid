// Paseo has no plugin API for scrolling its own sidebar, so this module reads the app's DOM. It
// depends on the test IDs below; when a Paseo release renames them, the reveal button reports that
// it cannot find the workspace.

// This plugin typechecks without the DOM library. Declare only what this module uses.
interface Rect {
  top: number;
  left: number;
  right: number;
  width: number;
  height: number;
}
interface Element {
  parentElement: Element | null;
  scrollTop: number;
  clientHeight: number;
  textContent: string | null;
  getBoundingClientRect(): Rect;
  getAttribute(name: string): string | null;
  click(): void;
  scrollBy(options: { top: number; behavior: "auto" | "smooth" }): void;
  animate(frames: object[], options: { duration: number; iterations: number }): unknown;
}
declare const document: { querySelectorAll(selector: string): Iterable<Element> };
declare const window: {
  innerWidth: number;
  getComputedStyle(element: Element): { overflowY: string };
  matchMedia(query: string): { matches: boolean };
};

const SIDEBAR = "sidebar-footer";
const SIDEBAR_TOGGLE = "menu-button";
const PINNED_HEADER = "sidebar-pinned-section-header";
const WORKSPACES_HEADER = "sidebar-workspaces-section-header";
const NO_PROJECT_HEADER = "sidebar-no-project-group-header";
const PROJECT_HEADER = "sidebar-project-row-";
const STATUS_HEADER = "sidebar-status-group-";
const DISPLAY_MENU = "sidebar-display-preferences-menu";
const HOST_FILTER_PAGE = "sidebar-display-host-filter";
const HOST_FILTER_ALL = "sidebar-host-filter-all";
const OPEN_TIMEOUT_MS = 1500;
const MENU_TIMEOUT_MS = 1000;
const POLL_MS = 50;
const SCROLL_TIMEOUT_MS = 2500;
const SCROLL_POLL_MS = 100;

export interface RevealTarget {
  hostId: string;
  workspaceId: string;
  /** Null for a workspace that belongs to no project. */
  projectName: string | null;
  pinned: boolean;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** On screen. A closed sidebar stays in the DOM, hidden or moved off the side. */
function isVisible(element: Element): boolean {
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 && rect.right > 0 && rect.left < window.innerWidth;
}

function find(testId: string): Element | null {
  for (const element of document.querySelectorAll(`[data-testid=${JSON.stringify(testId)}]`)) {
    if (isVisible(element)) return element;
  }
  return null;
}

/** Presses a sidebar control and lets the list render. False when the control is not there. */
async function press(testId: string): Promise<boolean> {
  const element = find(testId);
  if (!element) return false;
  element.click();
  await wait(POLL_MS);
  return true;
}

async function unfold(headerId: string): Promise<boolean> {
  return find(headerId)?.getAttribute("aria-expanded") === "false" && (await press(headerId));
}

async function openSidebar(): Promise<boolean> {
  if (find(SIDEBAR)) return true;
  find(SIDEBAR_TOGGLE)?.click();
  let previousLeft: number | null = null;
  for (let waited = 0; waited < OPEN_TIMEOUT_MS; waited += POLL_MS) {
    await wait(POLL_MS);
    const left = find(SIDEBAR)?.getBoundingClientRect().left ?? null;
    // Two equal readings mean the slide-in has finished.
    if (left !== null && left === previousLeft) return true;
    previousLeft = left;
  }
  return false;
}

function showMoreId(headerId: string): string {
  if (headerId === NO_PROJECT_HEADER) return "sidebar-no-project-show-more";
  return headerId.startsWith(PROJECT_HEADER)
    ? headerId.replace(PROJECT_HEADER, "sidebar-project-show-more-")
    : headerId.replace(STATUS_HEADER, "sidebar-status-group-show-more-");
}

/** Headers of the groups that can hold the workspace, in sidebar order. */
function candidateGroups(target: RevealTarget): string[] {
  const groups: { id: string; matches: boolean }[] = [];
  const selector = [PROJECT_HEADER, STATUS_HEADER, NO_PROJECT_HEADER]
    .map((prefix) => `[data-testid^="${prefix}"][aria-expanded]`)
    .join(",");
  for (const element of document.querySelectorAll(selector)) {
    const id = element.getAttribute("data-testid");
    if (!id || !isVisible(element)) continue;
    // Plugins do not see Paseo's project keys, so match project groups by name. Two hosts can have
    // a project of the same name; the caller tries each. Status groups always stay candidates.
    const matches = id.startsWith(PROJECT_HEADER)
      ? target.projectName !== null && (element.textContent ?? "").includes(target.projectName)
      : id === NO_PROJECT_HEADER
        ? target.projectName === null
        : true;
    groups.push({ id, matches });
  }
  return groups.filter((group) => group.matches).map((group) => group.id);
}

/** Opens only the groups that hide the row, and folds back the ones that turn out not to. */
async function findRow(target: RevealTarget): Promise<Element | null> {
  const row = () => find(`sidebar-workspace-row-${target.hostId}:${target.workspaceId}`);
  if (row()) return row();

  const section = target.pinned ? PINNED_HEADER : WORKSPACES_HEADER;
  const sectionOpened = await unfold(section);
  if (row()) return row();

  // Pinned rows past the limit, then the list without grouping: neither has a group header.
  for (const more of ["sidebar-pinned-show-more", "sidebar-status-group-show-more-all"]) {
    if (more === "sidebar-pinned-show-more" && !target.pinned) continue;
    if (await press(more)) {
      if (row()) return row();
      await press(more);
    }
  }

  for (const header of candidateGroups(target)) {
    const headerOpened = await unfold(header);
    if (row()) return row();
    const more = showMoreId(header);
    if (await press(more)) {
      if (row()) return row();
      await press(more);
    }
    if (headerOpened) await press(header);
  }
  if (sectionOpened) await press(section);
  return null;
}

async function waitFor(testId: string): Promise<Element | null> {
  for (let waited = 0; waited < MENU_TIMEOUT_MS; waited += POLL_MS) {
    const element = find(testId);
    if (element) return element;
    await wait(POLL_MS);
  }
  return null;
}

/**
 * Adds a host to the sidebar's host filter or takes it out again, through Paseo's own display menu:
 * the plugin API can only replace the whole filter. True when it changed the filter.
 */
async function setHostInFilter(hostId: string, shown: boolean): Promise<boolean> {
  const trigger = find(DISPLAY_MENU);
  if (!trigger) return false;
  if (trigger.getAttribute("aria-expanded") !== "true") trigger.click();
  try {
    (await waitFor(HOST_FILTER_PAGE))?.click();
    const host = await waitFor(`sidebar-host-filter-${hostId}`);
    // With no filter every host shows, and pressing one would hide all the others.
    const filtering = find(HOST_FILTER_ALL)?.getAttribute("aria-checked") === "false";
    if (!host || !filtering || host.getAttribute("aria-checked") !== String(!shown)) return false;
    host.click();
    await wait(POLL_MS);
    return true;
  } finally {
    const open = find(DISPLAY_MENU);
    if (open?.getAttribute("aria-expanded") === "true") open.click();
    // The list and the closing menu both need to settle before the next search.
    await wait(200);
  }
}

function findScroller(element: Element): Element | null {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    const { overflowY } = window.getComputedStyle(parent);
    if (overflowY === "auto" || overflowY === "scroll") return parent;
  }
  return null;
}

/** Resolves once a smooth scroll stops, so the flash is not over before the row arrives. */
async function scrollSettled(scroller: Element): Promise<void> {
  let previousTop = -1;
  for (let waited = 0; waited < SCROLL_TIMEOUT_MS; waited += SCROLL_POLL_MS) {
    if (scroller.scrollTop === previousTop) return;
    previousTop = scroller.scrollTop;
    await wait(SCROLL_POLL_MS);
  }
}

/**
 * Scrolls the sidebar to a workspace and flashes its row. A host that the sidebar's host filter
 * leaves out is added to it, and `hostAdded` says so. Throws with a message for the user.
 */
export async function revealInSidebar(target: RevealTarget, flashColor: string): Promise<{ hostAdded: boolean }> {
  if (!(await openSidebar())) throw new Error("Could not open the sidebar.");
  let row = await findRow(target);
  let hostAdded = false;
  if (!row && (await setHostInFilter(target.hostId, true))) {
    row = await findRow(target);
    if (row) hostAdded = true;
    else await setHostInFilter(target.hostId, false);
  }
  if (!row) throw new Error("This workspace is not in the sidebar. Check the sidebar filters.");

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const scroller = findScroller(row);
  if (scroller) {
    const rowRect = row.getBoundingClientRect();
    const viewTop = scroller.getBoundingClientRect().top;
    const centered = rowRect.top - viewTop - (scroller.clientHeight - rowRect.height) / 2;
    // Not scrollTo: React Native Web replaces it on this element with one that ignores `top`.
    scroller.scrollBy({ top: centered, behavior: reduceMotion ? "auto" : "smooth" });
    await scrollSettled(scroller);
  }
  row.animate(
    [
      { boxShadow: "inset 0 0 0 2px transparent" },
      { boxShadow: `inset 0 0 0 2px ${flashColor}`, offset: 0.3 },
      { boxShadow: `inset 0 0 0 2px ${flashColor}`, offset: 0.7 },
      { boxShadow: "inset 0 0 0 2px transparent" },
    ],
    reduceMotion ? { duration: 1500, iterations: 1 } : { duration: 700, iterations: 2 },
  );
  return { hostAdded };
}
