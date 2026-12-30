export type ModuleNode = {
  path: string;
  imports: string[];
  layer?: string;
};

export type DependencyGraph = {
  nodes: string[];
  edges: Record<string, string[]>;
  reverseEdges: Record<string, string[]>;
  layers: Record<string, string>;
};

export type BoundaryRule = {
  fromLayer: string;
  forbiddenTargets: string[];
  reason?: string;
};

export type BoundaryViolation = {
  from: string;
  to: string;
  fromLayer: string;
  toLayer: string;
  reason: string;
};

function normalizePath(value: string): string {
  return value.trim().replace(/\\/g, "/").replace(/\/+/g, "/");
}

function uniqueSorted(values: Iterable<string>): string[] {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b));
}

export function buildDependencyGraph(modules: ModuleNode[]): DependencyGraph {
  const nodeSet = new Set<string>();
  const edgeSets = new Map<string, Set<string>>();
  const reverseSets = new Map<string, Set<string>>();
  const layers: Record<string, string> = {};

  const ensureNode = (id: string) => {
    nodeSet.add(id);
    if (!edgeSets.has(id)) edgeSets.set(id, new Set<string>());
    if (!reverseSets.has(id)) reverseSets.set(id, new Set<string>());
  };

  for (const mod of modules) {
    const from = normalizePath(mod.path);
    if (!from) continue;
    ensureNode(from);
    if (mod.layer?.trim()) {
      layers[from] = mod.layer.trim();
    }

    for (const rawImport of mod.imports) {
      const to = normalizePath(rawImport);
      if (!to || to === from) continue;
      ensureNode(to);
      edgeSets.get(from)!.add(to);
      reverseSets.get(to)!.add(from);
    }
  }

  const nodes = uniqueSorted(nodeSet);
  const edges: Record<string, string[]> = {};
  const reverseEdges: Record<string, string[]> = {};

  for (const node of nodes) {
    edges[node] = uniqueSorted(edgeSets.get(node) ?? []);
    reverseEdges[node] = uniqueSorted(reverseSets.get(node) ?? []);
  }

  return { nodes, edges, reverseEdges, layers };
}

export function detectDependencyCycles(graph: DependencyGraph): string[][] {
  const visited = new Set<string>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const seenSignatures = new Set<string>();
  const cycles: string[][] = [];

  const canonicalize = (cycle: string[]): string => {
    const body = cycle.slice(0, -1);
    let best = body.join("->");
    for (let i = 1; i < body.length; i += 1) {
      const rotated = [...body.slice(i), ...body.slice(0, i)].join("->");
      if (rotated < best) best = rotated;
    }
    return best;
  };

  const dfs = (node: string) => {
    visited.add(node);
    onStack.add(node);
    stack.push(node);

    for (const next of graph.edges[node] ?? []) {
      if (!visited.has(next)) {
        dfs(next);
      } else if (onStack.has(next)) {
        const startIdx = stack.indexOf(next);
        if (startIdx >= 0) {
          const cycle = [...stack.slice(startIdx), next];
          const signature = canonicalize(cycle);
          if (!seenSignatures.has(signature)) {
            seenSignatures.add(signature);
            cycles.push(cycle);
          }
        }
      }
    }

    stack.pop();
    onStack.delete(node);
  };

  for (const node of graph.nodes) {
    if (!visited.has(node)) {
      dfs(node);
    }
  }

  return cycles;
}

export function findImpactedModules(
  graph: DependencyGraph,
  changedPaths: string[]
): { direct: string[]; transitive: string[]; impacted: string[] } {
  const directSet = new Set<string>();
  for (const rawPath of changedPaths) {
    const normalized = normalizePath(rawPath);
    if (normalized && graph.nodes.includes(normalized)) {
      directSet.add(normalized);
    }
  }

  const visited = new Set<string>(directSet);
  const queue = uniqueSorted(directSet);
  const transitiveSet = new Set<string>();

  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const dependent of graph.reverseEdges[current] ?? []) {
      if (!visited.has(dependent)) {
        visited.add(dependent);
        transitiveSet.add(dependent);
        queue.push(dependent);
      }
    }
  }

  return {
    direct: uniqueSorted(directSet),
    transitive: uniqueSorted(transitiveSet),
    impacted: uniqueSorted(visited)
  };
}

export function checkBoundaryRules(
  graph: DependencyGraph,
  rules: BoundaryRule[]
): BoundaryViolation[] {
  const violations: BoundaryViolation[] = [];

  for (const from of graph.nodes) {
    const fromLayer = graph.layers[from];
    if (!fromLayer) continue;

    for (const rule of rules) {
      if (rule.fromLayer !== fromLayer) continue;
      const forbidden = new Set(rule.forbiddenTargets.map((t) => t.trim()));

      for (const to of graph.edges[from] ?? []) {
        const toLayer = graph.layers[to];
        if (!toLayer || !forbidden.has(toLayer)) continue;
        violations.push({
          from,
          to,
          fromLayer,
          toLayer,
          reason:
            rule.reason?.trim() ||
            `Layer "${fromLayer}" must not depend on layer "${toLayer}".`
        });
      }
    }
  }

  return violations;
}
