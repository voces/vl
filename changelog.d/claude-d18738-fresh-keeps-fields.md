## Type system (Track A)

- A fresh record literal delivered as a narrower record whose field storage differs keeps its extra fields, so `==` and reads of the source see them (T4.3, T4.6; D18738). `==` where an extra field sorts first is refused, filed D19842.
