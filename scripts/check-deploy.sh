#!/bin/sh
# Is GitHub Pages on, and how did the last Pages deploys go?
# The published page itself may not be reachable from a cloud session, so
# this reads the repository and its workflow runs through the GitHub API.
REPO="${REPO:-edwinlatchford/trip-companion}"
gh api "repos/$REPO" --jq '"visibility: \(.visibility)  pages: \(.has_pages)  last push: \(.pushed_at)"'
gh api "repos/$REPO/actions/runs?per_page=5" \
  --jq '.workflow_runs[] | "\(.name)  \(.head_sha[0:7])  \(.status)  \(.conclusion // "-")  \(.updated_at)"'
