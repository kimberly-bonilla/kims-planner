"use client";

import { useCallback, useEffect, useMemo, useOptimistic, useState, useTransition } from "react";
import {
  countTasks,
  filterTasks,
  formatDueDate,
  isOverdue,
  localDateString,
  type TaskFilter,
} from "@kims-planner/core";
import { addTask, deleteTask, toggleTask, updateTask } from "@/app/(app)/app/events/[eventId]/checklist/actions";
import { FormMessage } from "@/components/forms/field";
import { ConfirmDeleteDialog } from "@/components/ui/confirm-delete-dialog";
import type { Task } from "@/lib/tasks";
import { cn } from "@/lib/utils";
import { ProgressBar } from "./progress-bar";
import { TaskFilters } from "./task-filters";
import { TaskForm } from "./task-form";

const EMPTY_FORM = { title: "", dueDate: "" };

/**
 * Today's date in the viewer's time zone. The server renders with its own
 * (UTC) date; the browser switches to the local date straight after loading,
 * the same way the dashboard countdown does.
 */
function useToday(serverToday: string): string {
  const [today, setToday] = useState(serverToday);
  useEffect(() => {
    const update = () => setToday(localDateString(new Date()));
    update();
    const timer = window.setInterval(update, 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return today;
}

/** One checklist row: tick box, title, due date (with an overdue note) and an Edit button. */
function ChecklistItem({
  task,
  today,
  onToggle,
  onEdit,
}: {
  task: Task;
  today: string;
  onToggle: (done: boolean) => void;
  onEdit: () => void;
}) {
  const checkboxId = `task-${task.id}`;
  const overdue = isOverdue(task, today);
  return (
    <li className="flex items-start gap-1 py-1 pl-1 pr-2 sm:pl-2" data-done={task.done || undefined} data-overdue={overdue || undefined}>
      {/* The 44px box is the tap target; the title is part of the label too. */}
      <span className="flex size-11 shrink-0 items-center justify-center">
        <input
          id={checkboxId}
          type="checkbox"
          checked={task.done}
          onChange={(e) => onToggle(e.target.checked)}
          className="size-5 cursor-pointer accent-plum"
        />
      </span>
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-0.5 py-2.5">
        <label
          htmlFor={checkboxId}
          className={cn("cursor-pointer break-words text-sm", task.done ? "text-cloak line-through" : "font-medium text-plum")}
        >
          {task.title}
        </label>
        {task.due_date && (
          <p className="flex flex-wrap items-center gap-x-2 text-xs">
            {overdue && (
              <span className="inline-flex items-center gap-1 font-medium text-plum">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-rosewater" />
                Overdue
              </span>
            )}
            <span className="text-cloak">Due {formatDueDate(task.due_date)}</span>
          </p>
        )}
      </div>
      <button
        type="button"
        aria-label={`Edit ${task.title}`}
        onClick={onEdit}
        className="flex size-11 shrink-0 items-center justify-center rounded-md text-plum hover:bg-chablis"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M4 20h4L19 9l-4-4L4 16v4Z" strokeLinejoin="round" />
        </svg>
      </button>
    </li>
  );
}

/** The editable checklist (CHK-1 to CHK-3): progress, filters, add, tick off, edit and delete. */
export function ChecklistManager({
  eventId,
  tasks,
  filter,
  serverToday,
}: {
  eventId: string;
  tasks: Task[];
  filter: TaskFilter;
  serverToday: string;
}) {
  const today = useToday(serverToday);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Task | null>(null);
  // Announced to screen readers: "“Book the venue” checked off."
  const [announcement, setAnnouncement] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  // Ticks show instantly; the server action confirms them in the background.
  const [optimisticTasks, applyToggle] = useOptimistic(tasks, (state, change: { id: string; done: boolean }) =>
    state.map((t) => (t.id === change.id ? { ...t, done: change.done } : t)),
  );

  const counts = useMemo(() => countTasks(optimisticTasks), [optimisticTasks]);
  const visible = useMemo(() => filterTasks(optimisticTasks, filter), [optimisticTasks, filter]);

  const toggle = (task: Task, done: boolean) => {
    setError(null);
    startTransition(async () => {
      applyToggle({ id: task.id, done });
      const result = await toggleTask(eventId, task.id, done);
      if (result.ok) setAnnouncement(done ? `“${task.title}” checked off.` : `“${task.title}” is back on your to-do list.`);
      else setError(result.message); // the optimistic tick rolls back automatically
    });
  };

  const onAdded = useCallback((message: string) => setAnnouncement(message), []);
  const onEdited = useCallback((message: string) => {
    setAnnouncement(message);
    setEditingId(null);
  }, []);
  const cancelEdit = useCallback(() => setEditingId(null), []);

  const basePath = `/app/events/${eventId}/checklist`;
  const emptyText =
    tasks.length === 0
      ? "Your checklist is empty. Add your first task above."
      : filter === "todo"
        ? "Nothing left to do. Every task is checked off!"
        : "Nothing checked off yet.";

  return (
    <div className="flex flex-col gap-5">
      <section aria-label="Progress" className="flex flex-col gap-4 rounded-lg border border-rosy/40 bg-white p-4 sm:p-5">
        <ProgressBar counts={counts} />
        <TaskFilters basePath={basePath} active={filter} counts={counts} />
      </section>

      <section aria-label="Add a task" className="rounded-lg border border-rosy/40 bg-white p-4 sm:p-5">
        <TaskForm mode="add" action={addTask.bind(null, eventId)} initialValues={EMPTY_FORM} onSaved={onAdded} />
      </section>

      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
      {error && <FormMessage tone="error">{error}</FormMessage>}

      {visible.length === 0 ? (
        <p className="rounded-lg border border-rosy/40 bg-white px-6 py-8 text-center text-sm text-cloak">{emptyText}</p>
      ) : (
        <ul aria-label="Tasks" className="divide-y divide-rosy/30 rounded-lg border border-rosy/40 bg-white">
          {visible.map((task) =>
            task.id === editingId ? (
              <li key={task.id} className="p-4 sm:p-5">
                <TaskForm
                  mode="edit"
                  action={updateTask.bind(null, eventId, task.id)}
                  initialValues={{ title: task.title, dueDate: task.due_date ?? "" }}
                  onSaved={onEdited}
                  onCancel={cancelEdit}
                  onDelete={() => setDeleting(task)}
                />
              </li>
            ) : (
              <ChecklistItem
                key={task.id}
                task={task}
                today={today}
                onToggle={(done) => toggle(task, done)}
                onEdit={() => setEditingId(task.id)}
              />
            ),
          )}
        </ul>
      )}

      <ConfirmDeleteDialog
        open={deleting !== null}
        title={deleting ? `Delete “${deleting.title}”?` : "Delete task?"}
        description="This removes the task from your checklist. It can't be undone."
        confirmLabel="Delete task"
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return { ok: true };
          const { id, title } = deleting;
          const result = await deleteTask(eventId, id);
          if (result.ok) {
            setAnnouncement(`“${title}” was deleted.`);
            setEditingId(null);
          }
          return result;
        }}
      />
    </div>
  );
}
