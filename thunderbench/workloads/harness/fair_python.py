# The fair comparison's harness for Python (fair.mjs), for handwritten Python and for the Python Thunder generates:
# makes the inputs, runs the warm-up batches, says "ready", then runs one batch for each "run" line on stdin.
#   python3 fair_python.py <module folder> <module> <make> <work> <seed> <size> <warmups>
# Prints one JSON line per batch: its time (ns) and its answer. A batch that fails prints the error to stderr and
# exits 1.
import json
import sys
import time


def main():
    folder, module, make_name, work_name = sys.argv[1:5]
    seed, size, warmups = map(int, sys.argv[5:8])
    sys.path.insert(0, folder)
    m = __import__(module)
    make, work = getattr(m, make_name), getattr(m, work_name)
    t0 = time.perf_counter_ns()
    data = make(seed, size)
    make_ns = time.perf_counter_ns() - t0
    for _ in range(warmups):
        work(data)
    print(json.dumps({"ready": True, "make_ns": make_ns}), flush=True)
    for line in sys.stdin:
        cmd = line.strip()
        if cmd == "end":
            break
        if cmd != "run":
            continue
        t0 = time.perf_counter_ns()
        got = work(data)
        ns = time.perf_counter_ns() - t0
        print(json.dumps({"ns": ns, "result": got}), flush=True)


if __name__ == "__main__":
    try:
        main()
    except SystemExit:
        raise
    except BaseException as e:  # the workload's own failure: report it, exit 1
        print(f"{type(e).__name__}: {e}", file=sys.stderr)
        sys.exit(1)
