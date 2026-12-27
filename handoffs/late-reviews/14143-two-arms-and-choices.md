# #14143 at 0c30779da8: fix (sent to its author)
1. `r/20.vl`: an outside use in a function that also has an `is` arm isn't counted (`apartIn`), so a valid program is refused.
2. `r/4`, `5`, `7.vl`: `includes`, `indexOf`, `join`, `concat` in two arms count as uses; T6.1 says that a method which doesn't write fixes nothing.
3. `r/24.vl`: a whole number becomes a decimal beside a boolean arm; right on master. A nested number choice beside a boolean or a list was wrong on master already.
Tools: choice.py (choices with texts, booleans, variables, 9 places), arms.py (`is` arms behind functions, with an outside use).
