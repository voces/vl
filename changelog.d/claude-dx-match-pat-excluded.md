## Type system (Track A)

- A `match` over a narrowed scrutinee accepts a pattern that only an excluded member could match, in every arm vocabulary, and warns that it never matches: a `null` arm over a narrowed string literal set, a literal or `const` of another member, one pattern of an or-pattern (D19686).
