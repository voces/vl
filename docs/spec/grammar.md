# Grammar

The whole syntax of VL in one place. The chapters say what each form means. Where this page and a
chapter differ, the chapter counts.

A program that fits the grammar can still be refused. [G9](#g9) lists the common cases that have to
do with its form. The rules about names and types are in the chapters. Syntax that a chapter marks as
planned is not here.

## <a id="g1"></a>G1. How to read it

| notation | meaning |
| --- | --- |
| `"if"` | this word or symbol |
| `[ a ]` | `a`, or nothing |
| `{ a }` | `a` any number of times, also none |
| `a \| b` | `a` if it fits here, else `b` |
| `&a`, `!a` | goes on only if `a` fits next, or only if it does not; takes nothing itself |
| `_` | any number of line breaks, also none |
| `NAME`, `STRING`, … | a word or symbol from [G2](#g2) |

- **The order of alternatives counts.** The first one that fits is taken, and each `[ ]` and `{ }`
  takes as much as it can. So every text has one reading.
- **A line break** may stand only where the grammar has `_`, `NL` or `end`.
- **White space and comments** may stand between any two words or symbols, but not inside one.
  Line breaks may too inside the `\{…}` of a string, but not in a block there.

## <a id="g2"></a>G2. Words and symbols

These are read first, before the rest of the grammar. The longest one that fits is taken
([lexical.md L9.1](lexical.md#l9-1)).

| name | what it is |
| --- | --- |
| `NAME` | a name that is no keyword ([lexical.md L3.1](lexical.md#l3-1), [L3.2](lexical.md#l3-2)). The words of [L3.3](lexical.md#l3-3) are names too |
| `NUMBER` | `10`, `0xFF`, `1.5e3`, without a sign ([lexical.md §5](lexical.md)) |
| `CHAR` | `'c'` ([lexical.md L6.1](lexical.md#l6-1)) |
| `STRING` | `"…"` without a `\{` in it ([lexical.md L7.1](lexical.md#l7-1)) |
| `STRING_START`, `STRING_MIDDLE`, `STRING_END` | the parts of a string around its `\{…}`: from the `"` to the first `\{`, from a `}` to the next `\{`, and from the last `}` to the `"` ([lexical.md L7.3](lexical.md#l7-3)) |
| `LABEL` | `@name`, where the name may be a keyword ([lexical.md L8.1](lexical.md#l8-1)) |
| `NL` | a line break |
| `END` | the end of the file |
| `CLOSE` | a `>` that ends type arguments or parameters. It can be the first part of a longer symbol: `>>` in `Box<Box<i32>>` is two of them |
| `MINUS` | a `-` between two values, also after line breaks if it continues the line above ([G3](#g3)) |

## <a id="g3"></a>G3. Where a statement ends

A statement ends at a `;`, at a line break, or before the `}` of its block:

```ebnf
end = ( ";" | NL ) { ";" | NL }
```

If a statement can go on after a line break, it does. The grammar has a `_` at each of these places
([lexical.md L4.2](lexical.md#l4-2)):

- **Before** an operator between two values, `as`, `is`, `.` and `?.`.
- **After** an operator between two values, a `=>`, the `=` of a type declaration, and the `:` of a
  field in a record literal or of a named argument.
- **Around** the parts of a list, a record literal, a call's arguments, a parameter list, a type
  argument list, a record type, a pattern and the names of an `import`, and around the arms of a `match`.
  A type argument list after a value has one around its parts only if one directly follows its `<`.
  The `{` of a `for` pattern has none after it.
- **Before** `else`.

There is none after the `=` of a `let` or `const`, or before the `{` of a body, except after a
`=>`.

`-` can also start a value, so a line that starts with one is a `MINUS` only if one of these holds
([lexical.md L4.3](lexical.md#l4-3), [L4.4](lexical.md#l4-4)):

- A space or a tab follows the `-`.
- The nearest open bracket is that of a group, a call, an index, a list, a record literal or the `\{…}`
  of a string, not that of a block.

In a `match`, a line such as `-1 => …` always starts a new arm.

## <a id="g4"></a>G4. Programs and modules

```ebnf
program = [ end ] { ( import | reexport ) ( end | &END ) }
          { ( reexport | toplevel ) ( end | &END ) } END

import = "import" importNames "from" STRING
reexport = "export" importNames "from" STRING
importNames = "{" _ [ importName { _ "," _ importName } _ [ "," _ ] ] "}"
importName = NAME [ "as" NAME ]

toplevel = [ "export" ] extern
         | [ "export" ] ( variable | function | getter | typeDeclaration )
         | statement

extern = "extern" "function" NAME externParameters [ ":" type ]
       | "extern" ( "let" | "const" ) NAME ":" type
externParameters = "(" _ [ externParameter { _ "," _ externParameter } _ [ "," _ ] ] ")"
externParameter = NAME ":" type

getter = "get" NAME "(" _ "self" ":" type _ [ "," _ ] ")" ":" type functionBody
```

See [modules.md M2.1](modules.md#m2-1), [M3.1](modules.md#m3-1) and [M4.1](modules.md#m4-1), and
[expressions.md E11.5](expressions.md#e11-5) for getters.

## <a id="g5"></a>G5. Statements

```ebnf
statement = variable | function | typeDeclaration
          | if | loop | break | continue | return
          | emptyValue | &recordStart expression | !emptyBlock block
          | !"{" expression

block = "{" [ end ] [ statement { end statement } [ end ] ] "}"
emptyBlock = "{" _ "}"
emptyValue = emptyBlock &( [ end ] "}" )

variable = ( "let" | "const" ) pattern [ ":" type ] "=" expression
         | ( "let" | "const" ) NAME [ ":" type ] [ "=" expression ]
pattern = "{" _ patternField { _ "," _ patternField } _ [ "," _ ] "}"
patternField = fieldName ":" NAME | NAME

if = "if" expression branch [ _ "else" ( if | branch ) ]
branch = &recordStart expression | block

loop = [ LABEL ] while | fieldWalk | memberWalk | [ LABEL ] for | LABEL block
while = "while" expression block
for = "for" ( !( "{" NL ) pattern | NAME ) [ "," NAME ] "in" expression [ range ] block
range = ( "to" | "until" ) expression [ "step" expression ]
fieldWalk = "for" "field" !"in" NAME [ ":" NAME ] "in" type block
memberWalk = "for" "member" !"in" NAME "in" type block

break = "break" [ LABEL ] [ expression ]
continue = "continue" [ LABEL ]
return = "return" [ expression ]
```

See [statements.md](statements.md), and [functions.md T9.12](functions.md#t9-12) and
[T9.12a](functions.md#t9-12a) for the walks.

**Block or record?** In a statement and in a branch, a `{` starts a record if it reads as below, and
a block if not ([statements.md S3.5](statements.md#s3-5)). Where only a value can stand, it is always
a record.

```ebnf
recordStart = "{" _ ( walkedFields
                    | fieldKeyword ":"
                    | STRING _ ":"
                    | NAME _ ( ":" | "," )
                    | NAME _ parameters [ ":" type ] "{" )
```

An `if`, a loop or a block at the start of a statement is the whole statement. So
`if c { 1 } else { 2 } + 3` needs parentheses around the `if`.

## <a id="g6"></a>G6. Functions

```ebnf
function = "function" functionName [ typeParameters ] parameters [ ":" type ] functionBody
functionName = NAME | STRING
functionBody = block | !( "{" | "let" | "const" | "return" ) expression

typeParameters = "<" _ typeParameter { _ "," _ typeParameter } _ [ "," _ ] CLOSE
typeParameter = NAME [ ":" type ]

parameters = "(" _ [ parameter { _ "," _ parameter } _ [ "," _ ] ] ")"
parameter = "..." NAME ":" type
          | NAME "?" ":" type
          | NAME [ ":" type ] [ "=" expression ]

lambda = parameters [ ":" type ] "=>" _ lambdaBody
lambdaBody = &fieldList expression | block | !"{" expression
fieldList = "{" _ listedField { _ "," _ listedField } _ [ "," _ ] "}"
listedField = NAME [ _ ":" _ expression ] | fieldKeyword ":" _ expression
```

A `STRING` as a name is an operator, such as `"+"` or `"[]"` ([expressions.md E17.1](expressions.md#e17-1)). See [functions.md T8.2](functions.md#t8-2) for
parameters, [T9.2](functions.md#t9-2) for bounds and [expressions.md
E14.1](expressions.md#e14-1) for lambdas.

**A `{` after the `=>` of a lambda** starts a record if it holds only fields of the form `name` or
`name: value`, as in `=> { a, b: 1 }` and `=> { name }`. Otherwise it is a block, as in `=> { f() }`
and `=> {}`. Any other record needs parentheses: `=> ({ "a": 1 })`. A `match` arm has a `branch`
([G5](#g5)), where `{ name }` is a block.

## <a id="g7"></a>G7. Expressions

The operators, from the one that goes last to the one that goes first
([expressions.md E1.1](expressions.md#e1-1), [E1.3](expressions.md#e1-3)):

```ebnf
expression = either [ _ assign _ expression ]
assign = "=" | "+=" | "-=" | "*=" | "/=" | "~/=" | "%="
       | "&=" | "|=" | "^=" | "<<=" | ">>=" | ">>>="

either = both { _ ( "||" | "??" ) _ both }
both = equality { _ "&&" _ equality }
equality = comparison { _ ( "===" | "!==" | "==" | "!=" ) _ comparison }
comparison = bitOr { _ ( "<=" | "<" | ">=" | ">" ) _ bitOr }
bitOr = bitXor { _ "|" _ bitXor }
bitXor = bitAnd { _ "^" _ bitAnd }
bitAnd = shift { _ "&" _ shift }
shift = sum { _ ( "<<" | ">>>" | ">>" ) _ sum }
sum = product { ( _ "+" | MINUS ) _ product }
product = unary { _ ( "*" | "/" | "~/" | "%" ) _ unary }

unary = ( prefixed | waited | postfix ) { cast } [ test ]
prefixed = ( "!" | "-" | "~" | "++" | "--" ) ( prefixed | ( waited | postfix ) [ test ] )
waited = "await" { "await" } postfix
cast = ( "as" | _ "as" &( [ "?" | "!" | "%" ] NAME ) ) [ "?" | "!" | "%" ] ( typeAtom | NAME )
test = ( "is" | _ "is" !":" | "!" "is" ) ( "null" !"[" | type )
```

What follows a value, and the values themselves:

```ebnf
postfix = value [ typesAlone ] { call | access [ typesAlone ] } [ "++" | "--" ]
call = [ givenTypes ] arguments
typesAlone = givenTypes &( NL | ";" | "," | ")" | "]" | "}" | END )
access = _ "." "[" NAME "]"
       | _ ( "." | "?." ) fieldName
       | index
       | "!" !"is"
givenTypes = "<" type { "," type } CLOSE
           | "<" NL _ type { _ "," _ type } _ CLOSE
index = "[" _ expression _ "]"

arguments = "(" _ [ argument { _ "," _ argument } _ [ "," _ ] ] ")"
argument = NAME ":" _ expression | [ "..." _ ] expression

value = NUMBER | CHAR | STRING | "true" | "false" | "null" | template
      | if | match | loop
      | refuse | finish | lambda | group | record | list
      | NAME

template = STRING_START expression { STRING_MIDDLE expression } STRING_END
group = "(" _ expression _ ")"
list = "[" _ [ element { _ "," _ element } _ [ "," _ ] ] "]"
element = [ "..." _ ] expression

record = "{" _ [ walkedFields | field { _ "," _ field } _ [ "," _ ] ] "}"
field = fieldName ":" _ expression
      | STRING ":" _ expression
      | NAME parameters [ ":" type ] functionBody
      | NAME
walkedFields = "for" "field" !"in" NAME [ ":" NAME ] "in" type ":" _ expression _
fieldName = NAME | fieldKeyword
fieldKeyword = "type" | "is" | "match"

refuse = "refuse" STRING
finish = "finish" !( "as" | "in" | "to" | "until" | "step" ) NAME
```

**Type arguments or a comparison?** A `<` after a value starts type arguments (`givenTypes`) if types
and a `>` follow, and then a `(` or the end of the expression. In every other case it is the
comparison. After the result of a call only a `(` counts, so `mk()<A>(x)` has type arguments and
`mk()<A>` is a comparison ([functions.md T9.1](functions.md#t9-1)):

```vl
function id<T>(x: T): T { return x }
const a = 1
const b = 2
print(id<i32>(3)) // prints 3
print(a < b) // prints true
```

**`match`:**

```ebnf
match = "match" expression "{" _ [ arms ] "}"
arms = arm { ( _ "," | NL ) _ arm } _ [ "," _ ]
arm = ( armPattern { "|" _ armPattern } | typePattern ) "=>" _ armBody
armBody = branch | !"{" expression
armPattern = STRING | [ "-" ] NUMBER | "true" | "false" | "_"
           | &( NAME | "{" | "null" ) typeAtom [ takenFields ]
takenFields = "{" _ takenField { _ "," _ takenField } _ [ "," _ ] "}"
takenField = fieldName ":" _ ( NAME | takenFields ) | NAME
typePattern = "function" | type
```

If the word after `match` is a type parameter, an `infer` name or the type name of a walk, each arm has a `typePattern`
([functions.md T9.11a](functions.md#t9-11a)). In every other `match` it has an `armPattern`
([statements.md S7.1](statements.md#s7-1)).

## <a id="g8"></a>G8. Types

```ebnf
type = intersection { "|" intersection } !"|"
intersection = typeAtom { "&" typeAtom } !"&"
typeAtom = [ "readonly" &typeStart ] plainType { "[" "]" } !"["
typeStart = NAME | STRING | NUMBER | "null" | "{" | "(" | "!"

plainType = "!" typeAtom
          | STRING | [ "-" ] NUMBER | "true" | "false" | "null"
          | functionType | "(" _ type _ ")" | recordType
          | "typeof" NAME { "." NAME } [ givenTypes ]
          | "infer" NAME
          | NAME ( typeArguments | !"<" )
typeArguments = "<" _ type { _ "," _ type } _ [ "," _ ] CLOSE

functionType = "(" _ [ typeOfParameter { _ "," _ typeOfParameter } _ [ "," _ ] ] ")" "=>" _ type
typeOfParameter = [ NAME ":" ] type

recordType = "{" _ [ member { _ "," _ member } _ [ "," _ ] ] "}"
member = [ "readonly" &fieldName ] fieldName ":" type
       | fieldName "(" _ [ typeOfParameter { _ "," _ typeOfParameter } _ [ "," _ ] ] ")" ":" type

typeDeclaration = [ "flat" ] "type" NAME [ aliasParameters ] "=" _ [ "new" &( NAME | "{" | "(" ) | "|" _ ] declaredType
aliasParameters = "<" _ NAME { _ "," _ NAME } _ [ "," _ ] CLOSE
declaredType = firstMember { _ "|" _ intersection }
firstMember = recordType { "[" "]" } [ _ "&" typeAtom { "&" typeAtom } ] | intersection
```

See [types.md](types.md), [records.md T4.1](records.md#t4-1) for record types,
[functions.md T8.1](functions.md#t8-1) for function types, [T10.1](functions.md#t10-1) for type
declarations and [T11.1](functions.md#t11-1) for `typeof`.

- **A type goes as far to the right as it can.** So `(i32) => i32 | null` is a function that returns
  `i32 | null`.
- **Only a declaration** can write the members of its union on lines of their own, and a `|` before the
  first one. That `|` means nothing, and `vl fmt` removes it unless a comment stands beside it.
  Everywhere else a type stays on one line, except for the parts inside `{ }`, `< >` and `( )`, and
  after a `=>`.
- **After `as` there is one `typeAtom`**, so `x as i32 | y` is `(x as i32) | y`. A `<` after a type that
  takes no type arguments is a comparison, as in `x as f64 < y`. After one that takes them, write
  `(x as Box) < y`.

```vl layout
type Size =
  | "small"
  | "large"
const pick = (big: boolean): Size =>
  if big { "large" } else { "small" }
print(pick(true)) // prints large
```

```vl
let size: | "small" = "small" // refused: only a `type` declaration may have a `|` before the first member: drop this `|`
```

## <a id="g9"></a>G9. What the grammar leaves out

These fit the grammar and are refused all the same:

| see | refused |
| --- | --- |
| [E1.2](expressions.md#e1-2) | `??` beside a comparison, a type test, `&&` or `\|\|` without parentheses |
| [E1.4](expressions.md#e1-4) | `x! is T`, where white space decides |
| [E7.1](expressions.md#e7-1), [E7.3](expressions.md#e7-3) | `=`, `+=`, `++` and the like on something that is no variable, field or element |
| [E17.1](expressions.md#e17-1) | a function named by a `STRING` that is no operator, or an operator without the parameters it needs |
| [G8](#g8) | a `<` as a comparison after `as` and a type that takes type arguments |
| [S1.3](statements.md#s1-3) | `return` outside a function |
| [S2.2](statements.md#s2-2) | a `const` with neither a type nor a value |
| [S3.3](statements.md#s3-3) | two parameters (`_` may repeat), or two types in a block, with one name |
| [S5.2](statements.md#s5-2) | two names, or a pattern, for the counter of a range |
| [S6.1](statements.md#s6-1), [S6.2](statements.md#s6-2) | `break` or `continue` outside a loop, or with a label that nothing around it has |
| [S6.3](statements.md#s6-3) | a `break` or `continue` without a label, in a labelled block, for a loop outside it, or a `continue` that names a block |
| [T4.4](records.md#t4-4) | a field given twice |
| [T4.8](records.md#t4-8) | `flat` before a type that is no record |
| [T8.1](functions.md#t8-1) | one name for two parameters of a function type (`_` may repeat), or a parameter name in `( )` without a `=>` |
| [T8.2](functions.md#t8-2) | a `...` parameter that is not the last, a parameter with a default before one without, or a function type after `?:` |
| [T9.1](functions.md#t9-1) | type arguments after a call in parentheses, as in `(mk())<A>` |
| [T9.2](functions.md#t9-2) | a record type with a method beside `&`, `\|` or `[]`, or a `readonly` method |
| [T9.11f](functions.md#t9-11f) | `infer` outside a pattern or a type test |
| [T9.12](functions.md#t9-12) | a label on a field or member walk |
