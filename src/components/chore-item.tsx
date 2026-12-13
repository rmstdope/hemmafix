"use client";

import { Check, ChevronDown, Lock, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { useOptimistic, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  assignChore,
  assignInstance,
  completeInstance,
  deleteChore,
  setHighFive,
  uncompleteInstance,
  type ActionState,
} from "@/app/actions";
import { answered } from "@/components/attempt";
import { useRefocus } from "@/components/refocus";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/modal";
import { undoDebtText, undoDebtTitle, type UndoDebt } from "@/lib/debt";
import { joinNames } from "@/lib/high-fives";
import { DEFAULT_COINS } from "@/lib/coins";
import { againWhen, bonusAssignedNotice, bonusOnlyForMessage, bonusWaitingMessage } from "@/lib/cooldown";
import { mayDoBonus } from "@/lib/permissions";
import { formatDue } from "@/lib/dates";
import { SAVE_FAILED } from "@/lib/routine-texts";
import { earlyDetail, isNotYetDue, lockedDetail, lockedLabel, lockedMessage } from "@/lib/early-tick";
import { roomLabel } from "@/lib/floors";
import { useCelebrateNuCleared, useCoinShower, useOfferChest, useOfferCelebrations, type Shower } from "./coin-shower";
import { TaskRowBody } from "./task-row";
import { EditChoreForm } from "./edit-chore-form";
import { PostponeLine } from "./postpone";
import { cn } from "@/lib/utils";
import type { CompleteReport, InstanceView, Member, UndoReport } from "@/server/chores";

const selectClass = "h-10 truncate rounded-lg border border-input bg-transparent px-2 text-sm dark:bg-input/30";

export function ChoreItem({
  instance: t,
  members,
  currentUserId,
  today,
  canManage,
  canUndo,
  showDue,
  showFloors,
  floors,
  rooms,
  highFive,
  isOver,
}: {
  instance: InstanceView;
  members: Member[];
  currentUserId: string;
  /** YYYY-MM-DD in the household's time zone, from the server. */
  today: string;
  /** Adults assign and delete. The server enforces the same rules. */
  canManage: boolean;
  /** Whether this person may undo the tick (their own, or anyone's for adults). */
  canUndo: boolean;
  /** Whether the row says when it is due; under a named day the divider already does. */
  showDue: boolean;
  /** Whether the home has several floors, so rooms are shown with theirs. */
  showFloors: boolean;
  /** The home's floors and rooms, for editing the task (adults). */
  floors: { id: string; name: string }[];
  rooms: { id: string; name: string; floorId: string }[];
  /** On a done row: whether the person may cheer it, whether they did, and who cheered their own. */
  highFive?: { canGive: boolean; givenByMe: boolean; names: string[] };
  /** On a bonus chore: whether a wait has ended by now, which the screen may not show yet. */
  isOver?: (until: Date) => boolean;
}) {
  const startShower = useCoinShower();
  const offerChest = useOfferChest();
  const offerCelebrations = useOfferCelebrations();
  const celebrateNuCleared = useCelebrateNuCleared();
  const [pending, startTransition] = useTransition();
  const [assigneeId, setOptimisticAssignee] = useOptimistic(t.assigneeId);
  const [hidden, setHidden] = useOptimistic(false);
  const [seriesId, setOptimisticSeries] = useOptimistic(t.seriesAssigneeId);
  const [expanded, setExpandedRaw] = useState(false);
  // Which choice the panel's picker edits; it starts on "Den här gången" every time the panel opens.
  const [scope, setScope] = useState<"once" | "all">("once");
  const setExpanded = (open: boolean) => {
    setScope("once");
    setExpandedRaw(open);
  };
  const [editing, setEditing] = useState(false);
  const [showWho, setShowWho] = useState(false);
  // The question keeps the tick it was asked about: a bonus chore's wait may end while it is open.
  const [asking, setAsking] = useState<{ debt: UndoDebt; id: string; staysPut: boolean } | null>(null);
  const refocus = useRefocus();
  const undoButton = useRef<HTMLButtonElement>(null);
  const cancelUndo = useRef<HTMLButtonElement>(null);
  const [cheered, setCheered] = useOptimistic(highFive?.givenByMe ?? false);
  const completed = t.completedAt !== null;
  // A repeating chore whose day is ahead pays no coins yet: a child's tick is locked, an adult's gives none.
  const notYet = !completed && t.dueDate !== null && isNotYetDue({ dueDate: t.dueDate, recurrence: t.recurrence }, today);
  const locked = notYet && !canManage;
  const noCoinsYet = notYet && canManage;
  const due = completed || notYet || !showDue ? null : formatDue(t.dueDate, today);
  const realFirstName = (id: string | null) => members.find((m) => m.id === id)?.name.split(" ")[0] ?? "";
  const firstName = (id: string | null) => (id === currentUserId ? "Jag" : realFirstName(id));
  // A bonus chore has no date; it says who it is for, by name even to that person.
  const bonus = !completed && t.cooldown !== null;
  const othersBonus = bonus && !mayDoBonus(currentUserId, assigneeId);
  const onlyForText = othersBonus ? bonusOnlyForMessage(t.title, realFirstName(assigneeId)) : "";
  // A bonus chore that waits says so instead of who it is for.
  const waiting = bonus ? t.waiting : null;
  const again = waiting ? againWhen(waiting.until, today) : "";
  const lockedText = waiting ? bonusWaitingMessage(t.title, again) : onlyForText;
  const dimmed = othersBonus || waiting !== null;

  const run = (
    fn: () => Promise<ActionState<CompleteReport | UndoReport>>,
    optimistic?: () => void,
    success?: string,
    shower?: Shower,
    row?: HTMLElement | null,
    /** The button that left the screen with the row, which gets focus again if the save fails. */
    pressed?: "tick" | "undo" | "delete",
  ) =>
    startTransition(async () => {
      // Nu is cleared when this was the last row left in its (unfiltered) Nu lists, dated and undated.
      // Decided when pressed, since a row ticked at the same moment is already gone from the list by the answer.
      const nuList = row?.closest<HTMLElement>("[data-clears-nu]");
      const lastInNu = !!nuList && [...document.querySelectorAll("[data-clears-nu] > li")].every((li) => li === row);
      optimistic?.();
      const result = await answered(fn);
      if (!result.ok) {
        shower?.failed();
        toast.error(result.error ?? SAVE_FAILED);
        if (pressed) refocus.want(pressed);
      } else if (result.report?.kind === "asked") {
        // Nothing was undone: the coins are spent, so the person is asked first.
        setAsking({ debt: result.report.confirm, id: waiting?.doneId ?? t.id, staysPut: waiting !== null });
      } else {
        shower?.saved();
        const ticked = result.report?.kind === "done" ? result.report : null;
        if (ticked?.chestId && ticked.chestCoins !== null) offerChest({ id: ticked.chestId, coins: ticked.chestCoins });
        if (ticked) offerCelebrations(ticked);
        if (lastInNu) celebrateNuCleared();
        if (ticked?.notice) toast.success(ticked.notice);
        if (success) toast.success(success);
      }
    });

  const tick = (button: HTMLElement) => {
    // A bonus chore stays on the list, so a second press must not send a second tick.
    if (pending) return;
    run(
      () => completeInstance(t.id),
      bonus ? undefined : () => setHidden(true),
      undefined,
      noCoinsYet ? undefined : startShower(button.getBoundingClientRect(), t.coins ?? DEFAULT_COINS),
      button.closest("li"),
      bonus ? undefined : "tick",
    );
  };

  if (hidden) return null;

  return (
    <li className={cn("rounded-xl border bg-card transition-opacity", dimmed && "bg-muted", pending && "opacity-60")}>
      <div className="flex items-start gap-3 px-3 py-2">
        {completed || waiting?.canUndo ? (
          canUndo || waiting?.canUndo ? (
            <Button
              variant="secondary"
              size="icon-lg"
              className="done-mark size-11 shrink-0 rounded-full"
              ref={(el) => {
                undoButton.current = el;
                refocus.attach("undo", el);
              }}
              aria-label={`${t.title}: ångra klar`}
              // No optimistic hide: a spent tick asks first, and its row must stay where it is until the answer.
              onClick={() => run(() => uncompleteInstance(waiting?.doneId ?? t.id))}
            >
              <RotateCcw />
            </Button>
          ) : (
            <span className="done-mark flex size-11 shrink-0 items-center justify-center rounded-full bg-secondary" aria-hidden>
              <Check className="size-4" />
            </span>
          )
        ) : locked || dimmed ? (
          <Button
            variant="outline"
            size="icon-lg"
            className="size-11 shrink-0 rounded-full border-dashed bg-muted/40 text-muted-foreground"
            // Not `disabled`: the circle stays reachable by keyboard and a screen reader, and explains itself when pressed.
            aria-disabled
            aria-label={dimmed ? lockedText : lockedLabel(t.title, t.dueDate!, today)}
            onClick={(e) => {
              // Pressed after the wait ended, before the row turned: the person may do it, so it is done.
              if (waiting && !othersBonus && isOver?.(waiting.until)) return tick(e.currentTarget);
              toast(dimmed ? lockedText : lockedMessage(t.title, t.dueDate!, today));
            }}
          >
            <Lock />
          </Button>
        ) : (
          <Button
            variant="outline"
            size="icon-lg"
            className="tick-box size-11 shrink-0 rounded-full"
            ref={(el) => refocus.attach("tick", el)}
            aria-label={`${t.title}: markera som klar`}
            onClick={(e) => tick(e.currentTarget)}
          >
            <Check className="opacity-40" />
          </Button>
        )}

        <TaskRowBody
          title={t.title}
          struck={completed}
          muted={dimmed}
          coins={t.coins}
          faded={completed || noCoinsYet || dimmed}
          details={
            <>
              {t.roomName && <span>{roomLabel(t.roomName, t.floorName, showFloors)}</span>}
              {(locked || noCoinsYet) && (
                <>
                  {t.roomName && <span aria-hidden> · </span>}
                  <span>{locked ? lockedDetail(t.dueDate!, today) : earlyDetail(t.dueDate!, today)}</span>
                </>
              )}
              {due && (
                <>
                  {t.roomName && <span aria-hidden> · </span>}
                  <span className={cn(due.overdue && "font-medium text-destructive")}>{due.label}</span>
                </>
              )}
              {completed && t.completedByName && (
                <>
                  {t.roomName && <span aria-hidden> · </span>}
                  <span>Klar av {t.completedById === currentUserId ? "mig" : t.completedByName.split(" ")[0]}</span>
                </>
              )}
              {waiting && (
                <>
                  {t.roomName && <span aria-hidden> · </span>}
                  {waiting.doneByName && (
                    <>
                      <span>Klar av {waiting.doneById === currentUserId ? "mig" : waiting.doneByName.split(" ")[0]}</span>
                      <span aria-hidden> · </span>
                    </>
                  )}
                  <span>Igen {again}</span>
                </>
              )}
              {bonus && !waiting && (
                <>
                  {t.roomName && <span aria-hidden> · </span>}
                  <span>
                    {othersBonus ? `Bara för ${realFirstName(assigneeId)}` : assigneeId ? realFirstName(assigneeId) : "Alla"}
                  </span>
                </>
              )}
              {!completed && !bonus && assigneeId && (
                <>
                  {(t.roomName || due) && <span aria-hidden> · </span>}
                  <span>{firstName(assigneeId)}</span>
                </>
              )}
            </>
          }
          trailing={
            <>
              {completed && highFive && t.completedById === currentUserId && highFive.names.length > 0 && (
                <Button
                  variant="ghost"
                  className="h-7 shrink-0 px-2"
                  aria-expanded={showWho}
                  onClick={() => setShowWho((v) => !v)}
                >
                  👏 {highFive.names.length}
                </Button>
              )}
              {completed && highFive?.canGive && t.completedById !== currentUserId && (
                <Button
                  variant={cheered ? "secondary" : "ghost"}
                  className="h-7 w-10 shrink-0 px-0"
                  aria-label={cheered ? "Ta tillbaka high five" : "Ge high five"}
                  aria-pressed={cheered}
                  onClick={() => run(() => setHighFive(t.id, !cheered), () => setCheered(!cheered))}
                >
                  <span aria-hidden>👏</span>
                </Button>
              )}
              {!completed && canManage && (
                <Button
                  variant="ghost"
                  className="h-7 w-10 shrink-0 px-0 text-muted-foreground"
                  aria-label={`${t.title}: mer`}
                  aria-expanded={expanded}
                  data-more={t.id}
                  onClick={() => setExpanded(!expanded)}
                >
                  <ChevronDown className={cn("transition-transform", expanded && "rotate-180")} />
                </Button>
              )}
            </>
          }
        />
      </div>

      {showWho && highFive && highFive.names.length > 0 && (
        <p className="border-t px-3 py-2 text-sm text-muted-foreground">{joinNames(highFive.names)}</p>
      )}

      {expanded && canManage && !completed && editing && (
        <div className="border-t px-3 py-3">
          <EditChoreForm task={t} floors={floors} rooms={rooms} onDone={() => setEditing(false)} />
        </div>
      )}

      {expanded && canManage && !completed && !editing && (
        <div className="space-y-3 border-t px-3 py-3">
          {t.dueDate && (
            <PostponeLine
              task={{ id: t.id, title: t.title, dueDate: t.dueDate }}
              today={today}
              onChosen={() => setExpanded(false)}
            />
          )}
          {t.recurrence && (
            <div role="group" aria-label={`${t.title}: gäller`} className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1 text-sm">
              {(["once", "all"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={scope === s}
                  onClick={() => setScope(s)}
                  className={cn(
                    "h-9 rounded-md text-muted-foreground",
                    scope === s && "bg-background font-semibold text-foreground shadow-sm",
                  )}
                >
                  {s === "once" ? "Den här gången" : "Alla gånger"}
                </button>
              ))}
            </div>
          )}
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <span className="whitespace-nowrap">Vem gör den?</span>
            <select
              aria-label={`${t.title}: vem gör den?`}
              value={(bonus || scope === "all" ? seriesId : assigneeId) ?? ""}
              onChange={(e) => {
                const next = e.target.value || null;
                if (bonus || scope === "all") {
                  run(
                    () => assignChore(t.choreId, next),
                    () => {
                      setOptimisticSeries(next);
                      setOptimisticAssignee(next);
                    },
                    bonus
                      ? bonusAssignedNotice(t.title, next && realFirstName(next))
                      : next
                        ? `${firstName(next)} gör ”${t.title}” alla gånger`
                        : `Ingen har ”${t.title}” alla gånger`,
                  );
                } else {
                  run(() => assignInstance(t.id, next), () => setOptimisticAssignee(next));
                }
              }}
              className={cn(selectClass, "min-w-0 max-w-60 flex-1")}
            >
              <option value="">{bonus ? "Alla" : "Ingen"}</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {bonus ? realFirstName(m.id) : firstName(m.id)}
                </option>
              ))}
            </select>
          </label>
          <div className="flex justify-end gap-1">
            <Button variant="ghost" className="h-10" onClick={() => setEditing(true)}>
              <Pencil /> Ändra
            </Button>
            <Button
              variant="ghost"
              className="h-10 text-destructive"
              ref={(el) => refocus.attach("delete", el)}
              onClick={() =>
                run(() => deleteChore(t.choreId), () => setHidden(true), `”${t.title}” togs bort`, undefined, null, "delete")
              }
            >
              <Trash2 /> Ta bort uppgiften
            </Button>
          </div>
        </div>
      )}
      {asking && (
        <Modal title={undoDebtTitle(asking.debt)} onClose={() => setAsking(null)} focusRef={cancelUndo} returnFocusTo={undoButton}>
          <p className="mt-2 text-sm text-muted-foreground">{undoDebtText(asking.debt)}</p>
          <div className="mt-5 flex flex-wrap-reverse justify-end gap-2">
            <Button ref={cancelUndo} variant="outline" className="min-h-11 grow sm:grow-0" onClick={() => setAsking(null)}>
              Avbryt
            </Button>
            <Button
              className="min-h-11 grow sm:grow-0"
              onClick={() => {
                setAsking(null);
                run(
                  () => uncompleteInstance(asking.id, true),
                  asking.staysPut ? undefined : () => setHidden(true),
                  undefined,
                  undefined,
                  null,
                  "undo",
                );
              }}
            >
              Ångra ändå
            </Button>
          </div>
        </Modal>
      )}
    </li>
  );
}
