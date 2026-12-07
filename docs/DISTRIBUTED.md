# Distributed Hive (hive sync) — design

Status: draft. Scope: **hub-and-spoke mode (one hub + headless workers)**. The federated mode is recorded at the end as a future direction.

## 1. Goals and non-goals

Goals: many machines run workers against one repository without a server or daemon; state stays in git refs; the queen on the hub sees which nodes are working; adding a node is configuration only (SSH target).

Non-goals: no discovery protocol; no multi-writer task tree; no message broker or database; **no heartbeat service and no extra node refs** — liveness is derived from leases that already exist.

## 2. Topology

hub (queen + full hive) owns refs/hive/v1/**; workers are headless (hive-runner) and fetch/push over SSH.

- The hub is the only writer of task definitions (add/edit/split/supersede/rm).
- Workers only: read tasks, CAS-claim, execute, push code commits and results.
- Workers never run a queen and never reshape the tree.

## 3. Configuration

Per repository, .hive/sync.json:

    {"v":1,"role":"hub","remote":"git@host:/srv/hive/panel.git","name":"m2","claimTtl":"10m","pushRetries":3}

- remote is a plain SSH address; auth is the user's existing passwordless key.
- name defaults to hostname and must be unique.
- Workers set role worker; a worker without remote refuses to start.

## 4. Refs to synchronize

| Ref | Direction | Writer |
| tasks | hub -> workers; claim writes via CAS | hub / claim |
| lease | both | announcement |
| board | both | presence |
| mode | hub -> workers | hub |
| runs/<task> | worker -> hub | worker |

hive sync once fetches all of them and pushes the refs this node changed (task CAS, lease, run, code branch). There is no dedicated node ref.

## 5. Node liveness (derived, no heartbeat)

A node is **online** iff it holds at least one unexpired lease (claim/announcement) in refs/hive/v1/lease.

- node name comes from the owner field of the lease (configured `name`);
- last activity is the newest lease timestamp for that node;
- current task is the task named by that lease;
- offline = all leases expired; the hub reopens claims whose lease expired, exactly as today.

hive nodes list reads the lease ref and prints node, online, last activity, current task. No process writes a heartbeat, and nothing needs to run on a node that is idle.

## 6. Claim protocol (remote CAS)

1. Worker fetches the tasks ref; selects a ready task.
2. Reads current ref value old.
3. Builds the next tree with the task claimed (owner = <name>, lease expiry) and an announcement.
4. git push --force-with-lease=refs/hive/v1/tasks:<old> <remote> <new>; same for lease.
5. On rejection: refetch, re-evaluate, retry up to pushRetries with jitter, then idle.
6. On success the worker owns the claim until lease expiry; renewals use the same CAS loop.

The hub uses the same CAS for edits and results; no side ever overwrites a tree it did not base on the latest ref.

## 7. Execution and results

- Worker runs the task as today (same runner, same acceptance).
- Code commits are pushed to refs/heads/hive/<name>/<task-id>; the task result records the sha.
- Result write: update the task (done/failed) plus runs/<task> with status, output tail, commit, node.
- A failed push leaves the task claimed until lease expiry; the hub reopens it.

## 8. Failure modes

| Failure | Behavior |
| hub unreachable | workers finish the current task then idle; no new claims |
| worker dies | claim until lease TTL; hub reopens; node disappears from the online list |
| push rejected | retry with a fresh ref; never force-push over a newer tree |
| two hubs | unsupported; config names one hub |
| clock skew | leases use absolute writer timestamps; tolerance is the lease TTL |

## 9. CLI surface

    hive sync init --role worker --remote git@host:/srv/hive/panel.git --name m2
    hive sync once
    hive sync loop --interval 30
    hive nodes list [--json]

hive sync once is also what the runner calls before each dispatch round. sync loop is a foreground process; there is no daemon.

## 10. Queen awareness

- hive board and supervisor status include nodes derived from leases (name, online, last activity, current task).
- The panel shows the same list.
- Queen contract: workers on other nodes follow the same lease/announcement rules; work is assigned only through the task tree, never by messaging nodes.

## 11. Federated mode (future, not implemented)

The federated mode (federated queens): every node runs a queen, nodes discover each other after connecting to one, agents announce a claim before taking it. Requires a multi-writer task tree (CRDT or elected leader), cross-node dependencies and a discovery protocol. Strictly heavier than hub-and-spoke; recorded as future only.
