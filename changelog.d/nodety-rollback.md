## Type system (Track A)

- The checker's rollback registry now covers node types through an opt-in journal, so a later pass can redo a subtree's check; nothing uses it yet and self-compile cost is unchanged within 0.1%.
