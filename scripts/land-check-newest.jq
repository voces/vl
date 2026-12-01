# The checks land-check.sh holds the PR on: each check's NEWEST run on the head, across every
# check suite, judged alone. A newer run supersedes an older one in either direction, so a
# cancelled duplicate cannot block and an older success cannot hide a newer red. Input: the
# check runs as one array (`jq -s`); output: the name of each check whose newest run is not a
# completed success or skip, an unfinished newest run included.
group_by(.name)
| map(sort_by([.started_at // "", .completed_at // ""]) | last)
| .[]
| select(.status != "completed" or (.conclusion != "success" and .conclusion != "skipped"))
| .name
