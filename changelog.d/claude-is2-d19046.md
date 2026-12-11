## Type system (Track A)

- **D19047 closed:** a call through a local binding of an un-annotated function whose `Map()` the caller writes (`const g = ret; g(h).set(...)`) runs; an instance builds the call at its own copy of the read.
