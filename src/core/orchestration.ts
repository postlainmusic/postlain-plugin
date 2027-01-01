export type DelegationTask = {
  id: string;
  role: string;
  ownedPaths: string[];
  dependencies: string[];
  priority?: number;
};

export type DelegationAssignment = {
  taskId: string;
  role: string;
  wave: number;
  ownedPaths: string[];
  dependencies: string[];
};

export type DelegationPlan = {
  assignments: DelegationAssignment[];
  waves: string[][];
  conflicts: string[];
  blockedTaskIds: string[];
  missingDependencies: Array<{ taskId: string; dependencyId: string }>;
  duplicateTaskIds: string[];
  dispatchable: boolean;
};

export type WriteOwnershipViolation = {
  path: string;
  owners: string[];
};

export type WriteOwnershipResult = {
  valid: boolean;
  violations: WriteOwnershipViolation[];
};

export type AgentWaitEdge = {
  agentId: string;
  waitingOnAgentId: string;
};

export type DeadlockResult = {
  hasDeadlock: boolean;
  cycles: string[][];
};

function normalizePath(value: string): string {
  return value.trim().replace(/\\/g, "/").replace(/\/+$/g, "");
}

function pathsOverlap(a: string, b: string): boolean {
  if (!a || !b) {
    return false;
  }
  return a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
}

export function enforceWriteOwnership(
  tasks: Array<{ id: string; ownedPaths: string[] }>
): WriteOwnershipResult {
  const pathOwners = new Map<string, Set<string>>();

  for (const task of tasks) {
    for (const rawPath of task.ownedPaths) {
      const normalized = normalizePath(rawPath);
      if (!normalized) {
        continue;
      }
      const owners = pathOwners.get(normalized) ?? new Set<string>();
      owners.add(task.id);
      pathOwners.set(normalized, owners);
    }
  }

  const violations: WriteOwnershipViolation[] = [];
  const allPaths = [...pathOwners.keys()].sort((a, b) => a.localeCompare(b));

  for (const currentPath of allPaths) {
    const ownerSet = new Set<string>(pathOwners.get(currentPath) ?? []);
    for (const otherPath of allPaths) {
      if (otherPath === currentPath) {
        continue;
      }
      if (pathsOverlap(currentPath, otherPath)) {
        for (const owner of pathOwners.get(otherPath) ?? []) {
          ownerSet.add(owner);
        }
      }
    }
    if (ownerSet.size > 1) {
      violations.push({
        path: currentPath,
        owners: [...ownerSet].sort((a, b) => a.localeCompare(b))
      });
    }
  }

  return {
    valid: violations.length === 0,
    violations
  };
}

export function planDelegation(tasks: DelegationTask[]): DelegationPlan {
  const taskMap = new Map<string, DelegationTask>();
  const duplicateTaskIds = [...new Set(tasks.filter((task, index) => tasks.findIndex((item) => item.id === task.id) !== index).map((task) => task.id))].sort();
  for (const task of tasks) {
    if (!taskMap.has(task.id)) taskMap.set(task.id, task);
  }

  const ownership = enforceWriteOwnership(tasks);
  const conflicts = ownership.violations.map(
    (v) => `Overlapping write ownership on "${v.path}" by: ${v.owners.join(", ")}.`
  );

  const missingDependencies = tasks.flatMap((task) => task.dependencies
    .filter((dependencyId) => !taskMap.has(dependencyId))
    .map((dependencyId) => ({ taskId: task.id, dependencyId })));
  const missingByTask = new Set(missingDependencies.map((item) => item.taskId));
  const remaining = new Set(taskMap.keys());
  const completed = new Set<string>();
  const waves: string[][] = [];
  const assignments: DelegationAssignment[] = [];

  let waveIndex = 0;
  while (remaining.size > 0) {
    const ready = [...remaining]
      .map((id) => taskMap.get(id)!)
      .filter((task) =>
        !missingByTask.has(task.id) && task.dependencies.every((dep) => completed.has(dep))
      )
      .sort((a, b) => {
        const prioDiff = (b.priority ?? 0) - (a.priority ?? 0);
        return prioDiff !== 0 ? prioDiff : a.id.localeCompare(b.id);
      });

    if (ready.length === 0) {
      break;
    }

    const waveIds = ready.map((t) => t.id);
    waves.push(waveIds);

    for (const task of ready) {
      remaining.delete(task.id);
      completed.add(task.id);
      assignments.push({
        taskId: task.id,
        role: task.role,
        wave: waveIndex,
        ownedPaths: task.ownedPaths.map(normalizePath).filter(Boolean),
        dependencies: [...task.dependencies]
      });
    }

    waveIndex += 1;
  }

  const blockedTaskIds = [...remaining].sort((a, b) => a.localeCompare(b));

  return {
    assignments,
    waves,
    conflicts,
    blockedTaskIds,
    missingDependencies,
    duplicateTaskIds,
    dispatchable: conflicts.length === 0 && blockedTaskIds.length === 0 && duplicateTaskIds.length === 0
  };
}

export function detectAgentDeadlock(edges: AgentWaitEdge[]): DeadlockResult {
  const adjacency = new Map<string, string[]>();
  const nodes = new Set<string>();

  for (const edge of edges) {
    const from = edge.agentId.trim();
    const to = edge.waitingOnAgentId.trim();
    if (!from || !to) {
      continue;
    }
    nodes.add(from);
    nodes.add(to);
    const list = adjacency.get(from) ?? [];
    list.push(to);
    adjacency.set(from, list);
  }

  const visiting = new Set<string>();
  const visited = new Set<string>();
  const stack: string[] = [];
  const seenCycleKeys = new Set<string>();
  const cycles: string[][] = [];

  function dfs(node: string): void {
    visiting.add(node);
    stack.push(node);

    for (const neighbor of adjacency.get(node) ?? []) {
      if (visiting.has(neighbor)) {
        const startIdx = stack.indexOf(neighbor);
        if (startIdx !== -1) {
          const cycle = [...stack.slice(startIdx), neighbor];
          const canonical = cycle.slice(0, -1).sort((a, b) => a.localeCompare(b)).join("->");
          if (!seenCycleKeys.has(canonical)) {
            seenCycleKeys.add(canonical);
            cycles.push(cycle);
          }
        }
      } else if (!visited.has(neighbor)) {
        dfs(neighbor);
      }
    }

    stack.pop();
    visiting.delete(node);
    visited.add(node);
  }

  for (const node of [...nodes].sort((a, b) => a.localeCompare(b))) {
    if (!visited.has(node)) {
      dfs(node);
    }
  }

  return {
    hasDeadlock: cycles.length > 0,
    cycles
  };
}
