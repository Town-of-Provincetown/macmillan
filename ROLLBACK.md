# Pages recovery

Each deployment publishes all environments. Immediately before production the workflow checks the live production revision and HTTP response in this run's staging publication. The exact pages-staging archive is the recovery copy. It has no server-side database. Only the matching failed publication may be replaced. A previous publication still live is checked in place. Unknown markers or unexpected branch changes stop recovery.

For a missing or duplicate Pages artifact, check the current branch tips, production hold and live publication first. If production never started and the candidate is still current, start a fresh **Alpha build** on `development`. Rerunning an upload in the same workflow run can leave duplicate artifacts. Never use a check from a stopped run to advance a branch.

The production-hold tag blocks later publications while recovery is unresolved. Actions reports the failed run even after a successful restore. Review the failed run, reconcile any recovery commit into development, verify the restored site and remove only the reviewed hold tag before resuming. Start a fresh development build. Do not rerun isolated production jobs.
