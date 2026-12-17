import { resolvePolicyRef } from '../circuitSearch/textUtils';
import type { CircuitIndex, ParsedCircuit } from '../circuitSearch/types';

export type PolicyProblemSeverity = 'error' | 'warning';

export type PolicyProblemKind =
  | 'parse-error'
  | 'empty-policy'
  | 'no-start'
  | 'start-missing'
  | 'dangling-link'
  | 'duplicate-filter'
  | 'unreachable'
  | 'filter-loop'
  | 'endless-loop'
  | 'policy-call-cycle'
  | 'missing-policy-ref';

export interface PolicyProblem {
  kind: PolicyProblemKind;
  severity: PolicyProblemSeverity;
  message: string;
  /** Names of the filters involved, so the flow view can highlight them. */
  filters: string[];
}

/** Error / warning counts plus the messages, as shown in the policy tree. */
export interface PolicyProblemSummary {
  errors: number;
  warnings: number;
  messages: string[];
}

/**
 * Strongly connected components of a directed graph (iterative Tarjan, so
 * large policies cannot overflow the stack). Components come out in reverse
 * topological order; every node is in exactly one component.
 */
export function stronglyConnectedComponents(
  nodes: Iterable<string>,
  successors: (node: string) => Iterable<string>,
): string[][] {
  let counter = 0;
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const components: string[][] = [];

  for (const root of nodes) {
    if (index.has(root)) {
      continue;
    }
    const work: { node: string; next: Iterator<string> }[] = [];
    const enter = (node: string) => {
      index.set(node, counter);
      low.set(node, counter);
      counter += 1;
      stack.push(node);
      onStack.add(node);
      work.push({ node, next: successors(node)[Symbol.iterator]() });
    };
    enter(root);

    while (work.length > 0) {
      const frame = work[work.length - 1];
      const step = frame.next.next();
      if (!step.done) {
        const next = step.value;
        if (!index.has(next)) {
          enter(next);
        } else if (onStack.has(next)) {
          low.set(frame.node, Math.min(low.get(frame.node)!, index.get(next)!));
        }
        continue;
      }
      work.pop();
      if (work.length > 0) {
        const parent = work[work.length - 1].node;
        low.set(parent, Math.min(low.get(parent)!, low.get(frame.node)!));
      }
      if (low.get(frame.node) === index.get(frame.node)) {
        const component: string[] = [];
        let member: string;
        do {
          member = stack.pop() as string;
          onStack.delete(member);
          component.push(member);
        } while (member !== frame.node);
        components.push(component);
      }
    }
  }
  return components;
}

/** Shortest path from `from` back to itself inside `allowed`, as a list of nodes (first = last). */
function shortestCycle(
  from: string,
  successors: (node: string) => Iterable<string>,
  allowed: Set<string>,
): string[] {
  const previous = new Map<string, string>();
  const queue = [from];
  const seen = new Set<string>();
  while (queue.length > 0) {
    const current = queue.shift() as string;
    for (const next of successors(current)) {
      if (!allowed.has(next)) {
        continue;
      }
      if (next === from) {
        const path = [from];
        let walk: string | undefined = current;
        while (walk !== undefined && walk !== from) {
          path.unshift(walk);
          walk = previous.get(walk);
        }
        path.unshift(from);
        return path;
      }
      if (!seen.has(next)) {
        seen.add(next);
        previous.set(next, current);
        queue.push(next);
      }
    }
  }
  return [from, from];
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

/**
 * Problems that can be seen from one policy alone: missing or undefined start
 * filter, success/failure links to filters that do not exist, duplicate filter
 * names, filters the start never reaches, and loops in the success/failure
 * paths (an error when the loop has no way out).
 */
export function diagnoseCircuit(circuit: ParsedCircuit): PolicyProblem[] {
  const problems: PolicyProblem[] = [];
  const names = new Set<string>();
  const duplicates = new Set<string>();
  for (const filter of circuit.filters) {
    if (names.has(filter.name)) {
      duplicates.add(filter.name);
    }
    names.add(filter.name);
  }

  if (circuit.filters.length === 0) {
    problems.push({
      kind: 'empty-policy',
      severity: 'warning',
      message: 'The policy has no filters.',
      filters: [],
    });
    return problems;
  }

  if (!circuit.startFilter) {
    problems.push({
      kind: 'no-start',
      severity: 'error',
      message: 'No start filter is set, so the policy has no entry point.',
      filters: [],
    });
  } else if (!names.has(circuit.startFilter)) {
    problems.push({
      kind: 'start-missing',
      severity: 'error',
      message: `The start filter '${circuit.startFilter}' does not exist in this policy.`,
      filters: [],
    });
  }

  for (const name of duplicates) {
    problems.push({
      kind: 'duplicate-filter',
      severity: 'error',
      message: `Several filters are named '${name}', so links to it are ambiguous.`,
      filters: [name],
    });
  }

  for (const filter of circuit.filters) {
    for (const [kind, target] of [
      ['success', filter.successNode],
      ['failure', filter.failureNode],
    ] as const) {
      if (target && !names.has(target)) {
        problems.push({
          kind: 'dangling-link',
          severity: 'error',
          message: `'${filter.name}' has a ${kind} path to '${target}', which does not exist.`,
          filters: [filter.name],
        });
      }
    }
  }

  const successorsOf = new Map<string, string[]>();
  for (const filter of circuit.filters) {
    const list = successorsOf.get(filter.name) ?? [];
    for (const target of [filter.successNode, filter.failureNode]) {
      if (target && names.has(target) && !list.includes(target)) {
        list.push(target);
      }
    }
    successorsOf.set(filter.name, list);
  }
  const successors = (node: string) => successorsOf.get(node) ?? [];

  if (circuit.startFilter && names.has(circuit.startFilter)) {
    const reached = new Set<string>([circuit.startFilter]);
    const queue = [circuit.startFilter];
    while (queue.length > 0) {
      for (const next of successors(queue.shift() as string)) {
        if (!reached.has(next)) {
          reached.add(next);
          queue.push(next);
        }
      }
    }
    const unreachable = [...names].filter((name) => !reached.has(name));
    if (unreachable.length > 0) {
      problems.push({
        kind: 'unreachable',
        severity: 'warning',
        message:
          unreachable.length === 1
            ? `'${unreachable[0]}' can never run: no path from the start filter leads to it.`
            : `${plural(unreachable.length, 'filter')} can never run: ${unreachable
                .map((name) => `'${name}'`)
                .join(', ')}.`,
        filters: unreachable,
      });
    }
  }

  for (const component of findLoops(names, successors)) {
    const members = new Set(component);
    const cycle = shortestCycle(component[0], successors, members);
    // A loop is endless when no filter in it can leave it: every member has
    // both a success and a failure path, and all of them stay in the loop.
    const hasExit = component.some((name) => {
      const filter = circuit.filters.find((entry) => entry.name === name);
      if (!filter?.successNode || !filter.failureNode) {
        return true;
      }
      return [filter.successNode, filter.failureNode].some((target) => !members.has(target));
    });
    const path = cycle.map((name) => `'${name}'`).join(' → ');
    problems.push(
      hasExit
        ? {
            kind: 'filter-loop',
            severity: 'warning',
            message: `The flow loops: ${path}.`,
            filters: component,
          }
        : {
            kind: 'endless-loop',
            severity: 'error',
            message: `Endless loop with no way out: ${path}.`,
            filters: component,
          },
    );
  }

  return problems;
}

function findLoops(
  names: Set<string>,
  successors: (node: string) => Iterable<string>,
): string[][] {
  return stronglyConnectedComponents(names, successors)
    .filter(
      (component) =>
        component.length > 1 || [...successors(component[0])].includes(component[0]),
    )
    .map((component) => component.reverse());
}

/** Identifies one policy: the file it lives in plus its name. */
export function policyKey(absolutePath: string, circuitName: string): string {
  return `${absolutePath}::${circuitName}`;
}

interface PolicyRef {
  key: string;
  name: string;
  refs: string[];
  /** Lower-case called policy name → the filters that call it. */
  callers?: Map<string, string[]>;
}

/**
 * Problems between policies: policies that call each other in a circle
 * (directly or through others, including a policy calling itself) and calls
 * to policies that are not in the project. Policies are matched by name,
 * ignoring case, like jump-to-circuit does.
 */
export function diagnosePolicyCalls(policies: PolicyRef[]): Map<string, PolicyProblem[]> {
  const result = new Map<string, PolicyProblem[]>();
  const add = (key: string, problem: PolicyProblem) => {
    const list = result.get(key) ?? [];
    list.push(problem);
    result.set(key, list);
  };

  const byName = new Map<
    string,
    { name: string; keys: string[]; refs: Set<string>; policies: PolicyRef[] }
  >();
  for (const policy of policies) {
    const lower = policy.name.toLowerCase();
    const entry = byName.get(lower) ?? {
      name: policy.name,
      keys: [],
      refs: new Set<string>(),
      policies: [],
    };
    entry.keys.push(policy.key);
    entry.policies.push(policy);
    byName.set(lower, entry);
  }
  // Policy names can contain `/`, so a call (`/Policies/Folder/Name`) is
  // matched against the real names rather than split on `/`.
  const allNames = [...byName.values()].map((entry) => entry.name);
  const callersByTarget = new Map<PolicyRef, Map<string, string[]>>();
  for (const policy of policies) {
    const entry = byName.get(policy.name.toLowerCase())!;
    const targetCallers = new Map<string, string[]>();
    callersByTarget.set(policy, targetCallers);
    for (const ref of policy.refs) {
      const trimmed = ref.trim();
      if (!trimmed) {
        continue;
      }
      const callers = policy.callers?.get(trimmed.toLowerCase()) ?? [];
      const targets = resolvePolicyRef(trimmed, allNames).map((name) => name.toLowerCase());
      if (targets.length === 0) {
        add(policy.key, {
          kind: 'missing-policy-ref',
          severity: 'warning',
          message: `Calls policy '${trimmed}', which is not in this project.`,
          filters: callers,
        });
        continue;
      }
      for (const target of targets) {
        entry.refs.add(target);
        const list = targetCallers.get(target) ?? [];
        targetCallers.set(target, [...list, ...callers.filter((name) => !list.includes(name))]);
      }
    }
  }

  const successors = (node: string) => byName.get(node)?.refs ?? [];
  for (const component of findLoops(new Set(byName.keys()), successors)) {
    const members = new Set(component);
    for (const lower of component) {
      const cycle = shortestCycle(lower, successors, members);
      const path = cycle.map((name) => `'${byName.get(name)!.name}'`).join(' → ');
      for (const policy of byName.get(lower)!.policies) {
        add(policy.key, {
          kind: 'policy-call-cycle',
          severity: 'error',
          message:
            cycle.length === 2
              ? `The policy calls itself: ${path}.`
              : `Circular policy calls: ${path}.`,
          filters: callersByTarget.get(policy)?.get(cycle[1]) ?? [],
        });
      }
    }
  }
  return result;
}

function lastSegment(value: string): string {
  const trimmed = value.trim();
  return trimmed.includes('/') ? (trimmed.split('/').pop() ?? trimmed) : trimmed;
}

function callRefs(circuit: ParsedCircuit): { refs: string[]; callers: Map<string, string[]> } {
  const refs = new Set<string>();
  const callers = new Map<string, string[]>();
  for (const filter of circuit.filters) {
    // `referencedCircuits` can also hold the filter's own success/failure
    // links (simplified XML), which are not policy calls.
    const links = new Set(
      [filter.successNode, filter.failureNode]
        .filter((link): link is string => !!link)
        .map((link) => link.trim().toLowerCase()),
    );
    const called = new Set(
      filter.referencedCircuits.filter(
        (ref) =>
          ref === filter.circuitRef ||
          (!links.has(ref.trim().toLowerCase()) && !links.has(lastSegment(ref).trim().toLowerCase())),
      ),
    );
    if (filter.circuitRef) {
      called.add(filter.circuitRef);
    }
    for (const ref of called) {
      refs.add(ref);
      const lower = ref.trim().toLowerCase();
      const list = callers.get(lower) ?? [];
      if (!list.includes(filter.name)) {
        list.push(filter.name);
      }
      callers.set(lower, list);
    }
  }
  return { refs: [...refs], callers };
}

/**
 * All problems of every policy in the given indexes, keyed by `policyKey`.
 * `override` replaces one policy with a freshly parsed version (the one open
 * in a flow panel), so its calls are checked against the current file.
 */
/**
 * Policy Studio keeps entity type definitions and project metadata in a
 * top-level META-INF folder in every project. Those files are not policies, so
 * Policy Flow neither lists nor checks them.
 */
export function isPolicyFlowIgnored(relativePath: string): boolean {
  const top = relativePath.replace(/\\/g, '/').replace(/^\.\//, '').split('/')[0];
  return top.toUpperCase() === 'META-INF';
}

export function diagnoseProjects(
  indexes: CircuitIndex[],
  override?: { absolutePath: string; circuit: ParsedCircuit },
): Map<string, PolicyProblem[]> {
  const result = new Map<string, PolicyProblem[]>();
  for (const index of indexes) {
    const refs: PolicyRef[] = [];
    for (const file of index.files) {
      if (isPolicyFlowIgnored(file.relativePath)) {
        continue;
      }
      for (const indexed of file.circuits) {
        const circuit =
          override &&
          override.absolutePath === file.absolutePath &&
          override.circuit.name === indexed.name
            ? override.circuit
            : indexed;
        const key = policyKey(file.absolutePath, circuit.name);
        const own = diagnoseCircuit(circuit);
        if (file.parseError) {
          own.unshift(parseErrorProblem(file.parseError));
        }
        result.set(key, own);
        refs.push({ key, name: circuit.name, ...callRefs(circuit) });
      }
    }
    for (const [key, problems] of diagnosePolicyCalls(refs)) {
      result.set(key, [...(result.get(key) ?? []), ...problems]);
    }
  }
  return result;
}

/** The policy file is not valid YAML/XML; what is shown is a best-effort reading. */
export function parseErrorProblem(error: string): PolicyProblem {
  return {
    kind: 'parse-error',
    severity: 'error',
    message: `The policy file is not valid (${error}); the flow shown is a best-effort reading.`,
    filters: [],
  };
}

export function summarizeProblems(problems: PolicyProblem[]): PolicyProblemSummary | undefined {
  if (problems.length === 0) {
    return undefined;
  }
  const sorted = [...problems].sort((a, b) =>
    a.severity === b.severity ? 0 : a.severity === 'error' ? -1 : 1,
  );
  return {
    errors: problems.filter((problem) => problem.severity === 'error').length,
    warnings: problems.filter((problem) => problem.severity === 'warning').length,
    messages: sorted.map((problem) => problem.message),
  };
}
