## Infrastructure (Track F)

- The parser's token list is now read through `tokKind`/`tokText`/`tokStart`/`tokLine`/`tokCol`/`tokStreamLen` instead of `P.toks[i].field`, with no layout change; it is the step that lets a later change store tokens as columns.
