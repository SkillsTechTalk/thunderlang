# Runs one workload batch again and again in this one process and times each batch (the warm work).
#   python3 python.py <module folder> <workload> <seed> <size> <warmups> <samples>
# Used for handwritten Python and for the Python Thunder generates: the module in <module folder> is workloads.py
# either way. Prints one JSON line: the answer, the time to make the inputs, and one time per measured batch (ns).
# A batch that fails prints the error to stderr and exits 1.
import json
import sys
import time

WORKLOADS = {"refunds": ("make_requests", "decide_refunds"), "invoices": ("make_invoices", "total_invoices"), "orders": ("make_orders", "sum_orders")}


def main():
    folder, workload, seed, size, warmups, samples = sys.argv[1], sys.argv[2], *map(int, sys.argv[3:7])
    sys.path.insert(0, folder)
    import workloads as m  # noqa: E402

    make, work = (getattr(m, n) for n in WORKLOADS[workload])
    t0 = time.perf_counter_ns()
    data = make(seed, size)
    make_ns = time.perf_counter_ns() - t0
    answer = None
    for _ in range(warmups):
        answer = work(data)
    times = []
    for _ in range(samples):
        t0 = time.perf_counter_ns()
        got = work(data)
        times.append(time.perf_counter_ns() - t0)
        # Every answer is kept and compared, so no batch can be skipped as unused.
        if answer is not None and got != answer:
            raise SystemExit(f"batches gave different answers: {answer!r} and {got!r}")
        answer = got
    print(json.dumps({"result": answer, "make_ns": make_ns, "samples_ns": times}))


if __name__ == "__main__":
    try:
        main()
    except SystemExit:
        raise
    except BaseException as e:  # the workload's own failure: report it, exit 1
        print(f"{type(e).__name__}: {e}", file=sys.stderr)
        sys.exit(1)
