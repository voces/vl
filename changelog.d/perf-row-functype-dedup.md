## Infrastructure (Track F)

- Filed D19866: the emitter writes one functype per function (25,200 for 3,110 distinct shapes in the seed); a built interning pass cut the entries to 3,123 and the seed by 149 KB but left `print("hi")` at 31 ms, so the row records the measurement and the host-floor profile.
