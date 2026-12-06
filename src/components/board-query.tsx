"use client";

import { useRouter } from "next/navigation";
import { createContext, startTransition, useContext, useRef, useState, useTransition, type ReactNode } from "react";
import { boardQuery, type FilterChoice, type TabKey } from "@/lib/board-tabs";
import { serverAnswers } from "./server-answers";

type BoardQuery = {
  tab: TabKey;
  filter: FilterChoice;
  /** Whether a change of the filter is still on its way. */
  pending: boolean;
  chooseTab: (tab: TabKey) => void;
  choose: (patch: Partial<FilterChoice>) => void;
};

const BoardQueryContext = createContext<BoardQuery | null>(null);

export function useBoardQuery() {
  const query = useContext(BoardQueryContext);
  if (!query) throw new Error("useBoardQuery needs a BoardQueryProvider");
  return query;
}

const urlOf = (choice: FilterChoice & { tab: TabKey }) => {
  const query = boardQuery(choice);
  return query ? `/?${query}` : "/";
};

/**
 * The board's tab and filter, and the only writer of them to the URL (`flik`, `rum`, `plan`,
 * `vem`). Every write ends in a router navigation: a URL changed with the history API alone leaves
 * the router's page tree behind, and it then takes its next refresh for a navigation and scrolls
 * to the top.
 */
export function BoardQueryProvider({
  initialTab,
  place,
  vem,
  children,
}: FilterChoice & { initialTab: TabKey; children: ReactNode }) {
  const router = useRouter();
  const [filterPending, startFilter] = useTransition();
  const [tab, setTab] = useState(initialTab);
  // The state is ours, not the props: those catch up only once navigation is done, and a second
  // change made before that must not bring back the first filter's old value.
  const [filter, setFilter] = useState<FilterChoice>({ place, vem });
  // ...until the server's answer changes what the filter is (another change landed).
  const [seen, setSeen] = useState<FilterChoice>({ place, vem });
  // While a filter of ours is still on its way the props are behind it, so they are not taken as news.
  // A tab on its way carries the filter we already have, so it holds nothing back.
  if (seen.place !== place || seen.vem !== vem) {
    setSeen({ place, vem });
    if (!filterPending) setFilter({ place, vem });
  }
  // What was chosen last, for a write that has waited.
  const latest = useRef({ ...filter, tab });

  const choose = (patch: Partial<FilterChoice>) => {
    const next = { ...filter, tab, ...patch };
    latest.current = next;
    setFilter({ place: next.place, vem: next.vem });
    startFilter(() => router.replace(urlOf(next), { scroll: false }));
  };

  const chooseTab = (key: TabKey) => {
    setTab(key);
    latest.current = { ...filter, tab: key };
    // At once, so a reload or a trip to Listor finds the tab. Not `history.state`: Next.js lets an
    // entry carrying its own state through without updating its router.
    window.history.replaceState(null, "", urlOf(latest.current));
    // Then the router renders that URL, unless the server is away (the tab is shown without it)
    // or a link has been followed meanwhile, which this navigation would take back.
    let left = false;
    const onClick = (e: MouseEvent) => {
      if (e.target instanceof Element && e.target.closest("a[href]")) left = true;
    };
    document.addEventListener("click", onClick, true);
    void serverAnswers().then((answers) => {
      document.removeEventListener("click", onClick, true);
      if (answers && !left && window.location.pathname === "/") {
        startTransition(() => router.replace(urlOf(latest.current), { scroll: false }));
      }
    });
  };

  return (
    <BoardQueryContext value={{ tab, filter, pending: filterPending, chooseTab, choose }}>{children}</BoardQueryContext>
  );
}
