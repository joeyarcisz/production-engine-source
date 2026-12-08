const PROJECT_NAVIGATION_REQUEST = "pe:project-navigation-request";

type NavigationRequest = { href: string; proceed: () => void };

/** Project controls keep their normal router behavior unless the open treatment stops it. */
export function requestProjectNavigation(href: string, navigate: (href: string) => void, target: EventTarget = window) {
  let resumed = false;
  const proceed = () => {
    if (resumed) return;
    resumed = true;
    navigate(href);
  };
  const request = new CustomEvent<NavigationRequest>(PROJECT_NAVIGATION_REQUEST, {
    cancelable: true, detail: { href, proceed },
  });
  if (target.dispatchEvent(request)) proceed();
}

export interface TreatmentHistoryNavigation extends EventTarget {
  readonly currentEntry: { key: string; id?: string } | null;
  traverseTo(key: string, options?: { info?: unknown }): { committed: Promise<unknown>; finished: Promise<unknown> };
}

interface TreatmentHistoryEvent extends Event {
  navigationType: string;
  destination: { key: string; url: string; sameDocument: boolean };
  info?: unknown;
}

interface GuardOptions {
  navigationTarget: EventTarget;
  linkTarget: EventTarget;
  currentHref: () => string;
  isDirty: () => boolean;
  confirm: () => Promise<boolean>;
  navigateLink: (href: string) => void;
  historyNavigation?: TreatmentHistoryNavigation;
  onDiscard?: () => void;
  onNavigationError?: () => void;
}

/** Scoped to a mounted treatment. It does not patch App Router or browser history. */
export function createTreatmentNavigationGuard(options: GuardOptions) {
  let active = true;
  let pending = false;
  let approvedUnload = false;
  let approvedReplay: { key: string; info: object; isCurrent: () => boolean } | null = null;

  const leavesPage = (href: string) => {
    const current = new URL(options.currentHref());
    const next = new URL(href, current);
    return next.origin !== current.origin || next.pathname !== current.pathname || next.search !== current.search;
  };

  const askToLeave = async (proceed: () => void | Promise<void>, isCurrent?: () => boolean, history = false) => {
    if (pending) return;
    const sourceHref = options.currentHref();
    pending = true;
    approvedUnload = false;
    try {
      if (await options.confirm() && active && options.currentHref() === sourceHref && (!isCurrent || isCurrent())) {
        approvedUnload = true;
        if (!history) options.onDiscard?.();
        await proceed();
      }
    } catch {
      approvedUnload = false;
      approvedReplay = null;
      if (active) options.onNavigationError?.();
    } finally { pending = false; }
  };

  const onHistory = (event: Event) => {
    const navigation = options.historyNavigation;
    const attempt = event as TreatmentHistoryEvent;
    if (!navigation || attempt.navigationType !== "traverse") return;
    if (approvedReplay && attempt.info === approvedReplay.info && attempt.destination.key === approvedReplay.key && approvedReplay.isCurrent()) {
      approvedReplay = null;
      return;
    }
    if (!options.isDirty() || event.defaultPrevented || !event.cancelable || !attempt.destination.sameDocument || !attempt.destination.key || !leavesPage(attempt.destination.url)) return;
    const source = navigation.currentEntry;
    if (!source) return;
    const sourceKey = source.key;
    const sourceId = source.id;
    const isCurrent = () => navigation.currentEntry?.key === sourceKey && navigation.currentEntry?.id === sourceId;
    // Cancel before Next receives popstate. Replaying this entry keeps the
    // browser's forward branch and Next's own traversal handling intact.
    event.preventDefault();
    void askToLeave(async () => {
      const info = {};
      approvedReplay = { key: attempt.destination.key, info, isCurrent };
      try {
        const result = navigation.traverseTo(attempt.destination.key, { info });
        await Promise.all([
          result.committed.then(() => { options.onDiscard?.(); }),
          result.finished,
        ]);
      } finally { approvedReplay = null; }
    }, isCurrent, true);
  };

  const onRequest = (event: Event) => {
    const request = event as CustomEvent<NavigationRequest>;
    if (!options.isDirty() || !leavesPage(request.detail.href)) return;
    event.preventDefault();
    void askToLeave(request.detail.proceed);
  };

  const onClick = (event: Event) => {
    const click = event as MouseEvent;
    if (!options.isDirty() || click.defaultPrevented || click.button !== 0 || click.metaKey || click.ctrlKey || click.shiftKey || click.altKey) return;
    const anchor = (click.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
    if (!anchor || (anchor.target && anchor.target !== "_self") || anchor.hasAttribute("download")) return;
    const url = new URL(anchor.href, options.currentHref());
    if (!/^https?:$/.test(url.protocol) || !leavesPage(url.href)) return;
    // Capture happens before a Next Link or a regular anchor changes the page.
    click.preventDefault();
    click.stopImmediatePropagation();
    void askToLeave(() => options.navigateLink(url.href));
  };

  const onInput = () => { approvedUnload = false; };
  options.navigationTarget.addEventListener(PROJECT_NAVIGATION_REQUEST, onRequest);
  options.linkTarget.addEventListener("click", onClick, { capture: true });
  options.linkTarget.addEventListener("input", onInput, { capture: true });
  options.historyNavigation?.addEventListener("navigate", onHistory);

  return {
    shouldWarnOnUnload: () => {
      const approved = approvedUnload;
      approvedUnload = false;
      return options.isDirty() && !approved;
    },
    dispose: () => {
      active = false;
      approvedReplay = null;
      options.navigationTarget.removeEventListener(PROJECT_NAVIGATION_REQUEST, onRequest);
      options.linkTarget.removeEventListener("click", onClick, { capture: true });
      options.linkTarget.removeEventListener("input", onInput, { capture: true });
      options.historyNavigation?.removeEventListener("navigate", onHistory);
    },
  };
}
