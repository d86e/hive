# Distributed Hive (hive sync) — design

Status: draft for implementation. Scope: **Model A (hub + headless workers)**.
Model B (federated queens) is recorded at the end as a future direction.

## 1. Goals and non-goals

Goals: many machines run workers against one repository without a server or daemon; state stays in git refs; a queen on the hub sees other nodes; adding a node is configuration only (SSH target), no discovery protocol.

Non-goals: no automatic node discovery, no gossip, no consensus protocol; no multi-writer task tree; no message broker, database or coordinator beyond the hub.

## 2. Topology

hub (queen + full hive) owns refs/hive/v1/**; workers are headless (hive-runner) and fetch/push over SSH.

- The hub is the only writer of task definitions (add/edit/split/supersede/rm).
- Workers only: read tasks, CAS-claim, execute, write lease/run results and push code commits.
- Workers never run a queen and never reshape the tree.

## 3. Configuration

Per repository, .hive/sync.json:

    {"v":1,"role":"hub","remote":"git@host:/srv/hive/panel.git","name":"m2","heartbeatSec":30,"claimTtl":"10m","pushRetries":3}

- remote is a plain SSH address; auth is the user's existing passwordless key.
- name defaults to hostname; must be unique.
- Workers set role worker; a worker without remote refuses to start.

## 4. Refs to synchronize

| Ref | Direction | Writer |
| tasks | hub -> workers, worker claims via CAS | hub / claim |
| lease | both | announcement |
| board | both | presence |
| mode | hub -> workers | hub |
| nodes/<name> | node -> hub | each node |
| runs/<task> | worker -> hub | worker |

hive sync once fetches all and pushes only refs this node owns (nodes/<name>, and task/lease/batch writes performed under CAS).

## 5. Node registration and visibility

nodes/<name> is a blob:

    {"v":1,"name":"m2","host":"m2.local","role":"worker","startedAt":"...","heartbeatAt":"...","ttlSec":90,"hiveVersion":"1.6.0","labels":["coder"]}

- Each node rewrites its blob every heartbeatSec and pushes.
- Online when now - heartbeatAt < ttlSec, otherwise offline.
- hive nodes list shows name, role, online, last beat, running tasks.
- The hub releases/reopens claims whose node is offline past lease TTL; workers never do this for other nodes.

## 6. Claim protocol (remote CAS)

1. Worker fetches tasks ref; selects a ready task.
2. Reads current ref value old.
3. Builds next tree with the task claimed (owner=name, lease expiry).
4. git push --force-with-lease=refs/hive/v1/tasks:<old> <remote> <new>.
5. On rejection: refetch, re-evaluate, retry up to pushRetries with jitter, then idle.
6. On success: owns claim until lease expiry; renewals follow the same CAS loop.

The hub uses the same CAS for edits and results; workers never overwrite a tree they did not base on the latest ref.

## 7. Execution and results

- Worker runs the task as today (same runner, same acceptance).
- Code commits are pushed to refs/heads/hive/<name>/<task-id>; the task result records the sha.
- Result write: update the task (done/failed) plus runs/<task> with status, output tail, commit, node.
- A failed push leaves the task claimed until lease expiry; the hub reopens it.

## 8. Failure modes

| Failure | Behavior |
| hub unreachable | workers finish current task then idle; no new claims |
| worker dies | claim until lease TTL; hub reopens; node offline |
| push rejected | retry with fresh ref; never force-push over newer tree |
| two hubs | unsupported; config names one hub; workers verify nodes/<hub> |
| clock skew | leases use absolute writer timestamps; tolerance is lease TTL |

## 9. CLI surface

    hive sync init --role worker --remote git@host:/srv/hive/panel.git --name m2
    hive sync once
    hive sync loop
    hive nodes list [--json]

hive sync once is also what the runner calls before each dispatch round.

## 10. Queen awareness

- hive board and supervisor status include nodes: name, online, running task count.
- Panel shows a nodes section (name, state, last heartbeat, current task).
- Queen contract: workers on other nodes follow the same lease/announcement rules; work is assigned only through the task tree, never by messaging nodes.

## 11. Model B (future, not implemented)

Federated queens: every node runs a queen, nodes discover each other after connecting to one, agents announce a claim before taking it. Requires a multi-writer task tree (CRDT or elected leader), cross-node dependencies and a discovery protocol. Strictly heavier; recorded as future only.
