# MacMillan Pier digital twin

MacMillan is Alpha. Only a person may approve a classification change.
Push completed experiments to `development`. Use `staging` to review a candidate.
For a production release, run `scripts/push-alpha.sh production <commit>` to build and push the exact commit.
Agents may release a successful build directly without a PR or human approval.
Keep shared branch history intact. Never promote unrelated changes.
Check the matching Pages revision and open the site after deployment. See README.md for URLs.
