"use client";

/**
 * Binder chrome for the project shell. Desktop: three rings in the left margin
 * and divider tabs down the page's fore-edge, with a Contents index. Phone: a
 * spiral binding under the header and divider tabs as the footer, with a
 * divider-stack index. Ported from the approved mockups; nothing inside the
 * pages changes, this only draws in the margins the shell leaves them.
 */

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import styles from "./ProjectBinder.module.css";
import { BINDER_PHASES, SECTION_NUMBER, binderActiveTab, binderHref } from "./projectBinderSections";

function useActiveTab(projectId: string): string | null {
  const pathname = usePathname() ?? "";
  const params = useSearchParams();
  return binderActiveTab(projectId, pathname, params?.get("tab") ?? null);
}

function useHeadBottom() {
  useEffect(() => {
    const head = document.querySelector<HTMLElement>(".project-shell > .sticky");
    if (!head) return;
    const set = () => {
      const root = document.documentElement.style;
      root.setProperty("--binder-top", `${head.offsetHeight}px`);
      root.setProperty("--binder-head-bottom", `${Math.round(head.getBoundingClientRect().bottom)}px`);
    };
    set();
    const ro = new ResizeObserver(set);
    ro.observe(head);
    window.addEventListener("scroll", set, { passive: true, capture: true });
    return () => {
      ro.disconnect();
      window.removeEventListener("scroll", set, { capture: true });
    };
  }, []);
}

function useEscape(open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, close]);
}

function IndexIcon({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      <path d="M1 2.5h10M1 6h10M1 9.5h10" />
    </svg>
  );
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Desktop: rings, the fore-edge, the divider rail and the Contents index. */
export function BinderDesk({ projectId, title }: { projectId: string; title: string }) {
  const active = useActiveTab(projectId);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const panelRef = useRef<HTMLDivElement>(null);
  const idxRef = useRef<HTMLButtonElement>(null);
  const colRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLElement>(null);
  const [pinned, setPinned] = useState(false);
  useHeadBottom();
  useEscape(open, close);
  // The rail stays in view under the sticky header, like the rings, but only
  // while the whole rail fits below it. On a short window a pinned rail would
  // hold its last tabs below the fold for good, so there it scrolls with the
  // page.
  useEffect(() => {
    const col = colRef.current;
    const rail = railRef.current;
    if (!col || !rail) return;
    const head = document.querySelector<HTMLElement>(".project-shell > .sticky");
    const pane = col.closest<HTMLElement>(".app-shell-main");
    const fit = () => {
      const top = (pane?.getBoundingClientRect().top ?? 0) + (head?.offsetHeight ?? 0);
      setPinned(top + rail.offsetTop + rail.offsetHeight <= window.innerHeight);
    };
    fit();
    const ro = new ResizeObserver(fit);
    if (head) ro.observe(head);
    ro.observe(rail);
    window.addEventListener("resize", fit);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, []);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!panelRef.current?.contains(t) && !idxRef.current?.contains(t)) close();
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open, close]);

  return (
    <div className={styles.desk}>
      <div className={styles.board} aria-hidden="true" />
      <div className={styles.punch} aria-hidden="true" />
      <div className={styles.ringCol} aria-hidden="true">
        <div className={styles.ringStick}>
          {["13%", "50%", "87%"].map((top) => (
            <span key={top}>
              <i className={styles.ring} style={{ top }} />
              <i className={styles.hole} style={{ top }} />
            </span>
          ))}
        </div>
      </div>
      <div className={styles.foreEdge} aria-hidden="true"><span /><span /><span /></div>
      <div ref={colRef} className={styles.railCol} data-pinned={pinned ? "" : undefined}>
      <div className={styles.railStick}>
      <nav ref={railRef} className={styles.rail} aria-label="Binder sections">
        <button
          ref={idxRef}
          type="button"
          className={styles.idx}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          <IndexIcon size={12} />
          <span className={styles.idxWord}>Index</span>
        </button>
        {BINDER_PHASES.map((p) => (
          <div key={p.id} className={styles.grp}>
            {p.items.map((s) => (
              <Link
                key={s.tab}
                href={binderHref(projectId, s)}
                className={styles.tab}
                data-phase={p.id}
                title={s.label}
                aria-current={s.tab === active ? "page" : undefined}
                onClick={close}
              >
                <span className={styles.code}>{s.code}</span>
                <span className={styles.lbl}>{s.label}</span>
              </Link>
            ))}
          </div>
        ))}
      </nav>
      {open ? (
        <div ref={panelRef} className={styles.contents} role="dialog" aria-label="Contents" data-binder-index>
          <h2 className={styles.contentsTitle}>Contents</h2>
          <div className={styles.contentsProj}>{title}</div>
          {BINDER_PHASES.map((p) => (
            <div key={p.id} data-phase={p.id}>
              <div className={styles.contentsPhase}>
                <i className={styles.swatch} />
                {p.name}
              </div>
              {p.items.map((s) => (
                <Link
                  key={s.tab}
                  href={binderHref(projectId, s)}
                  className={styles.row}
                  aria-current={s.tab === active ? "page" : undefined}
                  onClick={close}
                >
                  <span>{s.label}</span>
                  <span className={styles.fill} />
                  <span className={styles.num}>{pad(SECTION_NUMBER.get(s.tab) ?? 0)}</span>
                </Link>
              ))}
            </div>
          ))}
        </div>
      ) : null}
      </div>
      </div>
    </div>
  );
}

/** Phone: divider tabs as the footer, and the divider-stack index. */
export function BinderPocket({ projectId }: { projectId: string }) {
  const active = useActiveTab(projectId);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const rowRef = useRef<HTMLDivElement>(null);
  const stackRef = useRef<HTMLDivElement>(null);
  useHeadBottom();
  useEscape(open, close);
  useEffect(() => {
    rowRef.current
      ?.querySelector<HTMLElement>('[aria-current="page"]')
      ?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [active]);
  useEffect(() => {
    const el = stackRef.current;
    const cur = el?.querySelector<HTMLElement>('[aria-current="page"]');
    if (el && cur) el.scrollTop = Math.max(0, cur.offsetTop - el.clientHeight / 2);
  }, [open]);

  return (
    <div className={styles.pocket}>
      {open ? (
        <>
          <div className={styles.scrim} onClick={close} aria-hidden="true" />
          <div ref={stackRef} className={styles.stack} role="dialog" aria-label="Section index" data-binder-index>
            {BINDER_PHASES.map((p) => (
              <div key={p.id} style={{ display: "contents" }}>
                <div className={styles.stackPhase}>{p.name}</div>
                {p.items.map((s) => (
                  <Link
                    key={s.tab}
                    href={binderHref(projectId, s)}
                    className={styles.dt}
                    data-phase={p.id}
                    aria-current={s.tab === active ? "page" : undefined}
                    onClick={close}
                  >
                    <span className={styles.code}>{s.code}</span>
                    <span className={styles.pLbl}>{s.label}</span>
                  </Link>
                ))}
              </div>
            ))}
          </div>
        </>
      ) : null}
      <nav className={styles.footer} aria-label="Binder sections">
        <div className={styles.tabbar}>
          <button
            type="button"
            className={styles.pIdx}
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-label={open ? "Close index" : "Open index"}
            onClick={() => setOpen((v) => !v)}
          >
            <IndexIcon size={14} />
          </button>
          <div className={styles.tabscroll} ref={rowRef}>
            {BINDER_PHASES.map((p) => (
              <div key={p.id} className={styles.pGrp}>
                {p.items.map((s) => (
                  <Link
                    key={s.tab}
                    href={binderHref(projectId, s)}
                    className={styles.pTab}
                    data-phase={p.id}
                    title={s.label}
                    aria-current={s.tab === active ? "page" : undefined}
                  >
                    <span className={styles.code}>{s.code}</span>
                    <span className={styles.pLbl}>{s.label}</span>
                  </Link>
                ))}
              </div>
            ))}
          </div>
        </div>
      </nav>
    </div>
  );
}

/** Phone: the spiral wire binding the page to the header above it. */
export function BinderSpiral() {
  const ref = useRef<HTMLDivElement>(null);
  const [count, setCount] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const set = () => setCount(Math.max(4, Math.floor((el.getBoundingClientRect().width || 300) / 13)));
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div className={`${styles.pocket} ${styles.spiralBand}`} aria-hidden="true">
      <div className={styles.spiralBoard} />
      <div ref={ref} className={styles.spiral}>
        {Array.from({ length: count }, (_, i) => (
          <span key={i}>
            <i className={styles.spiralHole} style={{ left: 8 + i * 13 }} />
            <i className={styles.coil} style={{ left: 7 + i * 13 }} />
          </span>
        ))}
      </div>
    </div>
  );
}
