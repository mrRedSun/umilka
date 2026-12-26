# The app keeps the queue and connects to compile workers

The app does everything except compiling. Compile jobs wait in its memory, and it gives each one to a compile worker that is free: the service of [ADR 0002](0002-nsjail-per-job-inside-a-dedicated-vm.md), one for each address in `COMPILER_URL`. The first setup is one small worker that takes one job at a time. More workers are more addresses.

## Why

- **The app connects to the workers. They do not fetch jobs.** A worker's VM then needs no way out at all, and somebody who breaks out of a jail reaches nothing. Fetching would need a way from every VM to the app, and an endpoint there that trusts the VMs.
- **The queue is in the app's memory.** There is one app, the learner waits for the answer on the open request, and a compile is cheap to repeat. After a restart nobody waits for the old jobs any more, so there is nothing to keep, and the database knows nothing about jobs that wait.
- **There is one queue.** A worker has none of its own (`COMPILER_QUEUE` is 0). A job that waits inside a busy worker could not go to another one that becomes free, and nobody could say whose turn it is.
- **The worker says how many jobs it takes** (`slots` in `/v1/health`). A second number in the app's settings would have to be kept equal by hand. A worker of an older release does not say it, and gets one job at a time.
- **One token and one private CA serve all workers.** No worker can reach another, and none has anything that another one lacks, so a token of its own would protect nothing. Each has its own key and certificate, with its own name in it.

## The seam

The queue is application code (`packages/app/src/compile-queue.ts`) and the workers are infrastructure (`packages/infra/src/compile-pool.ts` and `compile-worker.ts`). Between them is the port `CompileWorkers`, which knows only slots: take one if one is free, or wait until one may be free.

The queue asks for a slot first and decides then who gets it. The other way round, with a port that takes a job and finds a place for it, the order would be made where the network is, or a job could be promised to a worker that has just gone. So the queue does not know how many workers there are, and the pool does not know who waits.

The pool does not count what is free. It subtracts the jobs a worker has from the slots it has, each time it is asked. A worker that goes, comes back or changes its number in the middle of a job can then make no slot appear twice.

## The rules

- **Learners take turns.** One turn is a whole Run or Check. The two programs of a Check stay together, because half a Check is of no use, and with one slot taking turns between them would make both learners wait longer.
- **A job is repeated once, and only when its worker was lost**: the connection failed or broke, or the worker was stopping. The worker is two containers, and its jail can go first. Then the service says so (`JailLost`), and that counts as lost too. Every other answer counts, also a limit, a compile error or a fault. The job is next then, before everybody else. A program that brings its worker down costs two workers a restart, not all of them.
- **The time for a compile starts when a worker has the job** (`COMPILE_TIMEOUT_MS`, 20 s). Nobody waits longer than 30 s for that moment, also for the second try. So there is an answer after 50 s at the latest, and the reverse proxy waits 60 s. Who waited in vain is told that many programs are being compiled.
- **Without any worker a job waits 10 s**, long enough for a worker that is only started again. When all have been away for longer, the learner hears it as soon as each has been asked once more.
- **A worker gets jobs only after it has answered well.** After anything that went wrong it is asked again before the next job. The pauses grow from 1 s to 30 s. One that is idle is asked every minute; one that works is left alone, because it may have a single core. A machine that vanishes during a job is noticed by the kernel after about 12 s.

## Considered options

- **Workers that fetch jobs** make adding one easier, because the app needs no address. Rejected for the way out they need, above.
- **A queue in the database or in a service of its own** would survive a restart and serve several apps. There is one app, and nobody waits for an old job.
- **A load balancer in front of the workers.** It knows neither turns nor slots, and one more program would have to be looked after.
- **Strictly first come, first served.** It is simpler. With one slot, somebody who presses Run six times holds up everybody.

## Consequences

- `COMPILE_CONCURRENCY` is gone. A line with it does nothing.
- Two apps in front of one worker do not know of each other. The worker then says that it is busy, and the app asks again for two seconds. Where several apps share one on purpose, as in our tests, give it a queue.
- A second app for the same learners needs another decision about the queue.
- Learners are not told their place in the queue.
