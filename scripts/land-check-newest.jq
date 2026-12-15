# The checks land-check.sh holds the PR on: each check's NEWEST run on the head, across every
# check suite, judged alone. A newer run supersedes an older one in either direction, so a
# cancelled duplicate cannot block and an older success cannot hide a newer red. A matrix job
# cancelled before it expanded keeps its bare name (`record`), or its name template when the job
# names itself (`checks (${{ matrix.part }})`); a newer leg of it (`record (…)`, `checks (suites)`)
# supersedes it. Input: the check runs as one array (`jq -s`); output: the name of each check
# whose newest run is not a completed success or skip, an unfinished newest run included.
# Kind: ci
def stem: sub(" \\(\\$\\{\\{[^}]*\\}\\}\\)$"; "");
def leg_after($r): ($r.name | stem) as $s | (.name | startswith($s + " (")) and .name != $r.name and .started_at > $r.started_at;
. as $all
| group_by(.name)
| map(sort_by([.started_at // "", .completed_at // ""]) | last)
| map(select(. as $r | ($r.conclusion == "cancelled" and any($all[]; leg_after($r))) | not))
| .[]
| select(.status != "completed" or (.conclusion != "success" and .conclusion != "skipped"))
| .name
