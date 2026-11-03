// AI-3b: run work after the HTTP response has been sent. Server only.
//
// Owns: the one seam between route handlers and next/server after(). In production after() keeps the task running
// once the response is out (next start waits for it). Tests swap the runner so they can await every task; nothing
// relies on process timing. If after() cannot be used (called outside a request), the task is started straight away
// instead: it still runs, it just no longer waits for the response. Tasks passed here must never throw.

import { after } from "next/server";

type Task = () => Promise<unknown>;
type Runner = (task: Task) => void;

let runner: Runner = (task) => after(task);

export function runAfterResponse(task: Task): void {
  try {
    runner(task);
  } catch {
    void task();
  }
}

// Replaces the runner; returns a function that puts the previous one back.
export function setAfterRunnerForTests(next: Runner): () => void {
  const prev = runner;
  runner = next;
  return () => {
    runner = prev;
  };
}
