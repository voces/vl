# Random functions with `<T>` or no annotation, with known answers
`mkdir D; vl run gent.vl -- D SEED COUNT [refuse|bare]` writes programs, `sh grun.sh "/path/to/vl" D` runs them.
`refuse` draws calls that must be refused, `bare` leaves `<T>` out. `python3 -I shrinkone.py D gN VL` prints the function that differs.
