# Keys that are objects (`core-identity-keys`)

[Architecture](../README.md) › [`core`](README.md) › `core-identity-keys`

**Status:** built, but for the views under Gaps.

**Invariant.** Two keys of an `IdentityMap` or an `IdentitySet` ([T7.6](../../spec/records.md#t7-6)) are one where `===`
says so, for every reader of the map. What a key holds is never asked.

## Interface

- `table.vl:isOneForm`: whether two types are maps, or sets, that find keys in one way. Code that compares two forms asks it.
- `table.vl:isObjectKey`: whether a part of a type is a key that `===` compares. A walk over what `==` compares skips it.
- `identity_keys.vl`: `identityHash` and `identitySame` make the two functions of a map, `countRecords` says which records
  have a number.

## How it works

1. **The type.** Each member of a key's type has to be an object, those of a `new` union too (`fits.vl:isObjectType`).
   The node of such a map has the name `BY_IDENTITY`. Its keys' rep is wrapped (`compiler/ir_eq.vl:identityKeyRep`),
   so the runtime's helpers for it are its own.
2. **One key.** `tests.vl:sameObject` decides in the map's own compare, in a `==` of two maps and in a read of a view
   (`equals.vl:entryOf`). The hash of a map that is itself a key counts its keys and not what they hold.
3. **Two key types** have a key in common where one object may be of both (`overlaps.vl:mayBeOne`), as an `{ a, b }` is an
   `{ a }` and a `{ b }`. Then `sameObject` decides. Else the maps are of no common type, as two maps are whose keys share
   no value ([E3.1b](../../spec/expressions.md#e3-1b)).
4. **The number.** A record's hash is a number that it gets when first asked. It is one more field, last and with no name,
   of the layouts in `Layouts.counted` alone (`unit.vl:mintedRecord`). A new record has 0 there (`unit.vl:addCount`,
   `objectOf`). The runtime's compare would see it, so a `Map` with such a record in its keys has functions of the program
   (`equals.vl:differs`).
   Every map and set has a field for such a number too (`compiler/ir_rep_store.vl:MF_NUMBER`), read and written by `RHidden`.
5. **All other objects,** lists, functions and `flat` records, have one hash, so a look for one goes through all entries.

## Prevents by construction

- An object that is a key for one reader of a map and none for another.
- A field for the number in a record of a layout that no identity map has as a key.

## How it is checked

`tests/vl/identity_number.test.vl` reads which record types have the number. The cases `identity-*` under `tests/cases`
use such maps in every place that a `Map` goes, with keys stored in two ways.

## Gaps

- Not built: a `readonly` view of an `IdentitySet<P>` as one of `P | F`, where `F` is a function, or of an `IdentitySet<F>`
  as one of a wider function type.
