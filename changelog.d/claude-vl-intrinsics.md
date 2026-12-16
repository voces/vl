## Self-hosting & modules (Track H)

- **`vl:intrinsics`:** the numeric intrinsics can be imported, as `__sqrt__` and the rest from `vl:intrinsics`, or under their plain names from `std:math` (`import { sqrt, clz } from "std:math"`); each binds the intrinsic itself. They stay ambient too, for now.
