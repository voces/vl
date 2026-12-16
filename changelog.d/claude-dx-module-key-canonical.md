## Self-hosting & modules (Track H)

- A module imported by two spellings of one path (`../y` and `../../p/y`, climbing past the working directory) is one module: it runs once and its exports no longer read as redeclared (D19724). Every module key goes through one function.
