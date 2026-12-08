"use client";

import { createContext, useContext, type PropsWithChildren } from "react";

/**
 * Whether the project under the shell is closed.
 *
 * A closed job's pages render read-only (lib/project-utils getReadableProject),
 * and the layout already knows the lifecycle state, so the shell hands it down
 * here rather than every page re-querying it and threading a prop through its
 * client tree. Outside a shell it reads false, which is the open-project
 * behavior every component had before.
 *
 * Hiding a control is only what the producer sees. The write routes refuse a
 * closed project on their own (`refuseIfProjectClosed` in lib/wrap-access.ts,
 * or `getActiveProject` behind them), so a request that never rendered a page
 * is stopped too.
 */
const ProjectClosedContext = createContext(false);

export function ProjectClosedProvider({
  isClosed,
  children,
}: PropsWithChildren<{ isClosed: boolean }>) {
  return (
    <ProjectClosedContext.Provider value={isClosed}>
      {children}
    </ProjectClosedContext.Provider>
  );
}

/** True inside the shell of a closed project: render its edit controls hidden. */
export function useProjectClosed(): boolean {
  return useContext(ProjectClosedContext);
}
