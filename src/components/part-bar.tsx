"use client";

import { useLayoutEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { bandBottom, between, hiddenBy, shrinkDistance, shrinkProgress, toTopLabel } from "@/lib/part-bar";
import { cn } from "@/lib/utils";
import { PageMark } from "./page-mark";

/** The small title's line, which a long name ends up on. */
const SLIM_LINE = 24;
/** The space between what stays under the header and the content: the block's `mb-1.5`. */
const UNDER_GAP = 6;

/**
 * Whether the shown page's header is fully shrunk. The page that wrote last owns it: a page being
 * replaced is cleaned up only after the new one has started, and must not undo it.
 */
let slim = false;
let owner: HTMLElement | null = null;
const listeners = new Set<() => void>();
const setSlim = (bar: HTMLElement, next: boolean) => {
  owner = bar;
  if (next === slim) return;
  slim = next;
  listeners.forEach((listener) => listener());
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useBarSlim = () => useSyncExternalStore(subscribe, () => slim, () => false);

/**
 * Shrinks the header in `bar` into the slim bar as the page scrolls, and lays the frost behind
 * everything that stays at the top. It writes inline styles, so that every frame follows the finger without
 * a render, and takes all of them away when the page is left. Only the bar's body shrinks: the
 * sticky box around it keeps the full header's height, empty below the body, so shrinking never
 * moves the content or changes how far the page scrolls.
 */
function control(bar: HTMLElement, frost: HTMLElement) {
  const main = bar.closest("main");
  const body = bar.firstElementChild as HTMLElement;
  const find = (selector: string) => bar.querySelector<HTMLElement>(selector);
  const under = () => main?.querySelector<HTMLElement>("[data-bar-under]") ?? null;
  const strips = [...document.querySelectorAll<HTMLElement>("[data-top-strip]")];
  /** The sizes at the top of the page, and the scroll the shrink takes. */
  let natural = { bar: 0, title: 0, fold: 0, controls: 0 };
  let distance = 1;

  /** The progress the header was last shaped to: most scrolling is done fully shrunk. */
  let shaped: number | null = null;

  const shape = (progress: number) => {
    shaped = progress;
    const title = find("[data-bar-title]");
    const box = find("[data-bar-title-box]");
    const fold = find("[data-bar-fold]");
    body.style.cssText = progress
      ? `padding-top: max(${between(16, 8, progress)}px, env(safe-area-inset-top)); padding-bottom: ${between(0, 6, progress)}px`
      : "";
    if (title) {
      title.style.cssText = "";
      if (progress) {
        title.style.fontSize = `${between(20, 16, progress)}px`;
        title.style.lineHeight = `${between(28, SLIM_LINE, progress)}px`;
        if (natural.title > 28) {
          title.style.maxHeight = `${between(natural.title, SLIM_LINE, progress)}px`;
          title.style.overflow = "clip";
        }
        if (progress === 1) {
          title.style.overflow = "hidden";
          title.style.whiteSpace = "nowrap";
          title.style.textOverflow = "ellipsis";
        }
      }
    }
    // Centres the small title on the row of controls beside it.
    if (box) box.style.marginTop = progress ? `${progress * Math.max(0, (natural.controls - SLIM_LINE) / 2)}px` : "";
    if (fold) {
      fold.style.cssText = "";
      if (progress) {
        // Clipped from below only: the home's name may run wider than its column.
        fold.style.height = `${natural.fold * (1 - progress)}px`;
        fold.style.overflowY = "clip";
        fold.style.opacity = `${1 - progress}`;
        if (progress === 1) fold.style.visibility = "hidden";
      }
    }
  };

  /** Lays the frost behind the header and whatever stays under it. */
  const draw = () => {
    const progress = shrinkProgress(window.scrollY, distance);
    frost.style.visibility = progress ? "visible" : "hidden";
    frost.style.opacity = `${progress}`;
    frost.style.height = `${bandBottom(body.getBoundingClientRect().bottom, under()?.getBoundingClientRect() ?? null)}px`;
  };

  /** Draws the bar for where the page is scrolled to. */
  let frame = 0;
  const update = () => {
    const progress = shrinkProgress(window.scrollY, distance);
    if (progress !== shaped) shape(progress);
    setSlim(bar, progress === 1);
    draw();
    // What stays under the header may not have settled there until the next frame.
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(draw);
  };

  /** Reads the full and the slim header's sizes again, after what is in it has changed. */
  const measure = () => {
    bar.style.height = "";
    shape(0);
    const height = (selector: string) => find(selector)?.getBoundingClientRect().height ?? 0;
    const title = find("[data-bar-title]")?.getBoundingClientRect();
    const controls = find("[data-bar-controls]")?.getBoundingClientRect();
    natural = {
      bar: bar.getBoundingClientRect().height,
      title: title?.height ?? 0,
      fold: height("[data-bar-fold]"),
      // Controls on a row of their own (a narrow phone) leave the title where it is.
      controls: title && controls && controls.top < title.bottom ? controls.height : 0,
    };
    bar.style.height = `${natural.bar}px`;
    shape(1);
    const slimHeight = body.getBoundingClientRect().height;
    distance = shrinkDistance(natural.bar, slimHeight);
    const strip = strips.find((el) => el.offsetHeight > 0)?.getBoundingClientRect().height ?? 0;
    main?.style.setProperty("--bar-top", `${strip}px`);
    main?.style.setProperty("--bar-under", `${strip + slimHeight}px`);
    update();
  };

  // Focus moved with the keyboard may land on something under the bar: scroll it clear.
  const reveal = ({ target }: FocusEvent) => {
    if (!(target instanceof HTMLElement) || target === main || !main?.contains(target)) return;
    if (bar.contains(target) || under()?.contains(target)) return;
    // What lies over the bar (a dialog, a floating panel) is not under it.
    if (target.closest("dialog, [data-over-bar]")) return;
    requestAnimationFrame(() => {
      if (!target.matches(":focus-visible") || frost.style.visibility !== "visible") return;
      const by = hiddenBy(target.getBoundingClientRect().top, frost.getBoundingClientRect().bottom);
      if (by) window.scrollBy(0, by);
    });
  };

  measure();
  let live = true;
  void document.fonts.ready.then(() => live && measure());
  // What is in the header decides its sizes (the picture streaming in, a renamed list); what
  // comes and goes elsewhere (a chip) only where the frost ends.
  const changes = new MutationObserver((records) => (records.some((r) => bar.contains(r.target)) ? measure() : draw()));
  if (main) changes.observe(main, { subtree: true, childList: true, characterData: true });
  const sizes = new ResizeObserver(measure);
  strips.forEach((strip) => sizes.observe(strip));
  const moved = new ResizeObserver(update);
  moved.observe(document.body);
  window.addEventListener("scroll", update, { passive: true });
  window.addEventListener("resize", measure);
  document.addEventListener("focusin", reveal);

  return () => {
    live = false;
    cancelAnimationFrame(frame);
    changes.disconnect();
    sizes.disconnect();
    moved.disconnect();
    window.removeEventListener("scroll", update);
    window.removeEventListener("resize", measure);
    document.removeEventListener("focusin", reveal);
    shape(0);
    bar.style.cssText = "";
    frost.style.cssText = "";
    // The variables stay on <main>: the next page to use it writes its own, perhaps already has.
    if (owner === bar) setSlim(bar, false);
  };
}

/**
 * A part's header, which stays at the top as the page scrolls, shrinking into a slim frosted bar.
 * Inside, `data-bar-fold` marks what hides, and `data-bar-controls` the buttons beside the title.
 * It must be a child of something as tall as the page, or it would not stay, and the `<main>` it
 * is in keeps its `pt-4`, which this takes over.
 */
export function PartBar({
  className,
  headerClassName,
  children,
}: {
  /** The bar's own, such as the room under it. */
  className?: string;
  headerClassName?: string;
  children: ReactNode;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const frost = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => control(bar.current!, frost.current!), []);

  return (
    <>
      <PageMark attributes={{ "data-part-bar": "" }} />
      <div ref={frost} aria-hidden data-bar-frost className="bar-frost invisible fixed inset-x-0 top-0 z-[33] mx-auto max-w-2xl [overflow-anchor:none]" />
      {/* The box takes no presses: below a shrunk body it lies over the content. */}
      <div ref={bar} data-bar className={cn("pointer-events-none sticky top-(--bar-top,0px) z-35 -mt-4 [overflow-anchor:none]", className)}>
        <div data-bar-body className="pointer-events-auto pt-4">
          <header className={headerClassName}>{children}</header>
        </div>
      </div>
    </>
  );
}

/** The part's or list's name; in the slim bar also the way back to the top. */
export function PartTitle({ name, className }: { name: string; className?: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const isSlim = useBarSlim();
  return (
    <div data-bar-title-box className="relative w-fit max-w-full min-w-0">
      <h1
        ref={heading}
        data-bar-title
        tabIndex={-1}
        className={cn("on-sky rounded-sm text-xl font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring/50", className)}
      >
        {name}
      </h1>
      {isSlim && (
        <button
          type="button"
          aria-label={toTopLabel(name)}
          onClick={() => {
            // The button leaves as the header grows back; focus stays on the title.
            heading.current?.focus({ preventScroll: true });
            const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
            window.scrollTo({ top: 0, behavior: calm ? "auto" : "smooth" });
          }}
          className="absolute -inset-x-1 -inset-y-2.5 cursor-pointer rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        />
      )}
    </div>
  );
}

/**
 * What stays right under the slim bar: the day tabs and filter chips, or Jag's switch. When
 * `shows` changes while the page is scrolled past its start, the new content starts under the bar.
 */
export function UnderBar({ shows, children }: { shows: string | null; children: ReactNode }) {
  const block = useRef<HTMLDivElement>(null);
  const start = useRef<HTMLDivElement>(null);
  const shown = useRef(shows);

  useLayoutEffect(() => {
    if (shown.current === shows) return;
    shown.current = shows;
    const by = start.current!.getBoundingClientRect().top - block.current!.getBoundingClientRect().bottom - UNDER_GAP;
    if (by < 0) window.scrollBy(0, by);
  }, [shows]);

  return (
    <>
      <div ref={block} data-bar-under className="sticky top-(--bar-under,0px) z-[34] mb-1.5 flex flex-col gap-3 pb-1.5 [overflow-anchor:none]">
        {children}
      </div>
      <div ref={start} />
    </>
  );
}
