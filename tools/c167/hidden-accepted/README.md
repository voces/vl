# Accepted mistakes that both-cores files under "other error"
`accepted.tsv`: test case, line, number of errors today's compiler still gives, its first message. Measured with the core of #14199 (299bde89).

How: a case that expects several errors is "other error" when one is missing, and that group never fails the check. For every such case `missed.vl` (copy it into scripts/) lists the expected lines that get no error. `isolate.py` then blanks each line the new core complains about, until it is silent, and keeps the cases that today's compiler still refuses. The blanked copy stays in /tmp/s5/iso/tests/cases. The whole run takes 5 seconds.

A row is a candidate: some are right by the spec (T8.3, T9.14, `readonly` records) and then belong in known.txt with their rule. 12 more cases never became silent and are not judged.
