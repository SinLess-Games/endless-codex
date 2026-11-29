"""Configure the local OTLP exporter without printing or committing secrets."""
import getpass
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

root = Path(__file__).resolve().parents[2]
target = root / ".dev.vars"

def main():
    if not sys.stdin.isatty() or not sys.stderr.isatty():
        raise SystemExit("Run this interactively in your own terminal.")
    if subprocess.run(["git", "check-ignore", "-q", ".dev.vars"], cwd=root).returncode != 0:
        raise SystemExit("Refusing to write a non-ignored credential file.")
    if not target.is_file() or target.is_symlink():
        raise SystemExit("Create the ignored local .dev.vars file first.")
    original = target.read_text()
    if not re.search(r"^APP_ENV=development$", original, re.M):
        raise SystemExit("Not a development configuration; refusing to modify.")
    endpoint = input("Grafana Cloud OTLP base URL: ").strip().rstrip("/")
    instance = input("OTLP instance ID: ").strip()
    token = getpass.getpass("Development write-scoped Cloud Access Policy token: ").strip()
    if not re.fullmatch(r"https://otlp-gateway-[a-z0-9-]+\.grafana\.net/otlp", endpoint):
        raise SystemExit("Gateway does not match the current approved endpoint profile.")
    if not re.fullmatch(r"[0-9]{1,32}", instance):
        raise SystemExit("Invalid numeric OTLP instance ID.")
    if not re.fullmatch(r"[!-~]{1,4096}", token) or not re.fullmatch(r"[A-Za-z0-9_=-]+", token):
        raise SystemExit("Token format is unsupported. No changes made.")
    if input("Enable development metrics, logs and traces (may incur ingestion charges)? [y/N] ").strip().lower() != "y":
        raise SystemExit("No changes made.")
    changes = {
        "GRAFANA_OTLP_ENDPOINT": endpoint,
        "GRAFANA_OTLP_INSTANCE_ID": instance,
        "GRAFANA_OTLP_TOKEN": token,
        "OTLP_QUEUE_ENABLED": "true",
        "OTLP_METRICS_ENABLED": "true",
        "OTLP_LOGS_ENABLED": "true",
        "OTLP_TRACES_ENABLED": "true",
    }
    updated = original
    for key, value in changes.items():
        updated, count = re.subn(r"^" + key + r"=.*$", lambda _: key + "=" + value, updated, flags=re.M)
        if count != 1:
            raise SystemExit("Missing or duplicate setting: " + key)
    if target.read_text() != original:
        raise SystemExit("File changed concurrently; retry.")
    fd, tmp = tempfile.mkstemp(prefix=".dev.vars.", dir=root)
    try:
        with os.fdopen(fd, "w") as out:
            out.write(updated)
        os.replace(tmp, target)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)
    print("Local configuration saved with restricted permissions. Restart the local Worker; actual delivery still requires verification.")

if __name__ == "__main__":
    main()
