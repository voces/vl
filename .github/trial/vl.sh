cat > d.vl <<'V'
import { DatabaseSync, openDatabaseSync } from "std:sqlite"
import { monotonicNanos } from "std:time"
const db = openDatabaseSync("game.db") as! DatabaseSync
db.run("create table t(x)")
const v = db.first<string>("select sqlite_version()")
print(if v is string { v } else { "?" })
const from = monotonicNanos()
for i in 0 until 100 { db.run("insert into t values (?)", [i]) }
print("100 commits: \{(monotonicNanos() - from) ~/ 1000000} ms")
db.run("pragma fullfsync = off")
const next = monotonicNanos()
for i in 0 until 100 { db.run("insert into t values (?)", [i]) }
print("without: \{(monotonicNanos() - next) ~/ 1000000} ms")
db.close()
const bad = openDatabaseSync("x.db", library: "./needs.dylib")
print(if bad is DatabaseSync { "opened" } else { bad.msg })
V
echo 'int f(void){return 1;}' > a.c; cc -dynamiclib -install_name /nowhere/a.dylib -o a.dylib a.c; echo 'int f(void);int g(void){return f();}' > b.c; cc -dynamiclib -o needs.dylib b.c a.dylib
VL_STD=$PWD/std ./vl-mac build d.vl --target=macos-arm64 -o d && ./d; ls -la game.db*; ls
