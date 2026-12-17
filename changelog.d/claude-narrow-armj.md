## Type system (Track A)

- A hole value written in one `if` arm into an annotated union `let` now joins the other path's fact at each instance, so a later `is` arm is no longer stamped dead (D18804).