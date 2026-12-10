"""Runs main.py for one sandbox job: charts are saved, tables print wide."""

import os
import runpy
import sys

try:
    import resource

    _cpu = max(5, min(int(os.environ.get("SANDBOX_CPU_SECONDS", "60")), 120))
    resource.setrlimit(resource.RLIMIT_CPU, (_cpu, _cpu + 2))
    _memory = 2 * 1024 * 1024 * 1024
    resource.setrlimit(resource.RLIMIT_AS, (_memory, _memory))
    resource.setrlimit(resource.RLIMIT_FSIZE, (50 * 1024 * 1024, 50 * 1024 * 1024))
    resource.setrlimit(resource.RLIMIT_NPROC, (256, 256))
    resource.setrlimit(resource.RLIMIT_NOFILE, (256, 256))
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
except Exception:  # noqa: BLE001 - non-POSIX or restricted container
    pass

OUT_DIR = os.path.abspath("output")
os.makedirs(OUT_DIR, exist_ok=True)
MAX_AUTO_CHARTS = 12

# Set up plotting before the user's code so plt.show() saves the figure.
# (Configured eagerly: hooking the import makes Python load pyplot twice.)
import matplotlib  # noqa: E402

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

plt.rcParams.update({"figure.dpi": 110, "figure.autolayout": True})
_saved = [0]
_next_idx = [1]


def _save_figures(*_args, **_kwargs):
    for number in plt.get_fignums():
        if _saved[0] >= MAX_AUTO_CHARTS:
            break
        figure = plt.figure(number)
        while os.path.exists(os.path.join(OUT_DIR, f"chart_{_next_idx[0]}.png")):
            _next_idx[0] += 1
        target = os.path.join(OUT_DIR, f"chart_{_next_idx[0]}.png")
        _next_idx[0] += 1
        _saved[0] += 1
        figure.savefig(target, dpi=144, bbox_inches="tight")
    plt.close("all")


plt.show = _save_figures

try:
    import pandas as pd  # noqa: E402

    pd.set_option("display.width", 160)
    pd.set_option("display.max_columns", 40)
    pd.set_option("display.max_rows", 80)
except Exception:  # noqa: BLE001 - pandas is optional for a run
    pass

sys.argv = ["main.py"]
try:
    runpy.run_path("main.py", run_name="__main__")
finally:
    # Figures the code made but never showed are kept too.
    try:
        _save_figures()
    except Exception:  # noqa: BLE001
        pass
