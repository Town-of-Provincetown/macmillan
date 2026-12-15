# Pages recovery

Each deployment publishes all environments. Immediately before production the workflow checks the live production revision and HTTP response in this run's staging publication. The exact pages-staging archive is the recovery copy. It has no server-side database. Only the matching failed publication may be replaced. A previous publication still live is checked in place. Unknown markers or unexpected branch changes stop recovery.

For a missing or duplicate Pages artifact, check the current branch tips, production hold and live publication first. If production never started and the candidate is still current, start a fresh **Alpha build** on `development`. Rerunning an upload in the same workflow run can leave duplicate artifacts. Never use a check from a stopped run to advance a branch.

The production-hold tag blocks later publications while recovery is unresolved. Actions reports the failed run even after a successful restore. Review the failed run, reconcile any recovery commit into development, verify the restored site and remove only the reviewed hold tag before resuming. Start a fresh development build. Do not rerun isolated production jobs.

Run `bash scripts/test-pages-recovery.sh` for simulated failures against a disposable Git remote. A relay recovery stages a commit under `recovery-pending/<run-id>`. The release app verifies its parent and previous production tree before advancing production. Never push a recovery commit directly.

The Railway relay is production-only. Verify its active Railway deployment, watched source paths and live /api/health before production. When watched files change, also require success for the new SHA. If recovery involves changed telemetry writers, container runtime or asset registry, stop for review of the persisted JSON. Never reset the volume. After a safe recovery commit, verify the relay and restore the Pages archive.
